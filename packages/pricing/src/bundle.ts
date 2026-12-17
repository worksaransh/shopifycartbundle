import { allocate } from "./allocate";
import { isPriceable } from "./lines";
import { percentOf } from "./money";
import {
  EMPTY_RESULT,
  type BundleComponent,
  type BundleRule,
  type DiscountResult,
  type PricingLine,
} from "./types";

export interface BundleResult extends DiscountResult {
  /** Tiered bundles: the tier that applied (its quantity), if any. */
  tierQuantity?: number;
  /** How many full bundle instances the cart contains (0 = incomplete, no discount). */
  instances: number;
  /** Units of each line that belong to a bundle instance (units beyond are not discounted). */
  coveredUnits: Record<string, number>;
}

const NONE: BundleResult = { ...EMPTY_RESULT, instances: 0, coveredUnits: {} };

function matches(c: BundleComponent, l: PricingLine): boolean {
  if (c.any) return true;
  if (c.productId) return l.productId === c.productId;
  if (c.collectionId) return !!l.collectionIds?.includes(c.collectionId);
  return false;
}

function validDiscount(type: BundleRule["discountType"], value: number): boolean {
  if (!Number.isSafeInteger(value) || value < 0) return false;
  return type === "PERCENT" ? value >= 1 && value <= 90 : true;
}

function validRule(rule: BundleRule): boolean {
  if (rule.components.length === 0) return false;
  if (
    !rule.components.every(
      (c) => Number.isInteger(c.quantity) && c.quantity > 0 && !!(c.productId || c.collectionId || c.any),
    )
  )
    return false;
  if (rule.tiers) {
    if (rule.components.length !== 1 || !(rule.components[0].collectionId || rule.components[0].any))
      return false;
    const t = rule.tiers;
    if (t.length < 2 || t.length > 5) return false;
    return t.every(
      (x, i) =>
        Number.isInteger(x.quantity) &&
        x.quantity >= 2 &&
        (i === 0 || x.quantity > t[i - 1].quantity) &&
        validDiscount(x.discountType, x.discountValue),
    );
  }
  return validDiscount(rule.discountType, rule.discountValue);
}

/**
 * Tiered bundle: units of the pool are counted together, the highest tier whose quantity is at most the total applies,
 * and that tier covers its `quantity` units (first units in cart order); any extra units stay full price.
 */
function computeTiered(rule: BundleRule, mine: readonly PricingLine[]): BundleResult {
  const pool = rule.components[0];
  const matched = mine.filter((l) => matches(pool, l));
  const total = matched.reduce((n, l) => n + l.quantity, 0);
  const tier = [...(rule.tiers ?? [])].reverse().find((t) => t.quantity <= total);
  if (!tier) return NONE;

  const covered: { line: PricingLine; units: number }[] = [];
  let need = tier.quantity;
  for (const line of matched) {
    if (need === 0) break;
    const units = Math.min(line.quantity, need);
    covered.push({ line, units });
    need -= units;
  }
  const caps = covered.map(({ line, units }) => line.unitPriceMinor * units);
  const subtotal = caps.reduce((a, b) => a + b, 0);
  const amount =
    tier.discountType === "PERCENT"
      ? percentOf(subtotal, tier.discountValue)
      : tier.discountType === "AMOUNT"
        ? Math.min(tier.discountValue, subtotal)
        : Math.max(0, subtotal - tier.discountValue);
  const coveredUnits = unitsMap(covered);
  if (!Number.isSafeInteger(amount) || amount <= 0)
    return { ...NONE, instances: 1, tierQuantity: tier.quantity, coveredUnits };
  const shares = allocate(amount, caps);
  const byLine = new Map<string, number>();
  covered.forEach(({ line }, i) => byLine.set(line.id, (byLine.get(line.id) ?? 0) + shares[i]));
  return {
    totalMinor: amount,
    lineDiscounts: [...byLine]
      .filter(([, a]) => a > 0)
      .map(([lineId, amountMinor]) => ({ lineId, amountMinor })),
    instances: 1,
    tierQuantity: tier.quantity,
    coveredUnits,
  };
}

/**
 * Bundle discount for ONE bundle rule over the cart lines carrying its `_bundle_id`.
 *
 * - A bundle is complete only if every component is present at its required quantity. Otherwise: no discount.
 * - Each line is assigned to the FIRST component it matches. instances = min over components of floor(units / required).
 * - Only instances * required units per component are discounted; extra units stay full price.
 * - PERCENT: percent of the covered subtotal. AMOUNT: amount per instance, capped at covered subtotal.
 *   FIXED_PRICE: covered subtotal minus (price * instances), never below 0, so the price never goes UP.
 * - The total is allocated across covered lines with allocate(): line discounts sum to the total exactly.
 */
export function computeBundleDiscount(rule: BundleRule, lines: readonly PricingLine[]): BundleResult {
  if (!validRule(rule)) return NONE;
  const mine = lines.filter((l) => l.bundleId === rule.id && isPriceable(l));
  if (mine.length === 0) return NONE;
  if (rule.tiers) return computeTiered(rule, mine);

  const assigned: PricingLine[][] = rule.components.map(() => []);
  for (const line of mine) {
    const idx = rule.components.findIndex((c) => matches(c, line));
    if (idx >= 0) assigned[idx].push(line);
  }

  const instances = Math.min(
    ...rule.components.map((c, i) =>
      Math.floor(assigned[i].reduce((n, l) => n + l.quantity, 0) / c.quantity),
    ),
  );
  if (!Number.isFinite(instances) || instances < 1) return NONE;

  const covered: { line: PricingLine; units: number }[] = [];
  rule.components.forEach((c, i) => {
    let need = c.quantity * instances;
    for (const line of assigned[i]) {
      if (need === 0) break;
      const units = Math.min(line.quantity, need);
      covered.push({ line, units });
      need -= units;
    }
  });

  const caps = covered.map(({ line, units }) => line.unitPriceMinor * units);
  const coveredSubtotal = caps.reduce((a, b) => a + b, 0);
  let total: number;
  switch (rule.discountType) {
    case "PERCENT":
      total = percentOf(coveredSubtotal, rule.discountValue);
      break;
    case "AMOUNT":
      total = Math.min(rule.discountValue * instances, coveredSubtotal);
      break;
    case "FIXED_PRICE":
      total = Math.max(0, coveredSubtotal - rule.discountValue * instances);
      break;
  }
  if (!Number.isSafeInteger(total) || total <= 0)
    return { ...NONE, instances, coveredUnits: unitsMap(covered) };

  const shares = allocate(total, caps);
  const byLine = new Map<string, number>();
  covered.forEach(({ line }, i) => byLine.set(line.id, (byLine.get(line.id) ?? 0) + shares[i]));
  return {
    totalMinor: total,
    lineDiscounts: [...byLine]
      .filter(([, a]) => a > 0)
      .map(([lineId, amountMinor]) => ({ lineId, amountMinor })),
    instances,
    coveredUnits: unitsMap(covered),
  };
}

function unitsMap(covered: { line: PricingLine; units: number }[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const { line, units } of covered) out[line.id] = (out[line.id] ?? 0) + units;
  return out;
}
