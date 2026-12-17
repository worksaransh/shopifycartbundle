import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { computeBogoDiscount, computeCartDiscounts, type BogoRule, type PricingLine } from "../src";

const P = (n: number) => `gid://shopify/Product/${n}`;
const line = (
  id: string,
  product: number,
  qty: number,
  price: number,
  extra: Partial<PricingLine> = {},
): PricingLine => ({
  id,
  productId: P(product),
  variantId: `gid://shopify/ProductVariant/${product}`,
  quantity: qty,
  unitPriceMinor: price,
  ...extra,
});
const same: BogoRule = {
  id: "b1",
  buyType: "PRODUCT",
  buyIds: [P(1), P(2)],
  buyQty: 2,
  getType: "SAME",
  getIds: [],
  getQty: 1,
  percentOff: 100,
};
const gift: BogoRule = {
  id: "g1",
  buyType: "PRODUCT",
  buyIds: [P(1)],
  buyQty: 2,
  getType: "PRODUCT",
  getIds: [P(9)],
  getQty: 1,
  percentOff: 100,
};

describe("BOGO", () => {
  it("buy 2 get 1 free of the same pool: cheapest unit free", () => {
    const r = computeBogoDiscount(same, [line("a", 1, 2, 1000), line("b", 2, 1, 400)]);
    expect(r.totalMinor).toBe(400);
    expect(r.freeUnits).toEqual({ b: 1 });
  });
  it("needs a full group", () => {
    expect(computeBogoDiscount(same, [line("a", 1, 2, 1000)]).totalMinor).toBe(0);
  });
  it("two groups give two free units, spread over lines cheapest first", () => {
    const r = computeBogoDiscount(same, [line("a", 1, 4, 1000), line("b", 2, 2, 300)]);
    expect(r.totalMinor).toBe(600);
    expect(r.freeUnits).toEqual({ b: 2 });
  });
  it("free gift needs the buy quantity and the gift in the cart", () => {
    expect(computeBogoDiscount(gift, [line("a", 1, 1, 1000), line("g", 9, 1, 500)]).totalMinor).toBe(0);
    expect(computeBogoDiscount(gift, [line("a", 1, 2, 1000)]).totalMinor).toBe(0);
    expect(computeBogoDiscount(gift, [line("a", 1, 2, 1000), line("g", 9, 1, 500)]).totalMinor).toBe(500);
  });
  it("gift is capped by the number of earned sets", () => {
    const r = computeBogoDiscount(gift, [line("a", 1, 2, 1000), line("g", 9, 3, 500)]);
    expect(r.freeUnits).toEqual({ g: 1 });
    expect(r.totalMinor).toBe(500);
  });
  it("percent below 100 discounts only that share", () => {
    const r = computeBogoDiscount({ ...gift, percentOff: 50 }, [line("a", 1, 2, 1000), line("g", 9, 1, 501)]);
    expect(r.totalMinor).toBe(251);
  });
  it("collection targets use collectionIds", () => {
    const rule: BogoRule = { ...same, buyType: "COLLECTION", buyIds: ["gid://shopify/Collection/5"] };
    const c = { collectionIds: ["gid://shopify/Collection/5"] };
    expect(computeBogoDiscount(rule, [line("a", 1, 3, 100, c)]).totalMinor).toBe(100);
    expect(computeBogoDiscount(rule, [line("a", 1, 3, 100)]).totalMinor).toBe(0);
  });
  it("invalid rules never discount", () => {
    for (const bad of [
      { buyQty: 0 },
      { getQty: 1.5 },
      { percentOff: 0 },
      { percentOff: 101 },
      { buyIds: [] },
    ])
      expect(computeBogoDiscount({ ...same, ...bad }, [line("a", 1, 9, 100)]).totalMinor).toBe(0);
  });
  it("cart: a bundled line is skipped and volume does not stack on a BOGO line", () => {
    const lines = [line("a", 1, 3, 100)];
    const r = computeCartDiscounts(
      {
        bundles: [],
        bogo: [same],
        volume: [
          {
            id: "v",
            targetType: "PRODUCT",
            targetIds: [P(1)],
            mode: "GROUP",
            tiers: [{ minQty: 2, percentOff: 10 }],
          },
        ],
        upsells: [],
        stackVolumeWithBundles: false,
      },
      lines,
    );
    expect(r.allocations.map((a) => a.source)).toEqual(["BOGO"]);
    expect(r.totalMinor).toBe(100);
  });
  it("property: never discounts more than the lines are worth, never more units than exist", () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.tuple(
            fc.integer({ min: 1, max: 3 }),
            fc.integer({ min: 1, max: 6 }),
            fc.integer({ min: 0, max: 5000 }),
          ),
          {
            maxLength: 6,
          },
        ),
        fc.integer({ min: 1, max: 4 }),
        fc.integer({ min: 1, max: 3 }),
        fc.integer({ min: 1, max: 100 }),
        (ls, buyQty, getQty, pct) => {
          const lines = ls.map(([p, q, price], i) => line(`l${i}`, p, q, price));
          const r = computeBogoDiscount({ ...same, buyQty, getQty, percentOff: pct }, lines);
          const worth = lines.reduce((n, l) => n + l.quantity * l.unitPriceMinor, 0);
          const freeCount = Object.values(r.freeUnits).reduce((n, x) => n + x, 0);
          const pool = lines
            .filter((l) => same.buyIds.includes(l.productId))
            .reduce((n, l) => n + l.quantity, 0);
          return r.totalMinor <= worth && freeCount <= Math.floor(pool / (buyQty + getQty)) * getQty;
        },
      ),
    );
  });
});
