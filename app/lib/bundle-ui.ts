import { decimalToMinor, minorToDecimal } from "@bundlekit/pricing";

export type BundleKind = "FIXED" | "MIX_MATCH" | "ANY_ITEM";
export type DiscountKind = "PERCENT" | "AMOUNT" | "FIXED_PRICE";

/** Merchant-facing names, with a one-line example, used by the wizard, list and edit page. */
export const BUNDLE_TYPES: Record<BundleKind, { label: string; short: string; example: string }> = {
  FIXED: {
    label: "Fixed bundle",
    short: "Fixed",
    example: "Specific products sold together. Example: a mug and a plate for ₹999.",
  },
  MIX_MATCH: {
    label: "Mix and match",
    short: "Mix and match",
    example: "Shoppers pick items from one collection. Example: any 3 candles for ₹999.",
  },
  ANY_ITEM: {
    label: "Any items",
    short: "Any items",
    example: "Shoppers pick items from your whole store. Example: any 3 items for ₹999.",
  },
};

/**
 * What the merchant typed -> what is stored. Percent: a whole number. Amount / fixed price: a decimal in the shop
 * currency, converted to minor units with the currency's own exponent. NaN means "not valid yet" (show an inline error).
 */
export function parseDiscountInput(text: string, type: DiscountKind, exponent: number): number {
  const t = text.trim();
  if (type === "PERCENT") return /^\d+$/.test(t) ? Number(t) : NaN;
  try {
    return decimalToMinor(t, exponent);
  } catch {
    return NaN;
  }
}

/** Stored value -> what the merchant sees in the field. */
export function formatDiscountInput(stored: string | number, type: DiscountKind, exponent: number): string {
  return type === "PERCENT" ? String(stored) : minorToDecimal(Number(stored), exponent);
}

export function discountError(type: DiscountKind): string {
  return type === "PERCENT" ? "Enter a whole number from 1 to 90." : "Enter an amount like 150 or 149.50.";
}

interface TierLike {
  quantity: number;
  discountValue: string | number;
}

/** One line for lists: "3 for ₹999 · 5 for ₹1,499" (fixed price), "3 → 10% off" (percent), "3 → ₹50 off" (amount). */
export function tierSummary(tiers: TierLike[], type: DiscountKind, money: (minor: number) => string): string {
  return tiers
    .map((t) => {
      const v = Number(t.discountValue);
      return type === "FIXED_PRICE"
        ? `${t.quantity} for ${money(v)}`
        : type === "PERCENT"
          ? `${t.quantity} → ${v}% off`
          : `${t.quantity} → ${money(v)} off`;
    })
    .join(" · ");
}
