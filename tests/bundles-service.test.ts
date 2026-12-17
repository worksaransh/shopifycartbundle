import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  shop: { findUnique: vi.fn() },
  bundle: {
    create: vi.fn(),
    updateMany: vi.fn(),
    deleteMany: vi.fn(),
    findMany: vi.fn(),
    findFirst: vi.fn(),
  },
}));
const sync = vi.hoisted(() => vi.fn());
vi.mock("../app/db.server", () => ({ default: db }));
vi.mock("../app/services/sync/repo.server", () => ({ syncShopMetafields: sync }));

import { bundleInputSchema, fieldErrors } from "../app/services/bundles/validation";
import {
  createBundle,
  deleteBundles,
  setBundlesStatus,
  updateBundle,
} from "../app/services/bundles/service.server";

const P = (n: number) => `gid://shopify/Product/${n}`;
const valid = {
  type: "FIXED",
  title: "Starter pair",
  discountType: "PERCENT",
  discountValue: 15,
  items: [
    { productGid: P(1), quantity: 1 },
    { productGid: P(2), quantity: 1 },
  ],
};
const errs = (input: unknown) => {
  const r = bundleInputSchema.safeParse(input);
  return r.success ? {} : fieldErrors(r.error);
};

beforeEach(() => {
  vi.clearAllMocks();
  db.shop.findUnique.mockResolvedValue({ id: "shop1" });
  db.bundle.create.mockResolvedValue({ id: "bundle1" });
  db.bundle.updateMany.mockResolvedValue({ count: 2 });
  db.bundle.deleteMany.mockResolvedValue({ count: 1 });
  sync.mockResolvedValue({ ok: true, set: 1, deleted: 0 });
});

describe("bundle validation", () => {
  it("accepts a valid 2-product fixed bundle", () => expect(errs(valid)).toEqual({}));
  it("says what to do when there are fewer than 2 products", () => {
    expect(errs({ ...valid, items: [valid.items[0]] }).items).toBe(
      "Bundle needs at least 2 products. Add another product.",
    );
  });
  it("rejects duplicate products, collections in a fixed bundle, and bad GIDs", () => {
    expect(errs({ ...valid, items: [valid.items[0], valid.items[0]] }).items).toMatch(/twice/);
    expect(
      errs({
        ...valid,
        items: [...valid.items, { collectionGid: "gid://shopify/Collection/5", quantity: 1 }],
      }).items,
    ).toMatch(/not collections/);
    expect(
      errs({ ...valid, items: [{ productGid: "nope", quantity: 1 }, valid.items[1]] }).items,
    ).toBeDefined();
  });
  it("validates discount ranges and title", () => {
    expect(errs({ ...valid, discountValue: 91 }).discountValue).toMatch(/at most 90/);
    expect(errs({ ...valid, discountValue: 0 }).discountValue).toMatch(/more than 0/);
    expect(errs({ ...valid, discountType: "AMOUNT", discountValue: 5000 })).toEqual({});
    expect(errs({ ...valid, title: "  " }).title).toMatch(/title/);
  });
  it("mix-and-match needs exactly one collection and quantity >= 2", () => {
    const mm = {
      ...valid,
      type: "MIX_MATCH",
      items: [{ collectionGid: "gid://shopify/Collection/5", quantity: 3 }],
    };
    expect(errs(mm)).toEqual({});
    expect(errs({ ...mm, items: [{ ...mm.items[0], quantity: 1 }] }).items).toMatch(/at least 2/);
    expect(errs({ ...mm, items: [] }).items).toMatch(/exactly one collection/);
  });
});

describe("bundle service", () => {
  it("creates an ACTIVE bundle scoped to the shop, then syncs", async () => {
    const r = await createBundle("dev.myshopify.com", valid);
    expect(r).toEqual({ ok: true, id: "bundle1", synced: true });
    expect(db.shop.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { domain: "dev.myshopify.com" } }),
    );
    expect(db.bundle.create.mock.calls[0][0].data).toMatchObject({
      shopId: "shop1",
      status: "ACTIVE",
      discountValue: "15",
    });
    expect(db.bundle.create.mock.calls[0][0].data.items).toEqual([
      { productGid: P(1), quantity: 1 },
      { productGid: P(2), quantity: 1 },
    ]);
    expect(sync).toHaveBeenCalledWith("dev.myshopify.com");
  });
  it("returns field errors and writes nothing when invalid", async () => {
    const r = await createBundle("dev.myshopify.com", { ...valid, items: [] });
    expect(r.ok).toBe(false);
    expect(db.bundle.create).not.toHaveBeenCalled();
    expect(sync).not.toHaveBeenCalled();
  });
  it("keeps the bundle and surfaces the sync failure instead of losing input", async () => {
    sync.mockResolvedValue({ ok: false, message: "Shopify was busy", retryScheduled: true, retriable: true });
    const r = await createBundle("dev.myshopify.com", valid);
    expect(r).toMatchObject({ ok: true, synced: false, syncMessage: "Shopify was busy" });
  });
  it("pause, resume and delete always filter by shopId", async () => {
    await setBundlesStatus("dev.myshopify.com", ["a", "b"], "PAUSED");
    expect(db.bundle.updateMany).toHaveBeenCalledWith({
      where: { shopId: "shop1", id: { in: ["a", "b"] } },
      data: { status: "PAUSED" },
    });
    await setBundlesStatus("dev.myshopify.com", ["a"], "ACTIVE");
    expect(db.bundle.updateMany.mock.calls[1][0].data).toEqual({ status: "ACTIVE" });
    await deleteBundles("dev.myshopify.com", ["a"]);
    expect(db.bundle.deleteMany).toHaveBeenCalledWith({ where: { shopId: "shop1", id: { in: ["a"] } } });
    expect(sync).toHaveBeenCalledTimes(3);
  });
  it("throws a clear error for an unknown shop", async () => {
    db.shop.findUnique.mockResolvedValue(null);
    await expect(createBundle("x.myshopify.com", valid)).rejects.toThrow(/Reopen the app/);
  });
});

describe("non-retriable sync failures roll back to a safe state", () => {
  const tooLarge = {
    ok: false,
    message: "Active rules is 12000 bytes; the limit is 9500. Remove products or rules and save again.",
    retryScheduled: false,
    retriable: false,
  };
  const busy = { ok: false, message: "Shopify was busy", retryScheduled: true, retriable: true };

  it("a new bundle that does not fit is saved as a DRAFT and the store is re-synced to its previous state", async () => {
    sync.mockResolvedValueOnce(tooLarge).mockResolvedValue({ ok: true, set: 1, deleted: 0 });
    const r = await createBundle("dev.myshopify.com", valid);
    expect(r).toMatchObject({ ok: true, synced: false });
    expect((r as { syncMessage: string }).syncMessage).toMatch(/limit is 9500.*saved as a draft/);
    expect(db.bundle.updateMany).toHaveBeenCalledWith({
      where: { shopId: "shop1", id: "bundle1" },
      data: { status: "DRAFT" },
    });
    expect(sync).toHaveBeenCalledTimes(2); // the failed attempt, then the restore
  });
  it("a retriable failure (Shopify busy) is NOT rolled back: the bundle stays active and Retry will work", async () => {
    sync.mockResolvedValue(busy);
    const r = await createBundle("dev.myshopify.com", valid);
    expect(r).toMatchObject({ ok: true, synced: false, syncMessage: "Shopify was busy" });
    expect(db.bundle.updateMany).not.toHaveBeenCalled();
    expect(sync).toHaveBeenCalledTimes(1);
  });
  it("resuming bundles that do not fit restores their previous statuses", async () => {
    db.bundle.findMany.mockResolvedValue([
      { id: "a", status: "PAUSED" },
      { id: "b", status: "DRAFT" },
    ]);
    sync.mockResolvedValueOnce(tooLarge).mockResolvedValue({ ok: true, set: 1, deleted: 0 });
    const r = await setBundlesStatus("dev.myshopify.com", ["a", "b"], "ACTIVE");
    expect(r.synced).toBe(false);
    expect(db.bundle.updateMany).toHaveBeenCalledWith({
      where: { shopId: "shop1", id: "a" },
      data: { status: "PAUSED" },
    });
    expect(db.bundle.updateMany).toHaveBeenCalledWith({
      where: { shopId: "shop1", id: "b" },
      data: { status: "DRAFT" },
    });
  });
});

describe("badge", () => {
  it("is stored with the bundle (it used to be dropped)", async () => {
    await createBundle("dev.myshopify.com", { ...valid, badge: "Best value" });
    expect(db.bundle.create.mock.calls[0][0].data.badge).toBe("Best value");
    await createBundle("dev.myshopify.com", valid);
    expect(db.bundle.create.mock.calls[1][0].data.badge).toBeNull();
  });
});

describe("updateBundle", () => {
  const existing = {
    id: "bundle1",
    type: "FIXED",
    title: "Old title",
    badge: null,
    discountType: "PERCENT",
    discountValue: "15",
    items: [
      { productGid: P(1), handle: "mug", quantity: 1 },
      { productGid: P(2), handle: "plate", quantity: 1 },
    ],
  };
  const edit = {
    title: "New title",
    badge: "Best value",
    discountType: "PERCENT" as const,
    discountValue: 20,
    quantities: { [P(2)]: 2 },
  };

  beforeEach(() => db.bundle.findFirst.mockResolvedValue(existing));

  it("looks the bundle up scoped to the shop, keeps products and handles, applies new quantities, and syncs", async () => {
    const r = await updateBundle("dev.myshopify.com", "bundle1", edit);
    expect(r).toEqual({ ok: true, id: "bundle1", synced: true });
    expect(db.bundle.findFirst).toHaveBeenCalledWith({ where: { shopId: "shop1", id: "bundle1" } });
    const call = db.bundle.updateMany.mock.calls[0][0];
    expect(call.where).toEqual({ shopId: "shop1", id: "bundle1" });
    expect(call.data).toMatchObject({ title: "New title", badge: "Best value", discountValue: "20" });
    expect(call.data.items).toEqual([
      { productGid: P(1), handle: "mug", quantity: 1 },
      { productGid: P(2), handle: "plate", quantity: 2 },
    ]);
    expect(sync).toHaveBeenCalledTimes(1);
  });
  it("rejects invalid edits with the same messages as the wizard and writes nothing", async () => {
    const r = await updateBundle("dev.myshopify.com", "bundle1", { ...edit, discountValue: 95 });
    expect(r).toMatchObject({ ok: false, errors: { discountValue: expect.stringMatching(/at most 90/) } });
    expect(db.bundle.updateMany).not.toHaveBeenCalled();
    expect(sync).not.toHaveBeenCalled();
  });
  it("says so when the bundle is gone (or belongs to another shop)", async () => {
    db.bundle.findFirst.mockResolvedValue(null);
    expect(await updateBundle("dev.myshopify.com", "nope", edit)).toMatchObject({
      ok: false,
      errors: { form: expect.stringMatching(/no longer exists/) },
    });
    expect(db.bundle.updateMany).not.toHaveBeenCalled();
  });
  it("restores the previous values if the change cannot go live for a reason Retry cannot fix", async () => {
    sync
      .mockResolvedValueOnce({
        ok: false,
        message: "Active rules is 12000 bytes; the limit is 9500.",
        retryScheduled: false,
        retriable: false,
      })
      .mockResolvedValue({ ok: true, set: 1, deleted: 0 });
    const r = await updateBundle("dev.myshopify.com", "bundle1", edit);
    expect(r).toMatchObject({ ok: true, synced: false });
    const restore = db.bundle.updateMany.mock.calls[1][0];
    expect(restore.data).toMatchObject({ title: "Old title", discountValue: "15", discountType: "PERCENT" });
    expect(restore.data.items).toEqual(existing.items);
  });
});

describe("any-item and tiered bundles (wizard validation and service)", () => {
  const anyInput = {
    type: "ANY_ITEM",
    title: "Any 3",
    discountType: "FIXED_PRICE",
    discountValue: 99900,
    items: [{ any: true, quantity: 3 }],
  };
  const tiered = {
    ...anyInput,
    title: "Pick more",
    tiers: [
      { quantity: 3, discountValue: 99900 },
      { quantity: 5, discountValue: 149900 },
    ],
  };
  const e = (i: unknown) => {
    const r = bundleInputSchema.safeParse(i);
    return r.success ? {} : fieldErrors(r.error);
  };

  it("accepts any-item (fixed price) and tiered bundles", () => {
    expect(e(anyInput)).toEqual({});
    expect(e(tiered)).toEqual({});
    expect(
      e({
        ...tiered,
        type: "MIX_MATCH",
        items: [{ collectionGid: "gid://shopify/Collection/5", quantity: 3 }],
      }),
    ).toEqual({});
  });
  it("any-item needs exactly one 'any' rule and at least 2 items", () => {
    expect(e({ ...anyInput, items: [] }).items).toMatch(/pick N items/);
    expect(e({ ...anyInput, items: [{ productGid: P(1), quantity: 2 }] }).items).toMatch(/pick N items/);
    expect(e({ ...anyInput, items: [{ any: true, quantity: 1 }] }).items).toMatch(/at least 2/);
  });
  it("tiers: 2 to 5, rising quantity, rising price, percent at most 90, and not on fixed bundles", () => {
    expect(e({ ...tiered, tiers: [tiered.tiers[0]] }).tiers).toMatch(/at least 2 tiers/);
    expect(
      e({ ...tiered, tiers: [2, 3, 4, 5, 6, 7].map((q) => ({ quantity: q, discountValue: q * 1000 })) })
        .tiers,
    ).toMatch(/at most 5/);
    expect(e({ ...tiered, tiers: [tiered.tiers[1], tiered.tiers[0]] }).tiers).toMatch(/must start above 5/);
    expect(
      e({
        ...tiered,
        tiers: [
          { quantity: 3, discountValue: 149900 },
          { quantity: 5, discountValue: 99900 },
        ],
      }).tiers,
    ).toMatch(/costs less than tier 1/);
    expect(
      e({
        ...tiered,
        discountType: "PERCENT",
        discountValue: 10,
        tiers: [
          { quantity: 2, discountValue: 20 },
          { quantity: 3, discountValue: 10 },
        ],
      }).tiers,
    ).toMatch(/at least as much/);
    expect(
      e({
        ...tiered,
        discountType: "PERCENT",
        discountValue: 10,
        tiers: [
          { quantity: 2, discountValue: 10 },
          { quantity: 3, discountValue: 95 },
        ],
      }).tiers,
    ).toMatch(/at most 90/);
    expect(e({ ...valid, tiers: tiered.tiers }).tiers).toMatch(/mix-and-match and any-item/);
    expect(
      e({
        ...tiered,
        tiers: [
          { quantity: 1, discountValue: 5 },
          { quantity: 3, discountValue: 9 },
        ],
      }).tiers,
    ).toBeDefined();
  });
  it("creates a tiered bundle storing each tier with the bundle's discount type, as the config contract expects", async () => {
    await createBundle("dev.myshopify.com", tiered);
    const data = db.bundle.create.mock.calls.at(-1)![0].data;
    expect(data).toMatchObject({
      type: "ANY_ITEM",
      discountType: "FIXED_PRICE",
      discountValue: "99900",
      shopId: "shop1",
    });
    expect(data.tiers).toEqual([
      { quantity: 3, discountType: "FIXED_PRICE", discountValue: "99900" },
      { quantity: 5, discountType: "FIXED_PRICE", discountValue: "149900" },
    ]);
    expect(data.items).toEqual([{ any: true, quantity: 3 }]);
  });
  it("edits tier quantities and prices, and restores them if the change cannot go live", async () => {
    const existing = {
      id: "t1",
      type: "ANY_ITEM",
      title: "Pick more",
      badge: null,
      discountType: "FIXED_PRICE",
      discountValue: "99900",
      tiers: [
        { quantity: 3, discountType: "FIXED_PRICE", discountValue: "99900" },
        { quantity: 5, discountType: "FIXED_PRICE", discountValue: "149900" },
      ],
      items: [{ any: true, quantity: 3 }],
    };
    db.bundle.findFirst.mockResolvedValue(existing);
    sync
      .mockResolvedValueOnce({
        ok: false,
        message: "Active rules is 12000 bytes; the limit is 9500.",
        retryScheduled: false,
        retriable: false,
      })
      .mockResolvedValue({ ok: true, set: 1, deleted: 0 });
    const r = await updateBundle("dev.myshopify.com", "t1", {
      title: "Pick more",
      discountType: "FIXED_PRICE",
      discountValue: 99900,
      quantities: {},
      tiers: [
        { quantity: 4, discountValue: 119900 },
        { quantity: 6, discountValue: 169900 },
      ],
    });
    expect(r).toMatchObject({ ok: true, synced: false });
    const [apply, restore] = db.bundle.updateMany.mock.calls.slice(-2).map((c) => c[0].data);
    expect(apply.tiers).toEqual([
      { quantity: 4, discountType: "FIXED_PRICE", discountValue: "119900" },
      { quantity: 6, discountType: "FIXED_PRICE", discountValue: "169900" },
    ]);
    expect(restore.tiers).toEqual(existing.tiers);
  });
});
