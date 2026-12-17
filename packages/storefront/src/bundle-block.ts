import {
  computeBundleDiscount,
  type BundleRule,
  type BundleTier,
  type PricingLine,
} from "@bundlekit/pricing";
import { formatMoney, resolveStrings, t, type Strings } from "@bundlekit/widgets";
import { addItems, announceCartChange, CartError } from "./cart-api";
import type { Beacon } from "./beacon";
import { liveRegion, parseJson, safely } from "./util";

/**
 * Bundle block behaviour. The HTML is server-rendered by Liquid (no JS needed for first paint); this adds:
 * variant selection, live price display, mix-and-match counting, add-to-cart and accessible status messages.
 *
 * Data contract (set by blocks/bundle.liquid):
 *   root[data-bk-bundle]  data-bundle-id data-type=FIXED|MIX_MATCH data-discount-type data-discount-value
 *                         data-currency data-locale data-need data-collection-id
 *   [data-bk-item]        data-product-id data-quantity      (FIXED)   contains [data-bk-variant]
 *   [data-bk-pick]        data-product-id                    (MIX)     contains input[data-bk-qty]
 *   [data-bk-variant]     <select> of <option value=variantId data-price=minor data-available=true|false>
 *                         or <input type=hidden value=variantId data-price data-available>
 *   [data-bk-original] [data-bk-now] [data-bk-save] [data-bk-note] [data-bk-add] [data-bk-count]
 *   script[data-bk-strings]  JSON overrides of storefront strings
 * Prices shown here are DISPLAY ONLY. The Function decides the real discount at checkout.
 */

interface Row {
  productId: string;
  variantId: string;
  quantity: number;
  unitPriceMinor: number;
  available: boolean;
}

/** After a successful add: tell the theme the cart changed, and ask it to open its drawer (themes that have none ignore it). */
function defaultNotify() {
  announceCartChange();
  document.dispatchEvent(new CustomEvent("cart:open"));
}

export interface BlockDeps {
  add?: typeof addItems;
  beacon?: Beacon;
  notify?: () => void;
}

function readVariant(host: Element): { variantId: string; price: number; available: boolean } | null {
  const v = host.querySelector<HTMLSelectElement | HTMLInputElement>("[data-bk-variant]");
  if (!v) return null;
  const opt = v instanceof HTMLSelectElement ? v.selectedOptions[0] : v;
  if (!opt) return null;
  const value = v.value;
  const price = Number((opt as HTMLElement).dataset.price);
  if (!value || !Number.isFinite(price)) return null;
  return { variantId: value, price, available: (opt as HTMLElement).dataset.available !== "false" };
}

/** Bundles where the shopper picks items from a pool: a collection (MIX_MATCH) or the whole store (ANY_ITEM). */
const isPool = (root: HTMLElement) => root.dataset.type === "MIX_MATCH" || root.dataset.type === "ANY_ITEM";

function readRows(root: HTMLElement): Row[] {
  const rows: Row[] = [];
  if (isPool(root)) {
    root.querySelectorAll<HTMLElement>("[data-bk-pick]").forEach((pick) => {
      const qty = Number(pick.querySelector<HTMLInputElement>("[data-bk-qty]")?.value) || 0;
      const v = readVariant(pick);
      if (qty > 0 && v)
        rows.push({
          productId: pick.dataset.productId ?? "",
          variantId: v.variantId,
          quantity: qty,
          unitPriceMinor: v.price,
          available: v.available,
        });
    });
  } else {
    root.querySelectorAll<HTMLElement>("[data-bk-item]").forEach((item) => {
      const v = readVariant(item);
      if (v)
        rows.push({
          productId: item.dataset.productId ?? "",
          variantId: v.variantId,
          quantity: Number(item.dataset.quantity) || 1,
          unitPriceMinor: v.price,
          available: v.available,
        });
    });
  }
  return rows;
}

/** data-tiers: [{quantity, discountType, discountValue}] (values may be strings in the metafield). Invalid input means "no tiers". */
export function parseTiers(raw: string | undefined): BundleTier[] | undefined {
  if (!raw) return undefined;
  try {
    const list = JSON.parse(raw) as { quantity: unknown; discountType: unknown; discountValue: unknown }[];
    const tiers = list.map((t) => ({
      quantity: Number(t.quantity),
      discountType: t.discountType as BundleTier["discountType"],
      discountValue: Number(t.discountValue),
    }));
    const ok =
      tiers.length >= 2 &&
      tiers.every(
        (t, i) =>
          Number.isInteger(t.quantity) &&
          Number.isFinite(t.discountValue) &&
          (i === 0 || t.quantity > tiers[i - 1].quantity),
      );
    return ok ? tiers : undefined;
  } catch {
    return undefined;
  }
}

export function initBundleBlock(root: HTMLElement, deps: BlockDeps = {}): void {
  safely(() => {
    const id = root.dataset.bundleId;
    const pool = isPool(root);
    const anyItem = root.dataset.type === "ANY_ITEM";
    const tiers = pool ? parseTiers(root.dataset.tiers) : undefined;
    const need = Number(root.dataset.need) || tiers?.[0].quantity || 0;
    const maxQty = tiers ? tiers[tiers.length - 1].quantity : need;
    const discountType = root.dataset.discountType as BundleRule["discountType"];
    const discountValue = Number(root.dataset.discountValue);
    const currency = root.dataset.currency ?? "USD";
    const locale = root.dataset.locale ?? "en";
    if (!id || !discountType || !Number.isFinite(discountValue)) return;

    const strings: Strings = resolveStrings(
      parseJson<Record<string, string>>(root.querySelector("script[data-bk-strings]")),
    );
    const say = liveRegion(root);
    const q = <T extends Element>(sel: string) => root.querySelector<T>(sel);
    const add = deps.add ?? addItems;
    const button = q<HTMLButtonElement>("[data-bk-add]");
    const note = q<HTMLElement>("[data-bk-note]");
    if (!button) return;

    const expectedFixed = root.querySelectorAll("[data-bk-item]").length;
    const set = (sel: string, text: string) => {
      const e = q<HTMLElement>(sel);
      if (e) e.textContent = text;
    };

    function recompute() {
      const rows = readRows(root);
      const soldOut = rows.some((r) => !r.available) || (!pool && rows.length < expectedFixed);
      const count = rows.reduce((n, r) => n + r.quantity, 0);

      const poolComponent: BundleRule["components"][number] = anyItem
        ? { any: true, quantity: need }
        : { collectionId: root.dataset.collectionId ?? "c", quantity: need };
      const components: BundleRule["components"] = pool
        ? [poolComponent]
        : rows.map((r) => ({ productId: r.productId, quantity: r.quantity }));
      const lines: PricingLine[] = rows.map((r, i) => ({
        id: String(i),
        productId: r.productId,
        variantId: r.variantId,
        quantity: r.quantity,
        unitPriceMinor: r.unitPriceMinor,
        bundleId: id,
        collectionIds: pool && !anyItem ? [root.dataset.collectionId ?? "c"] : undefined,
      }));
      const original = lines.reduce((n, l) => n + l.quantity * l.unitPriceMinor, 0);
      const result = computeBundleDiscount(
        { id: id as string, discountType, discountValue, components, ...(tiers ? { tiers } : {}) },
        lines,
      );
      const saved = result.totalMinor;

      if (rows.length > 0) {
        set("[data-bk-original]", formatMoney(original, currency, locale));
        set("[data-bk-now]", formatMoney(original - saved, currency, locale));
        set(
          "[data-bk-save]",
          saved > 0 ? t(strings["bundle.save"], { percent: Math.round((saved * 100) / original) }) : "",
        );
      } else {
        set("[data-bk-original]", "");
        set("[data-bk-now]", "");
        set("[data-bk-save]", "");
      }

      // A pool bundle is complete at exactly one tier size (no leftover items), or exactly N when it has no tiers.
      const complete = pool ? (tiers ? tiers.some((x) => x.quantity === count) : count === need) : !soldOut;
      button!.disabled = soldOut || !complete || saved <= 0;
      if (note) note.textContent = soldOut ? strings["bundle.soldOut"] : "";

      if (pool) {
        set("[data-bk-count]", `${count}/${tiers ? maxQty : need}`);
        // progress sentence under the grid
        let progress = "";
        if (count === 0) progress = "";
        else if (tiers && count < tiers[0].quantity)
          progress = t(strings["builder.pickMore"], {
            count: tiers[0].quantity - count,
            qty: tiers[0].quantity,
          });
        else if (!complete && tiers) {
          const next = tiers.find((x) => x.quantity > count);
          progress = next
            ? t(strings["builder.pickMore"], { count: next.quantity - count, qty: next.quantity })
            : t(strings["builder.pickExact"], { options: tiers.map((x) => x.quantity).join(" / ") });
        } else if (!complete)
          progress = t(strings["builder.pickMore"], { count: Math.max(0, need - count), qty: need });
        else progress = t(strings["builder.picked"], { count });
        set("[data-bk-progress]", progress);

        // highlight the tier the shopper has reached
        const reached = tiers ? [...tiers].reverse().find((x) => x.quantity <= count)?.quantity : undefined;
        root.querySelectorAll<HTMLElement>("[data-bk-tier-row]").forEach((row) => {
          const on = reached !== undefined && Number(row.dataset.qty) === reached;
          row.classList.toggle("bk-active", on);
          if (on) row.setAttribute("aria-current", "true");
          else row.removeAttribute("aria-current");
        });

        // stepper limits: never allow more items than the largest tier
        root.querySelectorAll<HTMLElement>("[data-bk-pick]").forEach((pick) => {
          const input = pick.querySelector<HTMLInputElement>("[data-bk-qty]");
          const plus = pick.querySelector<HTMLButtonElement>("[data-bk-step='1']");
          const minus = pick.querySelector<HTMLButtonElement>("[data-bk-step='-1']");
          const mine = Number(input?.value) || 0;
          if (plus) plus.disabled = count >= maxQty || (input?.disabled ?? false);
          if (minus) minus.disabled = mine <= 0;
        });
      }
      // No real saving means no card: never show a fake deal.
      if (!pool) root.hidden = saved <= 0 && !soldOut;
      return { rows, saved };
    }

    // + / - steppers on the product cards
    root.addEventListener("click", (ev) => {
      const step = (ev.target as Element | null)?.closest?.<HTMLButtonElement>("[data-bk-step]");
      const pick = step?.closest<HTMLElement>("[data-bk-pick]");
      const input = pick?.querySelector<HTMLInputElement>("[data-bk-qty]");
      if (!step || !pick || !input || step.disabled) return;
      const next = Math.max(0, (Number(input.value) || 0) + Number(step.dataset.bkStep));
      input.value = String(next);
      input.dispatchEvent(new Event("input", { bubbles: true }));
      const title = pick.dataset.title ?? "";
      say(`${title}: ${next}`);
    });

    // search filter over the product cards (pools can have up to 50 products)
    const search = q<HTMLInputElement>("[data-bk-search]");
    search?.addEventListener("input", () => {
      const term = search.value.trim().toLowerCase();
      let shown = 0;
      root.querySelectorAll<HTMLElement>("[data-bk-pick]").forEach((pick) => {
        const match = !term || (pick.dataset.title ?? "").includes(term);
        pick.hidden = !match;
        if (match) shown++;
      });
      const none = q<HTMLElement>("[data-bk-noresults]");
      if (none) none.hidden = shown > 0;
    });

    root.addEventListener("change", () => safely(recompute));
    root.addEventListener("input", () => safely(recompute));
    recompute();
    deps.beacon?.once("bundle_viewed", id);

    button.addEventListener("click", async () => {
      const { rows } = recompute();
      if (button.disabled || rows.length === 0) return;
      button.disabled = true;
      button.setAttribute("aria-busy", "true");
      try {
        await add(
          rows.map((r) => ({ id: r.variantId, quantity: r.quantity, properties: { _bundle_id: id } })),
        );
        say(strings["bundle.added"]);
        deps.beacon?.track("bundle_added", id);
        (deps.notify ?? defaultNotify)();
      } catch (e) {
        say(e instanceof CartError && e.message && e.status === 422 ? e.message : strings["bundle.error"], {
          focus: true,
        });
      } finally {
        button.removeAttribute("aria-busy");
        recompute();
      }
    });
  });
}

export function initAllBundleBlocks(doc: Document, deps: BlockDeps = {}): void {
  doc.querySelectorAll<HTMLElement>("[data-bk-bundle]").forEach((el) => initBundleBlock(el, deps));
}
