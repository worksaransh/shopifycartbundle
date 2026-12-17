import { BUNDLE_CARD_CSS } from "./bundle-card";

/**
 * Storefront stylesheet (written to extensions/bundlekit-theme/assets/bundlekit.css by scripts/build-storefront.mjs).
 * Rules: theme variables with safe fallbacks, logical properties only (RTL-safe), 44px targets, visible focus,
 * no animation under prefers-reduced-motion.
 */
export const STOREFRONT_CSS = `${BUNDLE_CARD_CSS}
.bk-sr{position:absolute;inline-size:1px;block-size:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.bk-vol,.bk-cart{--bk-accent:var(--color-button,#1a6b4f);--bk-text:var(--color-foreground,#202223);--bk-bg:var(--color-background,#fff);color:var(--bk-text);font:inherit;box-sizing:border-box}
.bk-vol-h{margin-block:0 8px;font-size:1.1em}
.bk-vol-list{list-style:none;margin:0;padding:0;display:grid;gap:8px}
.bk-tier{display:flex;justify-content:space-between;align-items:center;inline-size:100%;min-block-size:44px;padding-inline:12px;padding-block:8px;border:1px solid color-mix(in srgb,var(--bk-text) 25%,transparent);border-radius:6px;background:var(--bk-bg);color:var(--bk-text);font:inherit;cursor:pointer;text-align:start}
.bk-tier:focus-visible,.bk-oadd:focus-visible,.bk-var:focus-visible{outline:3px solid var(--bk-text);outline-offset:2px}
.bk-tier.bk-active{border-color:var(--bk-accent);box-shadow:inset 0 0 0 2px var(--bk-accent);font-weight:600}
.bk-tag{font-size:.85em}
.bk-ship{padding-block:8px}
.bk-ship-text{margin-block:0 6px;font-size:.95em}
.bk-bar{block-size:8px;border-radius:4px;background:color-mix(in srgb,var(--bk-text) 15%,transparent);overflow:hidden}
.bk-bar>span{display:block;block-size:100%;background:var(--bk-accent)}
.bk-motion .bk-bar>span{transition:inline-size .3s ease}
.bk-done .bk-ship-text{font-weight:600}
.bk-offers{padding-block:8px}
.bk-oh{margin-block:0 8px;font-weight:600}
.bk-olist{list-style:none;margin:0;padding:0;display:grid;gap:8px}
.bk-olist.bk-carousel{grid-auto-flow:column;grid-auto-columns:minmax(240px,80%);overflow-x:auto;scroll-snap-type:x proximity}
.bk-carousel .bk-offer{scroll-snap-align:start}
.bk-offer{display:flex;gap:12px;align-items:center;padding:8px;border:1px solid color-mix(in srgb,var(--bk-text) 20%,transparent);border-radius:6px;background:var(--bk-bg)}
.bk-oimg{inline-size:56px;block-size:56px;object-fit:cover;border-radius:4px;flex:none}
.bk-obody{flex:1;display:grid;gap:2px;min-inline-size:0}
.bk-otitle{font-weight:600;overflow-wrap:anywhere}
.bk-osave{font-size:.85em;white-space:nowrap}
.bk-var{min-block-size:44px;max-inline-size:100%;font:inherit}
.bk-oadd{min-block-size:44px;min-inline-size:44px;padding-inline:16px;border:0;border-radius:6px;background:var(--bk-accent);color:#fff;font:inherit;cursor:pointer}
.bk-oadd[disabled]{opacity:.6;cursor:not-allowed}
.bk-note{margin-block:4px 0}
.bk-builder{display:grid;gap:12px}
.bk-builder p{margin-block:0}
.bk-builder .bk-badge{justify-self:start}
.bk-builder .bk-price{margin-block-start:4px}
.bk-tiers{list-style:none;margin:0;padding:0;display:grid;gap:6px}
.bk-trow{display:flex;justify-content:space-between;align-items:center;gap:12px;padding-inline:12px;padding-block:10px;border:1px solid color-mix(in srgb,var(--bk-text) 25%,transparent);border-radius:6px;min-block-size:44px;box-sizing:border-box}
.bk-trow.bk-active{border-color:var(--bk-accent);box-shadow:inset 0 0 0 2px var(--bk-accent);font-weight:600}
.bk-search{min-block-size:44px;inline-size:100%;box-sizing:border-box;padding-inline:12px;font:inherit;border:1px solid color-mix(in srgb,var(--bk-text) 35%,transparent);border-radius:6px;background:var(--bk-bg);color:var(--bk-text)}
.bk-search:focus-visible,.bk-step:focus-visible,.bk-qtyin:focus-visible{outline:3px solid var(--bk-text);outline-offset:2px}
.bk-grid{list-style:none;margin:0;padding:0;display:grid;gap:8px;grid-template-columns:repeat(auto-fill,minmax(150px,1fr))}
.bk-grid [hidden]{display:none}
.bk-pcard{display:grid;gap:6px;padding:8px;border:1px solid color-mix(in srgb,var(--bk-text) 20%,transparent);border-radius:6px;background:var(--bk-bg);align-content:start}
.bk-pimg{inline-size:100%;aspect-ratio:1;object-fit:cover;border-radius:4px;background:color-mix(in srgb,var(--bk-text) 8%,transparent)}
.bk-ptitle{font-weight:600;overflow-wrap:anywhere;font-size:.95em}
.bk-pprice{font-size:.9em}
.bk-stepper{display:flex;align-items:center;justify-content:space-between;gap:6px}
.bk-step{min-block-size:44px;min-inline-size:44px;border:1px solid color-mix(in srgb,var(--bk-text) 35%,transparent);border-radius:6px;background:var(--bk-bg);color:var(--bk-text);font:inherit;font-size:1.2em;cursor:pointer}
.bk-step[disabled]{opacity:.4;cursor:not-allowed}
.bk-qtyin{min-block-size:44px;inline-size:52px;text-align:center;appearance:textfield;-moz-appearance:textfield;font:inherit;border:1px solid color-mix(in srgb,var(--bk-text) 35%,transparent);border-radius:6px;background:var(--bk-bg);color:var(--bk-text);box-sizing:border-box}
.bk-qtyin::-webkit-outer-spin-button,.bk-qtyin::-webkit-inner-spin-button{-webkit-appearance:none;margin:0}
.bk-progress{margin-block:0;font-weight:600}
@media (min-width:601px){
.bk-tiers{grid-auto-flow:column;grid-auto-columns:max-content;justify-content:start;gap:8px}
}
@media (max-width:600px){
.bk-grid{grid-template-columns:1fr}
.bk-pcard{grid-template-columns:64px minmax(0,1fr);column-gap:12px;row-gap:4px;align-items:start}
.bk-pcard .bk-pimg{grid-row:1/span 3;inline-size:64px;block-size:64px;aspect-ratio:auto}
.bk-pcard .bk-var,.bk-pcard .bk-stepper{grid-column:2}
.bk-pcard .bk-stepper{justify-content:flex-start;gap:8px}
}
.bk-count{font-size:.9em}
.bk-mix{display:grid;gap:8px;margin-block:8px;padding:0;list-style:none}
.bk-mix input[type=number]{min-block-size:44px;inline-size:72px;font:inherit}
`;
