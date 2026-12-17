import { describe, expect, it } from "vitest";
import {
  BUNDLE_TYPES,
  discountError,
  formatDiscountInput,
  parseDiscountInput,
  tierSummary,
} from "../app/lib/bundle-ui";
import { themeLinks } from "../app/lib/theme-links";

describe("parseDiscountInput", () => {
  it("percent: whole numbers only", () => {
    expect(parseDiscountInput("15", "PERCENT", 2)).toBe(15);
    expect(parseDiscountInput(" 15 ", "PERCENT", 2)).toBe(15);
    for (const bad of ["", "1.5", "-5", "abc", "10%"])
      expect(parseDiscountInput(bad, "PERCENT", 2)).toBeNaN();
  });
  it("money: decimals in the shop currency become minor units by exponent", () => {
    expect(parseDiscountInput("999", "FIXED_PRICE", 2)).toBe(99900);
    expect(parseDiscountInput("149.50", "AMOUNT", 2)).toBe(14950);
    expect(parseDiscountInput("1500", "FIXED_PRICE", 0)).toBe(1500); // JPY
    expect(parseDiscountInput("1.250", "FIXED_PRICE", 3)).toBe(1250); // KWD
    for (const bad of ["", "abc", "1.234", "1e3", "-1"])
      expect(parseDiscountInput(bad, "FIXED_PRICE", 2)).toBeNaN();
  });
  it("round-trips with formatDiscountInput", () => {
    for (const [v, t, e] of [
      ["99900", "FIXED_PRICE", 2],
      ["15", "PERCENT", 2],
      ["1500", "AMOUNT", 0],
    ] as const) {
      expect(String(parseDiscountInput(formatDiscountInput(v, t, e), t, e))).toBe(v);
    }
    expect(formatDiscountInput("99900", "FIXED_PRICE", 2)).toBe("999.00");
  });
  it("error text says what to enter", () => {
    expect(discountError("PERCENT")).toMatch(/1 to 90/);
    expect(discountError("FIXED_PRICE")).toMatch(/149.50/);
  });
});

describe("labels and summaries", () => {
  it("names all three bundle types with an example", () => {
    expect(Object.keys(BUNDLE_TYPES)).toEqual(["FIXED", "MIX_MATCH", "ANY_ITEM"]);
    expect(BUNDLE_TYPES.ANY_ITEM.example).toMatch(/any 3 items/i);
  });
  it("summarises tiers by discount type", () => {
    const money = (m: number) => `₹${m / 100}`;
    const tiers = [
      { quantity: 3, discountValue: "99900" },
      { quantity: 5, discountValue: "149900" },
    ];
    expect(tierSummary(tiers, "FIXED_PRICE", money)).toBe("3 for ₹999 · 5 for ₹1499");
    expect(
      tierSummary(
        [
          { quantity: 2, discountValue: 10 },
          { quantity: 3, discountValue: 20 },
        ],
        "PERCENT",
        money,
      ),
    ).toBe("2 → 10% off · 3 → 20% off");
    expect(tierSummary([{ quantity: 2, discountValue: "5000" }], "AMOUNT", money)).toBe("2 → ₹50 off");
  });
  it("the builder block deep link targets the page template", () => {
    expect(themeLinks("dev.myshopify.com", "KEY").builderBlock).toBe(
      "https://dev.myshopify.com/admin/themes/current/editor?template=page&addAppBlockId=KEY/bundle-builder&target=newAppsSection",
    );
  });
});
