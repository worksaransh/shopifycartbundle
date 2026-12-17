// Visual + accessibility check of the REAL built storefront widgets (extensions/bundlekit-theme/assets).
// Renders markup that mirrors the Liquid blocks at 320/390/1440 px, LTR and RTL; measures overflow, tap targets, focus ring, contrast.
// Usage: node scripts/visual-check.cjs   (needs Playwright + Chromium installed; not part of CI)
const { chromium } = require("playwright");
const fs = require("fs");
const path = require("path");

const REPO = path.resolve(__dirname, "..");
const OUT = process.env.OUT || path.join(require("os").tmpdir(), "bundlekit-visual");
fs.mkdirSync(OUT, { recursive: true });
const asset = (n) => fs.readFileSync(path.join(REPO, "extensions/bundlekit-theme/assets", n), "utf8");
const css = asset("bundlekit.css");

const P = (n) => `gid://shopify/Product/${n}`;

const bundleHtml = `
<div class="bk-card bk-layout-card" data-bk-bundle data-bundle-id="b1" data-type="FIXED" data-discount-type="PERCENT" data-discount-value="15" data-currency="INR" data-locale="en-IN">
  <h3 class="bk-title">Starter pair</h3><span class="bk-badge">Best value</span>
  <ul class="bk-items">
    <li class="bk-item" data-bk-item data-product-id="${P(1)}" data-quantity="1"><span class="bk-img" aria-hidden="true"></span><span class="bk-name">Ceramic mug with a long product name that must wrap nicely on a phone</span>
      <select class="bk-var" data-bk-variant aria-label="Ceramic mug"><option value="101" data-price="49900" data-available="true" selected>Small / Blue</option><option value="102" data-price="59900" data-available="true">Large / Blue</option></select></li>
    <li class="bk-item" data-bk-item data-product-id="${P(2)}" data-quantity="2"><span class="bk-img" aria-hidden="true"></span><span class="bk-name">2 × Plate</span>
      <input type="hidden" data-bk-variant value="201" data-price="29900" data-available="true"></li>
  </ul>
  <p class="bk-price"><span class="bk-label">Bundle price</span> <s class="bk-was" data-bk-original></s> <strong class="bk-now" data-bk-now></strong> <span class="bk-save" data-bk-save></span></p>
  <p class="bk-note">Price at checkout</p><p class="bk-note" data-bk-note></p>
  <button type="button" class="bk-add" data-bk-add>Add bundle to cart</button>
</div>`;

const volumeHtml = `
<form action="/cart/add"><label>Quantity <input name="quantity" type="number" value="1" min="1"></label></form>
<div class="bk-vol" data-bk-volume>
  <h3 class="bk-vol-h">Buy more, save more</h3>
  <ul class="bk-vol-list">
    ${[
      [2, 10],
      [3, 15],
      [5, 20],
    ]
      .map(
        ([m, p]) =>
          `<li><button type="button" class="bk-tier" data-bk-tier data-min="${m}" data-percent="${p}" aria-pressed="false"><span>Buy ${m}+ and save ${p}%</span><span class="bk-tag" data-bk-selected></span></button></li>`,
      )
      .join("")}
  </ul>
</div>`;

const cartConfig = {
  config: { shippingBar: { enabled: true, thresholdMinor: "100000", currency: "INR" }, locale: "en-IN" },
  locale: "en-IN",
  rules: [
    {
      id: "u1",
      triggerProductIds: [P(1)],
      offerIds: [P(7), P(8)],
      maxOffers: 2,
      hideIfInCart: true,
      discountPercent: 10,
      layout: "STACKED",
    },
  ],
  offers: {
    [P(7)]: {
      id: P(7),
      title: "Cleaning kit for ceramics and glassware",
      variants: [{ id: 701, title: "Default", price: 49900, available: true }],
    },
    [P(8)]: {
      id: P(8),
      title: "Gift wrap",
      variants: [
        { id: 801, title: "Small", price: 9900, available: true },
        { id: 802, title: "Large", price: 14900, available: true },
      ],
    },
  },
};
const cartHtml = `
<fusion-cart-drawer id="CartDrawer" data-cart-drawer style="display:block;max-inline-size:420px;border:1px solid #ccc">
  <div class="drawer__panel"><div class="drawer__header" style="padding:12px;border-bottom:1px solid #ddd">Your cart (1)</div>
  <div class="drawer__body" style="padding:12px"><ul data-cart-items style="list-style:none;margin:0;padding:0"><li style="padding:12px 0">Ceramic mug x1 — ₹499.00</li></ul></div></div>
</fusion-cart-drawer>
<script type="application/json" id="bk-cart-config">${JSON.stringify(cartConfig)}</script>`;

const builderCards = [
  "Blue ceramic mug",
  "Red plate with a very long name that wraps",
  "Green bowl",
  "Tall vase",
  "Linen napkin set",
  "Wooden spoon",
]
  .map(
    (t, i) => `
  <li class="bk-pcard" data-bk-pick data-product-id="${P(i + 1)}" data-title="${t.toLowerCase()}">
    <span class="bk-pimg" aria-hidden="true"></span><span class="bk-ptitle">${t}</span><span class="bk-pprice">₹${(399 + i * 100).toFixed(2)}</span>
    <input type="hidden" data-bk-variant value="${100 + i}" data-price="${39900 + i * 10000}" data-available="true">
    <div class="bk-stepper"><button type="button" class="bk-step" data-bk-step="-1" aria-label="Remove one" disabled>−</button><input class="bk-qtyin" type="number" min="0" max="5" value="0" data-bk-qty aria-label="${t}"><button type="button" class="bk-step" data-bk-step="1" aria-label="Add one">+</button></div>
  </li>`,
  )
  .join("");
const builderTiers = [
  { quantity: 3, discountType: "FIXED_PRICE", discountValue: "99900" },
  { quantity: 5, discountType: "FIXED_PRICE", discountValue: "149900" },
];
const builderHtml = `
<div class="bk-card bk-builder" data-bk-bundle data-bundle-id="b2" data-type="ANY_ITEM" data-discount-type="FIXED_PRICE" data-discount-value="99900" data-currency="INR" data-locale="en-IN" data-need="3" data-tiers='${JSON.stringify(builderTiers)}'>
  <h3 class="bk-title">Build your bundle</h3><span class="bk-badge">Best value</span>
  <ul class="bk-tiers"><li class="bk-trow" data-bk-tier-row data-qty="3"><span>3 items for ₹999.00</span></li><li class="bk-trow" data-bk-tier-row data-qty="5"><span>5 items for ₹1,499.00</span></li></ul>
  <label class="bk-sr" for="s">Search products</label><input id="s" class="bk-search" type="search" data-bk-search placeholder="Search products">
  <ul class="bk-grid">${builderCards}</ul><p class="bk-note" data-bk-noresults hidden>No products match your search</p>
  <p class="bk-progress" data-bk-progress aria-live="polite"></p><p class="bk-count"><span data-bk-count>0/5</span></p>
  <p class="bk-price"><span class="bk-label">Bundle price</span> <s class="bk-was" data-bk-original></s> <strong class="bk-now" data-bk-now></strong> <span class="bk-save" data-bk-save></span></p>
  <p class="bk-note">Price at checkout</p><p class="bk-note" data-bk-note></p>
  <button type="button" class="bk-add" data-bk-add disabled>Add bundle to cart</button>
</div>`;

const page = (dir, body, scripts) =>
  `<!doctype html><html dir="${dir}" lang="${dir === "rtl" ? "ar" : "en"}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{font-family:system-ui,sans-serif;margin:0;padding:16px;color:#202223;background:#fff}${css}</style></head><body>${body}${scripts.map((s) => `<script>${asset(s)}</script>`).join("")}</body></html>`;

const SCENES = {
  bundle: { body: bundleHtml, scripts: ["bundlekit-bundle.js"] },
  volume: { body: volumeHtml, scripts: ["bundlekit-volume.js"] },
  cart: { body: cartHtml, scripts: ["bundlekit-cart.js"] },
  builder: {
    body: builderHtml,
    scripts: ["bundlekit-bundle.js"],
    // pick 3 items so the first tier is reached: shows the highlighted tier, progress text and live price
    act: async (p) => {
      for (const i of [0, 1, 2]) await p.locator("[data-bk-step='1']").nth(i).click();
    },
  },
};

const lum = (r, g, b) =>
  [r, g, b]
    .map((v) => {
      v /= 255;
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    })
    .reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
const ratio = (a, b) => {
  const [h, l] = [lum(...a), lum(...b)].sort((x, y) => y - x);
  return (h + 0.05) / (l + 0.05);
};

(async () => {
  const browser = await chromium.launch();
  const results = [];
  for (const [name, scene] of Object.entries(SCENES)) {
    for (const dir of ["ltr", "rtl"]) {
      for (const width of [320, 390, 1440]) {
        const ctx = await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 1 });
        const p = await ctx.newPage();
        const errors = [];
        p.on("pageerror", (e) => errors.push(String(e)));
        p.on("console", (m) => m.type() === "error" && errors.push(m.text()));
        await p.route("https://preview.test/**", (route) => {
          const u = new URL(route.request().url());
          if (u.pathname === "/cart.js")
            return route.fulfill({
              contentType: "application/json",
              body: JSON.stringify({
                items: [{ id: 10, product_id: 1, quantity: 1 }],
                items_subtotal_price: 66000,
                currency: "INR",
                item_count: 1,
              }),
            });
          return route.fulfill({ contentType: "text/html", body: page(dir, scene.body, scene.scripts) });
        });
        await p.goto("https://preview.test/");
        await p.waitForTimeout(400);
        if (scene.act) await scene.act(p);

        const m = await p.evaluate(() => {
          const out = {
            overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
            small: [],
          };
          document.querySelectorAll("button, select, input:not([type=hidden])").forEach((el) => {
            const r = el.getBoundingClientRect();
            if (r.width && r.height && (r.height < 44 || r.width < 44) && !el.closest("form[action]"))
              out.small.push(
                `${el.tagName.toLowerCase()}${el.className ? "." + el.className : ""} ${Math.round(r.width)}x${Math.round(r.height)}`,
              );
          });
          const btn = document.querySelector(".bk-add, .bk-oadd");
          if (btn) {
            const cs = getComputedStyle(btn);
            out.btn = { color: cs.color, bg: cs.backgroundColor };
          }
          return out;
        });
        // focus ring: tab to the first of our buttons and check an outline is drawn
        await p.keyboard.press("Tab");
        const focus = await p.evaluate(() => {
          const el = document.activeElement;
          if (!el || el === document.body) return null;
          const cs = getComputedStyle(el);
          return { tag: el.tagName, outline: cs.outlineStyle, w: cs.outlineWidth };
        });
        const rgb = (s) => s.match(/\d+/g).slice(0, 3).map(Number);
        const contrast = m.btn ? ratio(rgb(m.btn.color), rgb(m.btn.bg)).toFixed(2) : "n/a";
        results.push({
          scene: name,
          dir,
          width,
          overflow: m.overflow,
          smallTargets: m.small,
          focus: focus && `${focus.tag} ${focus.outline} ${focus.w}`,
          buttonContrast: contrast,
          errors,
        });
        if (
          (width === 320 && dir === "ltr") ||
          (width === 320 && dir === "rtl") ||
          (width === 1440 && dir === "ltr")
        ) {
          await p.screenshot({ path: path.join(OUT, `${name}-${dir}-${width}.png`), fullPage: true });
        }
        await ctx.close();
      }
    }
  }
  await browser.close();
  console.log(JSON.stringify(results, null, 1));
})();
