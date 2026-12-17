// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { initBundleBlock, parseTiers } from "../../packages/storefront/src/bundle-block";

/** Markup mirrors snippets/bundle-builder.liquid. Prices are minor units (INR paise). */
interface Opts {
  type?: "ANY_ITEM" | "MIX_MATCH";
  tiers?: { quantity: number; discountType: string; discountValue: string | number }[];
  need?: number;
  discountType?: string;
  discountValue?: number;
}
const PRODUCTS = [
  ["Blue mug", 40000],
  ["Red plate", 40000],
  ["Green bowl", 40000],
  ["Tall vase", 40000],
] as const;

function html(o: Opts = {}) {
  const tiers = o.tiers ? ` data-tiers='${JSON.stringify(o.tiers)}'` : "";
  const rows = (o.tiers ?? [])
    .map((t) => `<li class="bk-trow" data-bk-tier-row data-qty="${t.quantity}">${t.quantity} items</li>`)
    .join("");
  const cards = PRODUCTS.map(
    ([title, price], i) => `
    <li class="bk-pcard" data-bk-pick data-product-id="gid://shopify/Product/${i + 1}" data-title="${title.toLowerCase()}">
      <span class="bk-ptitle">${title}</span>
      <input type="hidden" data-bk-variant value="${100 + i}" data-price="${price}" data-available="true">
      <div class="bk-stepper"><button type="button" data-bk-step="-1" disabled>-</button><input type="number" min="0" value="0" data-bk-qty><button type="button" data-bk-step="1">+</button></div>
    </li>`,
  ).join("");
  return `
  <div data-bk-bundle data-bundle-id="b1" data-type="${o.type ?? "ANY_ITEM"}" data-discount-type="${o.discountType ?? "FIXED_PRICE"}" data-discount-value="${o.discountValue ?? 99900}" data-currency="INR" data-locale="en-IN" data-need="${o.need ?? 3}"${tiers}${o.type === "MIX_MATCH" ? ' data-collection-id="gid://shopify/Collection/9"' : ""}>
    <ul>${rows}</ul>
    <input type="search" data-bk-search>
    <ul>${cards}</ul>
    <p data-bk-noresults hidden>none</p>
    <p data-bk-progress></p><span data-bk-count></span>
    <s data-bk-original></s><strong data-bk-now></strong><span data-bk-save></span><p data-bk-note></p>
    <button data-bk-add disabled>Add</button>
  </div>`;
}
const tiers3 = [
  { quantity: 3, discountType: "FIXED_PRICE", discountValue: "99900" },
  { quantity: 5, discountType: "FIXED_PRICE", discountValue: "149900" },
];

const mount = (o?: Opts, deps = {}) => {
  document.body.innerHTML = html(o);
  const root = document.querySelector<HTMLElement>("[data-bk-bundle]")!;
  initBundleBlock(root, deps);
  const plus = (n: number) => root.querySelectorAll<HTMLButtonElement>("[data-bk-step='1']")[n];
  const minus = (n: number) => root.querySelectorAll<HTMLButtonElement>("[data-bk-step='-1']")[n];
  const q = (sel: string) => root.querySelector<HTMLElement>(sel)!;
  return { root, plus, minus, q, add: q("[data-bk-add]") as HTMLButtonElement };
};
const tick = () => new Promise((r) => setTimeout(r, 40));
beforeEach(() => (document.body.innerHTML = ""));

describe("any-item bundle with tiers (3 for 999, 5 for 1499)", () => {
  it("guides the shopper: pick more, exact sizes only, tier highlight, live price", () => {
    const b = mount({ tiers: tiers3 });
    expect(b.add.disabled).toBe(true);
    expect(b.q("[data-bk-progress]").textContent).toBe("");

    b.plus(0).click(); // 1 item
    expect(b.q("[data-bk-progress]").textContent).toBe("Pick 2 more to reach 3 items");
    expect(b.add.disabled).toBe(true);

    b.plus(1).click();
    b.plus(2).click(); // 3 items = tier 1
    expect(b.add.disabled).toBe(false);
    expect(b.q("[data-bk-original]").textContent).toMatch(/1,200/);
    expect(b.q("[data-bk-now]").textContent).toMatch(/999/);
    expect(b.q("[data-bk-tier-row][data-qty='3']").classList.contains("bk-active")).toBe(true);
    expect(b.q("[data-bk-tier-row][data-qty='3']").getAttribute("aria-current")).toBe("true");
    expect(b.q("[data-bk-progress]").textContent).toBe("3 picked");

    b.plus(3).click(); // 4 items: between tiers, not a valid size
    expect(b.add.disabled).toBe(true);
    expect(b.q("[data-bk-progress]").textContent).toBe("Pick 1 more to reach 5 items");

    b.plus(0).click(); // 5 items = tier 2
    expect(b.add.disabled).toBe(false);
    expect(b.q("[data-bk-now]").textContent).toMatch(/1,499/);
    expect(b.q("[data-bk-tier-row][data-qty='5']").classList.contains("bk-active")).toBe(true);
    expect(b.q("[data-bk-tier-row][data-qty='3']").classList.contains("bk-active")).toBe(false);
    expect(b.q("[data-bk-count]").textContent).toBe("5/5");
  });
  it("never lets the shopper pick more than the largest tier", () => {
    const b = mount({ tiers: tiers3 });
    for (let i = 0; i < 6; i++) b.plus(i % 4).click();
    expect(b.q("[data-bk-count]").textContent).toBe("5/5");
    expect([0, 1, 2, 3].every((n) => b.plus(n).disabled)).toBe(true);
    expect(b.minus(0).disabled).toBe(false);
    b.minus(0).click();
    expect(b.plus(1).disabled).toBe(false);
  });
  it("minus is disabled at zero", () => {
    const b = mount({ tiers: tiers3 });
    expect(b.minus(2).disabled).toBe(true);
    b.plus(2).click();
    expect(b.minus(2).disabled).toBe(false);
  });
  it("adds every picked line with the shared _bundle_id, announces, and tracks", async () => {
    const add = vi.fn().mockResolvedValue(true);
    const beacon = { track: vi.fn(), once: vi.fn(), flush: vi.fn() };
    const b = mount({ tiers: tiers3 }, { add, beacon, notify: vi.fn() });
    b.plus(0).click();
    b.plus(0).click();
    b.plus(2).click();
    b.add.click();
    await tick();
    expect(add).toHaveBeenCalledWith([
      { id: "100", quantity: 2, properties: { _bundle_id: "b1" } },
      { id: "102", quantity: 1, properties: { _bundle_id: "b1" } },
    ]);
    expect(b.q("[data-bk-status]").textContent).toBe("Bundle added to cart");
    expect(beacon.track).toHaveBeenCalledWith("bundle_added", "b1");
  });
  it("percent and amount-off tiers show the right price", () => {
    const pct = mount({
      discountType: "PERCENT",
      discountValue: 10,
      tiers: [
        { quantity: 2, discountType: "PERCENT", discountValue: 10 },
        { quantity: 3, discountType: "PERCENT", discountValue: 20 },
      ],
    });
    pct.plus(0).click();
    pct.plus(1).click();
    expect(pct.q("[data-bk-now]").textContent).toMatch(/720/); // 800 - 10%
    pct.plus(2).click();
    expect(pct.q("[data-bk-now]").textContent).toMatch(/960/); // 1200 - 20%
    expect(pct.q("[data-bk-save]").textContent).toBe("Save 20%");
  });
});

describe("builder without tiers, and mix-and-match", () => {
  it("any-item with N = 3: exactly 3 enables Add, and the shopper cannot pick a 4th", () => {
    const b = mount({ need: 3, discountType: "PERCENT", discountValue: 15 });
    b.plus(0).click();
    b.plus(1).click();
    expect(b.add.disabled).toBe(true);
    expect(b.q("[data-bk-progress]").textContent).toBe("Pick 1 more to reach 3 items");
    b.plus(2).click();
    expect(b.add.disabled).toBe(false);
    expect(b.q("[data-bk-save]").textContent).toBe("Save 15%");
    // at N the "+" buttons are disabled, so the shopper cannot overshoot; removing one makes it incomplete again
    expect([0, 1, 2, 3].every((n) => b.plus(n).disabled)).toBe(true);
    b.plus(3).click();
    expect(b.q("[data-bk-count]").textContent).toBe("3/3");
    b.minus(2).click();
    expect(b.add.disabled).toBe(true);
  });
  it("mix-and-match with tiers works over its collection", () => {
    const b = mount({ type: "MIX_MATCH", tiers: tiers3 });
    for (const n of [0, 1, 2]) b.plus(n).click();
    expect(b.add.disabled).toBe(false);
    expect(b.q("[data-bk-now]").textContent).toMatch(/999/);
  });
});

describe("search and robustness", () => {
  it("filters product cards by name and shows a message when nothing matches", () => {
    const b = mount({ tiers: tiers3 });
    const search = b.root.querySelector<HTMLInputElement>("[data-bk-search]")!;
    const cards = [...b.root.querySelectorAll<HTMLElement>("[data-bk-pick]")];
    search.value = "BOWL";
    search.dispatchEvent(new Event("input", { bubbles: true }));
    expect(cards.map((c) => c.hidden)).toEqual([true, true, false, true]);
    expect(b.q("[data-bk-noresults]").hidden).toBe(true);
    search.value = "zzz";
    search.dispatchEvent(new Event("input", { bubbles: true }));
    expect(b.q("[data-bk-noresults]").hidden).toBe(false);
    search.value = "";
    search.dispatchEvent(new Event("input", { bubbles: true }));
    expect(cards.every((c) => !c.hidden)).toBe(true);
  });
  it("search does not lose picked quantities in hidden cards", () => {
    const b = mount({ tiers: tiers3 });
    b.plus(0).click();
    const search = b.root.querySelector<HTMLInputElement>("[data-bk-search]")!;
    search.value = "plate";
    search.dispatchEvent(new Event("input", { bubbles: true }));
    expect(b.q("[data-bk-count]").textContent).toBe("1/5");
  });
  it("parseTiers rejects malformed data, so the widget falls back to a single size", () => {
    expect(parseTiers(undefined)).toBeUndefined();
    expect(parseTiers("{oops")).toBeUndefined();
    expect(
      parseTiers(JSON.stringify([{ quantity: 3, discountType: "FIXED_PRICE", discountValue: "1" }])),
    ).toBeUndefined();
    expect(
      parseTiers(
        JSON.stringify([
          { quantity: 5, discountType: "PERCENT", discountValue: 1 },
          { quantity: 3, discountType: "PERCENT", discountValue: 2 },
        ]),
      ),
    ).toBeUndefined();
    expect(parseTiers(JSON.stringify(tiers3))).toEqual([
      { quantity: 3, discountType: "FIXED_PRICE", discountValue: 99900 },
      { quantity: 5, discountType: "FIXED_PRICE", discountValue: 149900 },
    ]);
  });
  it("shows the server's message when the cart rejects the add, and keeps the picks", async () => {
    const { CartError } = await import("../../packages/storefront/src/cart-api");
    const b = mount(
      { tiers: tiers3 },
      { add: vi.fn().mockRejectedValue(new CartError("Only 1 Blue mug left", 422)) },
    );
    for (const n of [0, 1, 2]) b.plus(n).click();
    b.add.click();
    await tick();
    expect(b.q("[data-bk-status]").textContent).toBe("Only 1 Blue mug left");
    expect(b.q("[data-bk-count]").textContent).toBe("3/5");
    expect(b.add.disabled).toBe(false);
  });
});
