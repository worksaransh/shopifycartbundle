import { describe, expect, it } from "vitest";
import { cartLinesDiscountsGenerateRun, type FunctionInput } from "../src/run";

const P = (n: number) => `gid://shopify/Product/${n}`;
const C = (n: number) => `gid://shopify/Collection/${n}`;

interface LineSpec {
  id: string;
  product: number;
  qty?: number;
  price?: string;
  bundle?: string;
  upsell?: string;
  inCollections?: number[];
  type?: string;
}

function cart(
  lines: LineSpec[],
  pack: unknown | null | string,
  currency = "INR",
  today: string | null = "2026-11-14",
): FunctionInput {
  const colls = [...new Set(lines.flatMap((l) => l.inCollections ?? []))];
  return {
    cart: {
      cost: { subtotalAmount: { currencyCode: currency } },
      lines: lines.map((l) => ({
        id: `gid://shopify/CartLine/${l.id}`,
        quantity: l.qty ?? 1,
        bundleId: l.bundle ? { value: l.bundle } : null,
        upsellId: l.upsell ? { value: l.upsell } : null,
        cost: { amountPerQuantity: { amount: l.price ?? "100.00" } },
        merchandise:
          l.type && l.type !== "ProductVariant"
            ? { __typename: l.type }
            : {
                __typename: "ProductVariant",
                id: `gid://shopify/ProductVariant/${l.product}01`,
                product: {
                  id: P(l.product),
                  inCollections: colls.map((c) => ({
                    collectionId: C(c),
                    isMember: !!l.inCollections?.includes(c),
                  })),
                },
              },
      })),
    },
    shop: today === null ? null : { localTime: { date: today } },
    discountNode: {
      metafield: pack === null ? null : { value: typeof pack === "string" ? pack : JSON.stringify(pack) },
    },
  };
}

const L = (id: string) => `gid://shopify/CartLine/${id}`;
const pack = (over: Record<string, unknown> = {}) => ({
  schemaVersion: 1,
  bundles: [],
  volume: [],
  upsells: [],
  stackVolumeWithBundles: false,
  collectionIds: [],
  ...over,
});
const pair = (type = "PERCENT", value = "15", extra: Record<string, unknown> = {}) => ({
  id: "b1",
  title: "Pair",
  type: "FIXED",
  discountType: type,
  discountValue: value,
  components: [
    { productId: P(1), quantity: 1 },
    { productId: P(2), quantity: 1 },
  ],
  ...extra,
});
const tiers = [
  { minQty: 2, percentOff: 10 },
  { minQty: 3, percentOff: 15 },
  { minQty: 5, percentOff: 20 },
];
const vol = (targetIds: string[], targetType = "PRODUCT", mode = "GROUP") => ({
  id: "v1",
  targetType,
  targetIds,
  mode,
  tiers,
});

/** candidates flattened: [{ line, quantity, amount, message }] */
function out(input: FunctionInput) {
  const r = cartLinesDiscountsGenerateRun(input);
  const op = r.operations[0] as
    { productDiscountsAdd?: { candidates: any[]; selectionStrategy: string } } | undefined; // eslint-disable-line @typescript-eslint/no-explicit-any
  return {
    raw: r,
    c: (op?.productDiscountsAdd?.candidates ?? []).map((c) => ({
      line: c.targets[0].cartLine.id as string,
      quantity: c.targets[0].cartLine.quantity as number,
      amount: c.value.fixedAmount.amount as string,
      message: c.message as string,
    })),
    strategy: op?.productDiscountsAdd?.selectionStrategy,
  };
}
const total = (c: { amount: string }[]) => c.reduce((n, x) => n + Number(x.amount), 0);

describe("bundles", () => {
  it("1. complete fixed bundle, percent: discount split across both lines", () => {
    const r = out(
      cart(
        [
          { id: "1", product: 1, price: "200.00", bundle: "b1" },
          { id: "2", product: 2, price: "100.00", bundle: "b1" },
        ],
        pack({ bundles: [pair()] }),
      ),
    );
    expect(r.c).toEqual([
      { line: L("1"), quantity: 1, amount: "30.00", message: "Bundle: Pair" },
      { line: L("2"), quantity: 1, amount: "15.00", message: "Bundle: Pair" },
    ]);
    expect(r.strategy).toBe("ALL");
  });
  it("2. incomplete bundle (one component removed) gets no discount", () => {
    expect(out(cart([{ id: "1", product: 1, bundle: "b1" }], pack({ bundles: [pair()] }))).c).toEqual([]);
  });
  it("3. extra quantity: only the covered units are discounted", () => {
    const r = out(
      cart(
        [
          { id: "1", product: 1, qty: 3, bundle: "b1" },
          { id: "2", product: 2, bundle: "b1" },
        ],
        pack({ bundles: [pair("PERCENT", "10")] }),
      ),
    );
    expect(r.c.map((x) => [x.line, x.quantity, x.amount])).toEqual([
      [L("1"), 1, "10.00"],
      [L("2"), 1, "10.00"],
    ]);
  });
  it("4. two bundle instances", () => {
    const r = out(
      cart(
        [
          { id: "1", product: 1, qty: 2, bundle: "b1" },
          { id: "2", product: 2, qty: 2, bundle: "b1" },
        ],
        pack({ bundles: [pair("PERCENT", "10")] }),
      ),
    );
    expect(total(r.c)).toBeCloseTo(40);
    expect(r.c.map((x) => x.quantity)).toEqual([2, 2]);
  });
  it("5. AMOUNT off per bundle", () => {
    expect(
      total(
        out(
          cart(
            [
              { id: "1", product: 1, bundle: "b1" },
              { id: "2", product: 2, bundle: "b1" },
            ],
            pack({ bundles: [pair("AMOUNT", "5000")], currency: "INR" }),
          ),
        ).c,
      ),
    ).toBeCloseTo(50);
  });
  it("6. FIXED_PRICE bundle, and it never raises the price", () => {
    const lines = [
      { id: "1", product: 1, bundle: "b1" },
      { id: "2", product: 2, bundle: "b1" },
    ];
    expect(
      total(out(cart(lines, pack({ bundles: [pair("FIXED_PRICE", "15000")], currency: "INR" }))).c),
    ).toBeCloseTo(50);
    expect(out(cart(lines, pack({ bundles: [pair("FIXED_PRICE", "99999")], currency: "INR" }))).c).toEqual(
      [],
    );
  });
  it("7. mix-and-match: any 3 from a collection", () => {
    const b = {
      id: "b1",
      title: "Any 3",
      type: "MIX_MATCH",
      discountType: "PERCENT",
      discountValue: "20",
      components: [{ collectionId: C(9), quantity: 3 }],
    };
    const three = [1, 2, 3].map((n) => ({ id: String(n), product: n, bundle: "b1", inCollections: [9] }));
    expect(total(out(cart(three, pack({ bundles: [b], collectionIds: [C(9)] }))).c)).toBeCloseTo(60);
    expect(out(cart(three.slice(0, 2), pack({ bundles: [b], collectionIds: [C(9)] }))).c).toEqual([]);
  });
  it("8. a line with another or no _bundle_id is ignored", () => {
    expect(
      out(
        cart(
          [
            { id: "1", product: 1, bundle: "other" },
            { id: "2", product: 2 },
          ],
          pack({ bundles: [pair()] }),
        ),
      ).c,
    ).toEqual([]);
  });
});

describe("volume tiers", () => {
  const lines = (q: number) => [{ id: "1", product: 1, qty: q }];
  it("9. tier boundaries: below, at and above each tier", () => {
    const p = pack({ volume: [vol([P(1)])] });
    const pct = (q: number) => total(out(cart(lines(q), p)).c) / (q * 100);
    expect(out(cart(lines(1), p)).c).toEqual([]);
    expect(pct(2)).toBeCloseTo(0.1);
    expect(pct(3)).toBeCloseTo(0.15);
    expect(pct(4)).toBeCloseTo(0.15);
    expect(pct(5)).toBeCloseTo(0.2);
    expect(pct(50)).toBeCloseTo(0.2);
  });
  it("10. collection target with 60 lines sums exactly to the tier percent", () => {
    const many = Array.from({ length: 60 }, (_, i) => ({
      id: String(i),
      product: 100 + i,
      price: (19.99 + i).toFixed(2),
      inCollections: [5],
    }));
    const r = out(cart(many, pack({ volume: [vol([C(5)], "COLLECTION")], collectionIds: [C(5)] })));
    const subtotal = many.reduce((n, l) => n + Number(l.price), 0);
    expect(r.c).toHaveLength(60);
    expect(total(r.c)).toBeCloseTo(subtotal * 0.2, 1);
  });
  it("11. PER_LINE picks each line's own tier", () => {
    const r = out(
      cart(
        [
          { id: "1", product: 1, qty: 2 },
          { id: "2", product: 1, qty: 1 },
        ],
        pack({ volume: [vol([P(1)], "PRODUCT", "PER_LINE")] }),
      ),
    );
    expect(r.c.map((x) => [x.line, x.amount])).toEqual([[L("1"), "20.00"]]);
  });
});

describe("conflicts and upsells", () => {
  const bundledCart = [
    { id: "1", product: 1, qty: 3, bundle: "b1" },
    { id: "2", product: 2, bundle: "b1" },
  ];
  it("12. bundled lines do not also get a volume discount by default", () => {
    const r = out(cart(bundledCart, pack({ bundles: [pair("PERCENT", "10")], volume: [vol([P(1)])] })));
    expect(r.c.every((x) => x.message.startsWith("Bundle"))).toBe(true);
  });
  it("13. stacking enabled: volume also applies, never beyond the line total", () => {
    const r = out(
      cart(
        bundledCart,
        pack({
          bundles: [pair("PERCENT", "90")],
          volume: [
            {
              ...vol([P(1)]),
              tiers: [
                { minQty: 2, percentOff: 90 },
                { minQty: 3, percentOff: 90 },
              ],
            },
          ],
          stackVolumeWithBundles: true,
        }),
      ),
    );
    const line1 = r.c.filter((x) => x.line === L("1"));
    expect(line1.map((x) => x.message.split(" ")[0])).toEqual(["Bundle:", "Volume"]);
    expect(total(line1)).toBeLessThanOrEqual(300);
  });
  it("14. upsell with a valid _upsell_id and offered product gets its percent", () => {
    const r = out(
      cart(
        [{ id: "1", product: 7, price: "200.00", upsell: "u1" }],
        pack({ upsells: [{ id: "u1", offerIds: [P(7)], percentOff: 10 }] }),
      ),
    );
    expect(r.c).toEqual([{ line: L("1"), quantity: 1, amount: "20.00", message: "Offer 10% off" }]);
  });
  it("15. upsell id on the wrong product, or unknown id, gets nothing (cannot be spoofed)", () => {
    const p = pack({ upsells: [{ id: "u1", offerIds: [P(7)], percentOff: 10 }] });
    expect(out(cart([{ id: "1", product: 8, upsell: "u1" }], p)).c).toEqual([]);
    expect(out(cart([{ id: "1", product: 7, upsell: "forged" }], p)).c).toEqual([]);
  });
});

describe("currency and safety", () => {
  it("16. zero-decimal currency (JPY) stays in whole units", () => {
    const r = out(
      cart(
        [
          { id: "1", product: 1, price: "1500", bundle: "b1" },
          { id: "2", product: 2, price: "500", bundle: "b1" },
        ],
        pack({ bundles: [pair("PERCENT", "10")] }),
        "JPY",
      ),
    );
    expect(r.c.map((x) => x.amount)).toEqual(["150", "50"]);
  });
  it("17. three-decimal currency (KWD)", () => {
    const r = out(
      cart(
        [
          { id: "1", product: 1, price: "10.000", bundle: "b1" },
          { id: "2", product: 2, price: "5.500", bundle: "b1" },
        ],
        pack({ bundles: [pair("PERCENT", "10")] }),
        "KWD",
      ),
    );
    expect(r.c.map((x) => x.amount)).toEqual(["1.000", "0.550"]);
  });
  it("18. mixed currency: fixed amounts are skipped, percent still applies", () => {
    const lines = [
      { id: "1", product: 1, bundle: "b1" },
      { id: "2", product: 2, bundle: "b1" },
    ];
    const p = pack({ currency: "INR", bundles: [pair("AMOUNT", "5000")] });
    expect(out(cart(lines, p, "USD")).c).toEqual([]);
    expect(
      out(cart(lines, pack({ currency: "INR", bundles: [pair("PERCENT", "10")] }), "USD")).c,
    ).toHaveLength(2);
  });
  it("19. fails open: missing, corrupt, wrong-version or hostile config gives no discount and never throws", () => {
    const lines = [{ id: "1", product: 1, bundle: "b1" }];
    for (const bad of [
      null,
      "{not json",
      "[]",
      JSON.stringify({ schemaVersion: 2 }),
      JSON.stringify({ schemaVersion: 1, bundles: [{ id: "b1" }] }),
      "null",
    ]) {
      expect(() => cartLinesDiscountsGenerateRun(cart(lines, bad))).not.toThrow();
      expect(cartLinesDiscountsGenerateRun(cart(lines, bad)).operations).toEqual([]);
    }
    expect(cartLinesDiscountsGenerateRun({ cart: { lines: null } } as never).operations).toEqual([]);
  });
  it("20. non-variant merchandise, zero quantity and bad prices are skipped; a 100-line cart is fine", () => {
    const lines: LineSpec[] = [
      { id: "1", product: 1, bundle: "b1" },
      { id: "2", product: 2, bundle: "b1" },
      { id: "3", product: 3, type: "CustomProduct" },
      { id: "4", product: 1, qty: 0, bundle: "b1" },
      { id: "5", product: 1, price: "abc", bundle: "b1" },
      ...Array.from({ length: 95 }, (_, i) => ({ id: `x${i}`, product: 500 + i })),
    ];
    const started = Date.now();
    const r = out(cart(lines, pack({ bundles: [pair()], volume: [vol([P(1)])] })));
    expect(Date.now() - started).toBeLessThan(500);
    expect(r.c.map((x) => x.line)).toEqual([L("1"), L("2")]);
  });
});

describe("date windows (shop timezone, inclusive)", () => {
  const lines = [{ id: "1", product: 1, qty: 2 }];
  const dated = (startsAt?: string, endsAt?: string) =>
    pack({ volume: [{ ...vol([P(1)]), startsAt, endsAt }] });
  const applies = (p: unknown, today: string | null) => out(cart(lines, p, "INR", today)).c.length > 0;
  it("21. before start: no; on start: yes; on end: yes; after end: no", () => {
    const p = dated("2026-11-14", "2026-11-20");
    expect(applies(p, "2026-11-13")).toBe(false);
    expect(applies(p, "2026-11-14")).toBe(true);
    expect(applies(p, "2026-11-20")).toBe(true);
    expect(applies(p, "2026-11-21")).toBe(false);
  });
  it("22. open-ended windows and rules without dates", () => {
    expect(applies(dated("2026-11-01"), "2027-05-01")).toBe(true);
    expect(applies(dated(undefined, "2026-12-31"), "2026-01-01")).toBe(true);
    expect(applies(dated(), "2026-11-14")).toBe(true);
  });
  it("23. unknown shop date: dated rules are skipped (fail safe), undated rules still apply", () => {
    expect(applies(dated("2026-11-01", "2026-12-01"), null)).toBe(false);
    expect(applies(dated(), null)).toBe(true);
  });
  it("24. bundles honour windows too", () => {
    const b = pair("PERCENT", "10", { startsAt: "2026-12-01" });
    const l = [
      { id: "1", product: 1, bundle: "b1" },
      { id: "2", product: 2, bundle: "b1" },
    ];
    expect(out(cart(l, pack({ bundles: [b] }), "INR", "2026-11-14")).c).toEqual([]);
    expect(out(cart(l, pack({ bundles: [b] }), "INR", "2026-12-01")).c).toHaveLength(2);
  });
});

describe("any-item and tiered bundles", () => {
  const anyBundle = (extra: Record<string, unknown> = {}) => ({
    id: "b1",
    title: "Any 3",
    type: "ANY_ITEM",
    discountType: "FIXED_PRICE",
    discountValue: "99900",
    components: [{ any: true, quantity: 3 }],
    ...extra,
  });
  const tier = (quantity: number, discountType: string, discountValue: string) => ({
    quantity,
    discountType,
    discountValue,
  });
  const fixedTiers = [tier(3, "FIXED_PRICE", "99900"), tier(5, "FIXED_PRICE", "149900")];
  const tiered = (tiers: unknown[], extra: Record<string, unknown> = {}) =>
    anyBundle({ title: "Pick more", tiers, discountValue: "1", ...extra });
  const items = (n: number, price = "400.00") =>
    Array.from({ length: n }, (_, i) => ({ id: String(i + 1), product: 10 + i, price, bundle: "b1" }));

  it("25. any 3 items for a fixed price: the discount is the difference, split across the lines", () => {
    const r = out(
      cart(
        [
          { id: "1", product: 1, price: "400.00", bundle: "b1" },
          { id: "2", product: 2, price: "300.00", bundle: "b1" },
          { id: "3", product: 3, price: "500.00", bundle: "b1" },
        ],
        pack({ currency: "INR", bundles: [anyBundle()] }),
      ),
    );
    expect(total(r.c)).toBeCloseTo(201); // 1200 - 999
    expect(r.c).toHaveLength(3);
    expect(r.c.every((x) => x.message === "Bundle: Any 3")).toBe(true);
  });
  it("26. any-item bundle with fewer than N items, or items without the bundle id, gets nothing", () => {
    expect(out(cart(items(2), pack({ currency: "INR", bundles: [anyBundle()] }))).c).toEqual([]);
    expect(
      out(
        cart(
          [...items(2), { id: "9", product: 99, price: "400.00" }],
          pack({ currency: "INR", bundles: [anyBundle()] }),
        ),
      ).c,
    ).toEqual([]);
  });
  it("27. tiers: 3 items pay the 3-tier price, 5 items pay the 5-tier price", () => {
    const p = pack({ currency: "INR", bundles: [tiered(fixedTiers)] });
    expect(total(out(cart(items(3), p)).c)).toBeCloseTo(1200 - 999);
    expect(total(out(cart(items(5), p)).c)).toBeCloseTo(2000 - 1499);
    expect(out(cart(items(2), p)).c).toEqual([]);
  });
  it("28. 4 items: the 3-tier covers 3 units, the 4th is left at full price", () => {
    const r = out(cart(items(4), pack({ currency: "INR", bundles: [tiered(fixedTiers)] })));
    expect(r.c.map((x) => x.line)).toEqual([L("1"), L("2"), L("3")]);
    expect(total(r.c)).toBeCloseTo(1200 - 999);
  });
  it("29. percent tiers work in any currency; fixed-price tiers are skipped for a cart in another currency", () => {
    const lines = items(3, "10.00");
    expect(
      out(
        cart(
          lines,
          pack({ currency: "INR", bundles: [tiered([tier(2, "PERCENT", "10"), tier(3, "PERCENT", "20")])] }),
          "USD",
        ),
      ).c.length,
    ).toBeGreaterThan(0);
    expect(out(cart(lines, pack({ currency: "INR", bundles: [tiered(fixedTiers)] }), "USD")).c).toEqual([]);
  });
  it("30. tiered mix-and-match counts only lines in its collection", () => {
    const b = {
      id: "b1",
      title: "Pick",
      type: "MIX_MATCH",
      discountType: "PERCENT",
      discountValue: "1",
      components: [{ collectionId: C(9), quantity: 1 }],
      tiers: [tier(2, "PERCENT", "10"), tier(3, "PERCENT", "20")],
    };
    const lines = [
      { id: "1", product: 1, bundle: "b1", inCollections: [9] },
      { id: "2", product: 2, bundle: "b1", inCollections: [9] },
      { id: "3", product: 3, bundle: "b1" },
    ];
    const r = out(cart(lines, pack({ bundles: [b], collectionIds: [C(9)] })));
    expect(r.c.map((x) => x.line)).toEqual([L("1"), L("2")]); // 2 in the collection -> the 10% tier; the 3rd line is outside it
    expect(total(r.c)).toBeCloseTo(20);
  });
  it("31. a bundled line does not also get a volume discount (default), tiered or not", () => {
    const vol = { id: "v1", targetType: "PRODUCT", targetIds: [P(10), P(11), P(12)], mode: "GROUP", tiers };
    const r = out(cart(items(3), pack({ currency: "INR", bundles: [tiered(fixedTiers)], volume: [vol] })));
    expect(r.c.every((x) => x.message.startsWith("Bundle"))).toBe(true);
  });
  it("32. malformed tiers (not increasing, too few, bad percent, any non-object) give no discount and never throw", () => {
    const bad = [
      [tier(5, "FIXED_PRICE", "1"), tier(3, "FIXED_PRICE", "1")],
      [tier(3, "FIXED_PRICE", "1")],
      [tier(2, "PERCENT", "10"), tier(3, "PERCENT", "95")],
      "oops",
      [null, null],
    ];
    for (const t of bad) {
      const input = cart(items(5), pack({ currency: "INR", bundles: [tiered(t as unknown[])] }));
      expect(() => cartLinesDiscountsGenerateRun(input)).not.toThrow();
      expect(out(input).c).toEqual([]);
    }
  });
  it("33. date windows apply to tiered bundles too", () => {
    const p = pack({
      currency: "INR",
      bundles: [tiered(fixedTiers, { startsAt: "2026-12-20", endsAt: "2026-12-31" })],
    });
    expect(out(cart(items(3), p, "INR", "2026-12-19")).c).toEqual([]);
    expect(out(cart(items(3), p, "INR", "2026-12-20")).c.length).toBe(3);
  });

  const bogo = (over: object = {}) => ({
    id: "g1",
    title: "Buy 2 get 1 free",
    buyType: "PRODUCT",
    buyIds: [P(1), P(2)],
    buyQty: 2,
    getType: "SAME",
    getIds: [],
    getQty: 1,
    percentOff: 100,
    ...over,
  });
  it("34. buy 2 get 1 free: the cheapest unit is free and the message names the offer", () => {
    const r = out(
      cart(
        [
          { id: "1", product: 1, qty: 2, price: "500.00" },
          { id: "2", product: 2, price: "300.00" },
        ],
        pack({ currency: "INR", bogo: [bogo()] }),
      ),
    );
    expect(total(r.c)).toBeCloseTo(300);
    expect(r.c).toHaveLength(1);
    expect(r.c[0].message).toBe("Offer: Buy 2 get 1 free");
  });
  it("35. free gift: buy 2 of product 1, gift product 9 is free only when it is in the cart", () => {
    const p = pack({
      currency: "INR",
      bogo: [bogo({ getType: "PRODUCT", getIds: [P(9)], buyIds: [P(1)] })],
    });
    expect(out(cart([{ id: "1", product: 1, qty: 2, price: "500.00" }], p)).c).toEqual([]);
    const r = out(
      cart(
        [
          { id: "1", product: 1, qty: 2, price: "500.00" },
          { id: "9", product: 9, price: "250.00" },
        ],
        p,
      ),
    );
    expect(total(r.c)).toBeCloseTo(250);
  });
  it("36. collection buy target uses the cart's collection membership; windows apply", () => {
    const p = pack({
      currency: "INR",
      collectionIds: [C(5)],
      bogo: [bogo({ buyType: "COLLECTION", buyIds: [C(5)], startsAt: "2026-12-20" })],
    });
    const lines = [{ id: "1", product: 1, qty: 3, price: "100.00", inCollections: [5] }];
    expect(out(cart(lines, p, "INR", "2026-12-19")).c).toEqual([]);
    expect(total(out(cart(lines, p, "INR", "2026-12-20")).c)).toBeCloseTo(100);
  });
  it("37. a malformed bogo rule gives no discount and never throws", () => {
    for (const bad of [{ buyQty: 0 }, { percentOff: 150 }, { buyIds: [] }, { getQty: "x" }]) {
      const input = cart(
        [{ id: "1", product: 1, qty: 9, price: "100.00" }],
        pack({ currency: "INR", bogo: [bogo(bad)] }),
      );
      expect(out(input).c).toEqual([]);
    }
  });
});
