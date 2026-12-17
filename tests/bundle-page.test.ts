import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  shop: { findUnique: vi.fn() },
  bundle: { findFirst: vi.fn(), updateMany: vi.fn() },
}));
vi.mock("../app/db.server", () => ({ default: db }));

import { createBundlePage, pageAdminUrl, slugify } from "../app/services/bundles/page.server";
import { FakeShopify } from "./helpers/fake-shopify";

const bundle = (over: Record<string, unknown> = {}) => ({
  id: "b1",
  type: "ANY_ITEM",
  title: "Pick Any 3 & Save!",
  pageGid: null,
  pageHandle: null,
  ...over,
});
const opts = { sleep: async () => {} };

beforeEach(() => {
  vi.clearAllMocks();
  db.shop.findUnique.mockResolvedValue({ id: "shop1" });
  db.bundle.findFirst.mockResolvedValue(bundle());
  db.bundle.updateMany.mockResolvedValue({ count: 1 });
});

describe("slugify", () => {
  it("makes a safe, readable handle", () => {
    expect(slugify("Pick Any 3 & Save!")).toBe("bundle-pick-any-3-save");
    expect(slugify("Café Düo")).toBe("bundle-cafe-duo");
    expect(slugify("   ")).toBe("bundle-builder");
    expect(slugify("../../admin")).toBe("bundle-admin");
    expect(slugify("x".repeat(200)).length).toBeLessThanOrEqual(57);
  });
});

describe("createBundlePage", () => {
  it("creates an UNPUBLISHED page carrying the bundle id in an app metafield, and stores it on the bundle (scoped by shop)", async () => {
    const fake = new FakeShopify();
    const r = await createBundlePage("dev.myshopify.com", "b1", fake, opts);
    expect(r).toEqual({
      ok: true,
      gid: "gid://shopify/Page/1",
      handle: "bundle-pick-any-3-save",
      created: true,
    });
    const input = fake.pages.get("bundle-pick-any-3-save")!.input;
    expect(input).toMatchObject({ title: "Pick Any 3 & Save!", isPublished: false, body: "" });
    expect(input.metafields).toEqual([
      { namespace: "$app:bundlekit", key: "bundle_id", type: "single_line_text_field", value: "b1" },
    ]);
    expect(db.bundle.findFirst).toHaveBeenCalledWith({ where: { shopId: "shop1", id: "b1" } });
    expect(db.bundle.updateMany).toHaveBeenCalledWith({
      where: { shopId: "shop1", id: "b1" },
      data: { pageGid: "gid://shopify/Page/1", pageHandle: "bundle-pick-any-3-save" },
    });
  });
  it("is idempotent: a bundle that already has a page does not create another", async () => {
    db.bundle.findFirst.mockResolvedValue(
      bundle({ pageGid: "gid://shopify/Page/9", pageHandle: "existing" }),
    );
    const fake = new FakeShopify();
    expect(await createBundlePage("dev.myshopify.com", "b1", fake, opts)).toEqual({
      ok: true,
      gid: "gid://shopify/Page/9",
      handle: "existing",
      created: false,
    });
    expect(fake.pages.size).toBe(0);
  });
  it("tries another address when the handle is taken", async () => {
    const fake = new FakeShopify();
    fake.pages.set("bundle-pick-any-3-save", { id: "gid://shopify/Page/50", input: {} });
    const r = await createBundlePage("dev.myshopify.com", "b1", fake, opts);
    expect(r).toMatchObject({ ok: true, created: true });
    expect((r as { handle: string }).handle).toMatch(/^bundle-pick-any-3-save-[a-z0-9]{4}$/);
  });
  it("explains a missing permission in plain words, and stores nothing", async () => {
    const fake = new FakeShopify();
    fake.pageScopeDenied = true;
    const r = await createBundlePage("dev.myshopify.com", "b1", fake, opts);
    expect(r).toMatchObject({
      ok: false,
      message: expect.stringMatching(/needs permission to create pages.*approve the new permission/),
    });
    expect(db.bundle.updateMany).not.toHaveBeenCalled();
  });
  it("retries when Shopify is busy, and reports a clear message if it stays busy", async () => {
    const fake = new FakeShopify();
    fake.failures = ["http429", "http503"];
    expect(await createBundlePage("dev.myshopify.com", "b1", fake, opts)).toMatchObject({ ok: true });
    const busy = new FakeShopify();
    busy.failures = Array(10).fill("http503");
    expect(await createBundlePage("dev.myshopify.com", "b1", busy, { ...opts, maxRetries: 1 })).toEqual({
      ok: false,
      message: "Shopify was busy. Try again in a minute.",
    });
  });
  it("refuses fixed bundles (they live on the product page), unknown bundles and unknown shops", async () => {
    const fake = new FakeShopify();
    db.bundle.findFirst.mockResolvedValue(bundle({ type: "FIXED" }));
    expect(await createBundlePage("dev.myshopify.com", "b1", fake, opts)).toMatchObject({
      ok: false,
      message: expect.stringMatching(/product page/),
    });
    db.bundle.findFirst.mockResolvedValue(null);
    expect(await createBundlePage("dev.myshopify.com", "nope", fake, opts)).toMatchObject({ ok: false });
    db.shop.findUnique.mockResolvedValue(null);
    expect(await createBundlePage("x.myshopify.com", "b1", fake, opts)).toMatchObject({ ok: false });
    expect(fake.pages.size).toBe(0);
  });
  it("builds the admin link to publish the page", () => {
    expect(pageAdminUrl("dev.myshopify.com", "gid://shopify/Page/123")).toBe(
      "https://dev.myshopify.com/admin/pages/123",
    );
  });
});
