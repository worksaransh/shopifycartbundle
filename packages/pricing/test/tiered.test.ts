import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { computeBundleDiscount, type BundleRule, type BundleTier, type PricingLine } from "../src";

const line = (
  id: string,
  product: string,
  qty: number,
  price: number,
  over: Partial<PricingLine> = {},
): PricingLine => ({
  id,
  productId: product,
  variantId: `v-${product}`,
  quantity: qty,
  unitPriceMinor: price,
  bundleId: "b1",
  collectionIds: ["C1"],
  ...over,
});
const tiers = (type: BundleTier["discountType"], values: [number, number][]): BundleTier[] =>
  values.map(([quantity, discountValue]) => ({ quantity, discountType: type, discountValue }));
const pool = { collectionId: "C1", quantity: 1 };
const rule = (t: BundleTier[], component: BundleRule["components"][number] = pool): BundleRule => ({
  id: "b1",
  discountType: "PERCENT",
  discountValue: 10,
  components: [component],
  tiers: t,
});
const sum = (xs: { amountMinor: number }[]) => xs.reduce((a, b) => a + b.amountMinor, 0);

describe("any-item bundles (no collection needed)", () => {
  const any = (n: number, type: BundleRule["discountType"], value: number): BundleRule => ({
    id: "b1",
    discountType: type,
    discountValue: value,
    components: [{ any: true, quantity: n }],
  });
  const cart = [
    line("1", "A", 1, 40000, { collectionIds: [] }),
    line("2", "B", 1, 30000, { collectionIds: [] }),
    line("3", "C", 1, 50000, { collectionIds: [] }),
  ];

  it("pick any 3 products for a fixed price", () => {
    const r = computeBundleDiscount(any(3, "FIXED_PRICE", 99900), cart); // total 120000 -> pay 99900
    expect(r.totalMinor).toBe(20100);
    expect(sum(r.lineDiscounts)).toBe(20100);
    expect(r.instances).toBe(1);
  });
  it("is incomplete with fewer than N items, and counts only lines carrying the bundle id", () => {
    expect(computeBundleDiscount(any(3, "FIXED_PRICE", 99900), cart.slice(0, 2)).totalMinor).toBe(0);
    expect(
      computeBundleDiscount(any(3, "PERCENT", 10), [
        ...cart.slice(0, 2),
        line("4", "D", 1, 10000, { bundleId: null }),
      ]).totalMinor,
    ).toBe(0);
  });
  it("two groups of 3 give two instances", () => {
    const six = [...cart, line("4", "D", 1, 40000), line("5", "E", 1, 30000), line("6", "F", 1, 50000)];
    expect(computeBundleDiscount(any(3, "FIXED_PRICE", 99900), six).instances).toBe(2);
  });
});

describe("tiered bundles", () => {
  const unit = (q: number) => [line("1", "A", q, 40000)];
  const fixed = rule(
    tiers("FIXED_PRICE", [
      [3, 99900],
      [5, 149900],
    ]),
  );

  it("below the smallest tier: no discount", () => {
    expect(computeBundleDiscount(fixed, unit(2)).totalMinor).toBe(0);
  });
  it("at each tier: pay that tier's price", () => {
    expect(computeBundleDiscount(fixed, unit(3)).totalMinor).toBe(3 * 40000 - 99900); // 20100
    const five = computeBundleDiscount(fixed, unit(5));
    expect(five.totalMinor).toBe(5 * 40000 - 149900); // 50100
    expect(five.tierQuantity).toBe(5);
  });
  it("between tiers the lower tier applies to its quantity only; extras stay full price", () => {
    const r = computeBundleDiscount(fixed, unit(4));
    expect(r.tierQuantity).toBe(3);
    expect(r.coveredUnits).toEqual({ "1": 3 });
    expect(r.totalMinor).toBe(20100);
  });
  it("above the top tier the top tier applies to its quantity", () => {
    const r = computeBundleDiscount(fixed, unit(7));
    expect(r.tierQuantity).toBe(5);
    expect(r.coveredUnits).toEqual({ "1": 5 });
  });
  it("percent tiers and amount-off tiers", () => {
    expect(
      computeBundleDiscount(
        rule(
          tiers("PERCENT", [
            [2, 10],
            [3, 15],
          ]),
        ),
        unit(3),
      ).totalMinor,
    ).toBe(18000); // 15% of 120000
    expect(
      computeBundleDiscount(
        rule(
          tiers("AMOUNT", [
            [2, 5000],
            [4, 15000],
          ]),
        ),
        unit(4),
      ).totalMinor,
    ).toBe(15000);
  });
  it("a fixed price above the covered subtotal never raises the price", () => {
    expect(
      computeBundleDiscount(
        rule(
          tiers("FIXED_PRICE", [
            [2, 999999],
            [3, 999999],
          ]),
        ),
        unit(3),
      ).totalMinor,
    ).toBe(0);
  });
  it("works over several lines, covering units in cart order and reconciling to the total", () => {
    const lines = [line("1", "A", 2, 30000), line("2", "B", 2, 50000)];
    const r = computeBundleDiscount(
      rule(
        tiers("FIXED_PRICE", [
          [3, 120000],
          [4, 150000],
        ]),
      ),
      lines,
    );
    expect(r.tierQuantity).toBe(4);
    expect(sum(r.lineDiscounts)).toBe(r.totalMinor);
    expect(r.totalMinor).toBe(2 * 30000 + 2 * 50000 - 150000); // 10000
  });
  it("tiers over any item, and over a collection (lines outside the collection do not count)", () => {
    expect(
      computeBundleDiscount(
        rule(
          tiers("PERCENT", [
            [2, 10],
            [3, 20],
          ]),
          { any: true, quantity: 1 },
        ),
        [line("1", "A", 3, 10000, { collectionIds: [] })],
      ).totalMinor,
    ).toBe(6000);
    expect(
      computeBundleDiscount(
        rule(
          tiers("PERCENT", [
            [2, 10],
            [3, 20],
          ]),
        ),
        [line("1", "A", 3, 10000, { collectionIds: ["OTHER"] })],
      ).totalMinor,
    ).toBe(0);
  });
  it("invalid tier sets are ignored (no discount): too few, not increasing, bad percent, or a product pool", () => {
    expect(computeBundleDiscount(rule(tiers("PERCENT", [[3, 10]])), unit(3)).totalMinor).toBe(0);
    expect(
      computeBundleDiscount(
        rule(
          tiers("PERCENT", [
            [3, 10],
            [3, 15],
          ]),
        ),
        unit(3),
      ).totalMinor,
    ).toBe(0);
    expect(
      computeBundleDiscount(
        rule(
          tiers("PERCENT", [
            [2, 10],
            [3, 95],
          ]),
        ),
        unit(3),
      ).totalMinor,
    ).toBe(0);
    expect(
      computeBundleDiscount(
        rule(
          tiers("PERCENT", [
            [2, 10],
            [3, 15],
          ]),
          { productId: "A", quantity: 1 },
        ),
        unit(3),
      ).totalMinor,
    ).toBe(0);
    expect(
      computeBundleDiscount(
        rule(
          tiers("PERCENT", [
            [1, 10],
            [3, 15],
          ]),
        ),
        unit(3),
      ).totalMinor,
    ).toBe(0);
  });
});

describe("tiered and any-item properties", () => {
  const lineArb = fc.record({
    qty: fc.integer({ min: 0, max: 6 }),
    price: fc.integer({ min: 0, max: 5_000_000 }),
    variant: fc.constantFrom("v", ""),
    bundle: fc.constantFrom("b1", "b1", "b1", "other"),
  });
  const linesArb = fc
    .array(lineArb, { maxLength: 8 })
    .map((ls) =>
      ls.map((l, i) => line(`l${i}`, `P${i}`, l.qty, l.price, { variantId: l.variant, bundleId: l.bundle })),
    );
  const tiersArb = fc
    .uniqueArray(fc.integer({ min: 2, max: 12 }), { minLength: 2, maxLength: 5 })
    .chain((qs) => {
      const sorted = [...qs].sort((a, b) => a - b);
      return fc
        .tuple(
          fc.constantFrom("PERCENT", "AMOUNT", "FIXED_PRICE") as fc.Arbitrary<BundleTier["discountType"]>,
          fc.tuple(...sorted.map(() => fc.integer({ min: 1, max: 20_000_000 }))),
        )
        .map(([type, vals]) =>
          sorted.map((q, i) => ({
            quantity: q,
            discountType: type,
            discountValue: type === "PERCENT" ? (vals[i] % 90) + 1 : vals[i],
          })),
        );
    });
  const lt = (l: PricingLine) => l.quantity * l.unitPriceMinor;

  it("never exceeds a line total, reconciles to the total, covers at most the tier size, and FIXED_PRICE never raises the price", () => {
    fc.assert(
      fc.property(tiersArb, linesArb, fc.boolean(), (t, lines, anyPool) => {
        const r = computeBundleDiscount(rule(t, anyPool ? { any: true, quantity: 1 } : pool), lines);
        const byId = new Map(lines.map((l) => [l.id, l]));
        expect(sum(r.lineDiscounts)).toBe(r.totalMinor);
        for (const d of r.lineDiscounts) expect(d.amountMinor).toBeLessThanOrEqual(lt(byId.get(d.lineId)!));
        const coveredUnits = Object.values(r.coveredUnits).reduce((a, b) => a + b, 0);
        if (r.tierQuantity) {
          expect(coveredUnits).toBeLessThanOrEqual(r.tierQuantity);
          const tier = t.find((x) => x.quantity === r.tierQuantity)!;
          const coveredValue = lines.reduce((n, l) => n + (r.coveredUnits[l.id] ?? 0) * l.unitPriceMinor, 0);
          if (tier.discountType === "FIXED_PRICE")
            expect(coveredValue - r.totalMinor).toBe(Math.min(coveredValue, tier.discountValue));
          expect(r.totalMinor).toBeLessThanOrEqual(coveredValue);
        } else {
          expect(r.totalMinor).toBe(0);
        }
      }),
      { numRuns: 400 },
    );
  });

  it("the applied tier is the highest one the total quantity satisfies", () => {
    fc.assert(
      fc.property(tiersArb, fc.integer({ min: 0, max: 15 }), (t, qty) => {
        const r = computeBundleDiscount(rule(t), qty > 0 ? [line("1", "A", qty, 1000)] : []);
        const best = [...t].reverse().find((x) => x.quantity <= qty);
        if (!best) expect(r.tierQuantity).toBeUndefined();
        else expect(r.tierQuantity).toBe(best.quantity);
      }),
    );
  });
});
