import { isPriceable } from "./lines";
import { percentOf } from "./money";
import type { BogoRule, DiscountResult, PricingLine, TargetType } from "./types";

export interface BogoResult extends DiscountResult {
  /** Units discounted per line id. */
  freeUnits: Record<string, number>;
}

const matches = (type: TargetType, ids: readonly string[], l: PricingLine) =>
  type === "PRODUCT" ? ids.includes(l.productId) : !!l.collectionIds?.some((c) => ids.includes(c));

export function validBogo(r: BogoRule): boolean {
  const int = Number.isInteger;
  return (
    int(r.buyQty) &&
    r.buyQty >= 1 &&
    int(r.getQty) &&
    r.getQty >= 1 &&
    int(r.percentOff) &&
    r.percentOff >= 1 &&
    r.percentOff <= 100 &&
    r.buyIds.length > 0 &&
    (r.getType === "SAME" || r.getIds.length > 0)
  );
}

/**
 * Pure. The discounted units are always the CHEAPEST eligible units (ties: cart order), so a shopper never
 * gets the dearest item free by accident and results do not depend on line order.
 */
export function computeBogoDiscount(
  rule: BogoRule,
  lines: readonly PricingLine[],
  opts: { excludeLineIds?: ReadonlySet<string> } = {},
): BogoResult {
  const none: BogoResult = { totalMinor: 0, lineDiscounts: [], freeUnits: {} };
  if (!validBogo(rule)) return none;
  const usable = lines.filter((l) => isPriceable(l) && !opts.excludeLineIds?.has(l.id));
  const buyLines = usable.filter((l) => matches(rule.buyType, rule.buyIds, l));
  const units = (ls: readonly PricingLine[]) => ls.reduce((n, l) => n + l.quantity, 0);

  let pool: readonly PricingLine[];
  let free: number;
  if (rule.getType === "SAME") {
    pool = buyLines;
    free = Math.floor(units(buyLines) / (rule.buyQty + rule.getQty)) * rule.getQty;
  } else {
    const buyIds = new Set(buyLines.map((l) => l.id));
    // a line that is both a buy and a get line only counts as a buy line
    pool = usable.filter((l) => !buyIds.has(l.id) && matches(rule.getType as TargetType, rule.getIds, l));
    free = Math.min(Math.floor(units(buyLines) / rule.buyQty) * rule.getQty, units(pool));
  }
  if (free <= 0) return none;

  const order = pool
    .map((l, i) => ({ l, i }))
    .sort((a, b) => a.l.unitPriceMinor - b.l.unitPriceMinor || a.i - b.i);
  const freeUnits: Record<string, number> = {};
  const lineDiscounts = [];
  let totalMinor = 0;
  for (const { l } of order) {
    if (free <= 0) break;
    const n = Math.min(free, l.quantity);
    free -= n;
    const amountMinor = percentOf(n * l.unitPriceMinor, rule.percentOff);
    if (amountMinor <= 0) continue;
    freeUnits[l.id] = n;
    lineDiscounts.push({ lineId: l.id, amountMinor });
    totalMinor += amountMinor;
  }
  return { totalMinor, lineDiscounts, freeUnits };
}
