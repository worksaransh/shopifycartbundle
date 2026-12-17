import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  shop: { findUnique: vi.fn() },
  bogoRule: { create: vi.fn(), updateMany: vi.fn(), deleteMany: vi.fn(), findMany: vi.fn() },
}));
const sync = vi.hoisted(() => vi.fn());
vi.mock("../app/db.server", () => ({ default: db }));
vi.mock("../app/services/sync/repo.server", () => ({ syncShopMetafields: sync }));

import { bogoFieldErrors, bogoInputSchema, bogoSummary } from "../app/services/bogo/validation";
import { createBogoRule, deleteBogoRules, setBogoStatus } from "../app/services/bogo/service.server";
import { buildRulePack, collectionGidsOf } from "../app/services/sync/desired";
import { C, P, state } from "./helpers/state";

const valid = {
  buyType: "PRODUCT",
  buyGids: [P(1)],
  buyQty: 2,
  getType: "SAME",
  getGids: [],
  getQty: 1,
  percentOff: 100,
};
const errs = (i: unknown) => {
  const r = bogoInputSchema.safeParse(i);
  return r.success ? {} : bogoFieldErrors(r.error);
};

beforeEach(() => {
  vi.clearAllMocks();
  db.shop.findUnique.mockResolvedValue({ id: "shop1" });
  db.bogoRule.create.mockResolvedValue({ id: "g1" });
  db.bogoRule.updateMany.mockResolvedValue({ count: 1 });
  db.bogoRule.deleteMany.mockResolvedValue({ count: 1 });
  db.bogoRule.findMany.mockResolvedValue([{ id: "g1", status: "PAUSED" }]);
  sync.mockResolvedValue({ ok: true });
});

describe("bogo validation", () => {
  it("accepts same-item and gift offers", () => {
    expect(errs(valid)).toEqual({});
    expect(errs({ ...valid, getType: "PRODUCT", getGids: [P(9)] })).toEqual({});
  });
  it("rejects bad numbers", () => {
    expect(errs({ ...valid, buyQty: 0 }).buyQty).toBeDefined();
    expect(errs({ ...valid, percentOff: 101 }).percentOff).toMatch(/at most 100/);
    expect(errs({ ...valid, getQty: 1.5 }).getQty).toMatch(/whole/);
  });
  it("needs a gift when getType is not SAME, and none when it is", () => {
    expect(errs({ ...valid, getType: "PRODUCT" }).getGids).toMatch(/Pick what/);
    expect(errs({ ...valid, getGids: [P(9)] }).getGids).toBeDefined();
  });
  it("rejects a gift that is also a buy item, and wrong id kinds", () => {
    expect(errs({ ...valid, getType: "PRODUCT", getGids: [P(1)] }).getGids).toMatch(/Same items/);
    expect(errs({ ...valid, buyGids: [C(1)] }).buyGids).toBeDefined();
  });
  it("summarises", () => {
    expect(bogoSummary({ buyQty: 2, getQty: 1, percentOff: 100, getType: "SAME" })).toBe(
      "Buy 2, get 1 free (cheapest items)",
    );
    expect(bogoSummary({ buyQty: 3, getQty: 1, percentOff: 50, getType: "PRODUCT" })).toBe(
      "Buy 3, get 1 at 50% off",
    );
  });
});

describe("bogo service", () => {
  it("creates active and syncs", async () => {
    const r = await createBogoRule("d.myshopify.com", valid);
    expect(r).toMatchObject({ ok: true, synced: true });
    expect(db.bogoRule.create.mock.calls[0][0].data).toMatchObject({ shopId: "shop1", status: "ACTIVE" });
  });
  it("returns field errors without writing", async () => {
    const r = await createBogoRule("d.myshopify.com", { ...valid, buyQty: 0 });
    expect(r.ok).toBe(false);
    expect(db.bogoRule.create).not.toHaveBeenCalled();
  });
  it("rolls back to draft on a non-retriable sync failure", async () => {
    sync.mockResolvedValueOnce({ ok: false, retriable: false, message: "too big" });
    const r = await createBogoRule("d.myshopify.com", valid);
    expect(r).toMatchObject({ ok: true, synced: false });
    expect(db.bogoRule.updateMany).toHaveBeenCalledWith({
      where: { shopId: "shop1", id: "g1" },
      data: { status: "DRAFT" },
    });
  });
  it("every write is scoped to the shop", async () => {
    await setBogoStatus("d.myshopify.com", ["g1"], "ACTIVE");
    await deleteBogoRules("d.myshopify.com", ["g1"]);
    expect(db.bogoRule.deleteMany.mock.calls[0][0].where.shopId).toBe("shop1");
    expect(db.bogoRule.updateMany.mock.calls[0][0].where.shopId).toBe("shop1");
  });
});

describe("bogo in the rule pack", () => {
  const row = (over = {}) => ({
    id: "g1",
    title: null,
    status: "ACTIVE" as const,
    buyType: "COLLECTION" as const,
    buyGids: [C(5)],
    buyQty: 2,
    getType: "SAME",
    getGids: [],
    getQty: 1,
    percentOff: 100,
    startsAt: null,
    endsAt: null,
    ...over,
  });
  it("is serialised, makes the pack non-empty and registers its collections", () => {
    const s = state({ bogoRules: [row({ getType: "COLLECTION", getGids: [C(6)] })] });
    const pack = buildRulePack(s, "USD");
    expect(pack.empty).toBe(false);
    const parsed = JSON.parse(pack.json);
    expect(parsed.bogo).toHaveLength(1);
    expect(parsed.collectionIds).toEqual([C(5), C(6)]);
    expect(collectionGidsOf(s)).toEqual([C(5), C(6)]);
  });
  it("leaves paused offers out", () => {
    const pack = buildRulePack(state({ bogoRules: [row({ status: "PAUSED" })] }), "USD");
    expect(pack.empty).toBe(true);
  });
});
