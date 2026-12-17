import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (rel: string) => readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");
const toml = read("shopify.app.toml");

describe("shopify.app.toml", () => {
  it("declares network_access.allowed_sources (required from 8 Dec 2026), as an empty list because the storefront code calls no external server", () => {
    expect(toml).toMatch(/^\[network_access\]\s*$/m);
    expect(toml).toMatch(/^allowed_sources\s*=\s*\[\s*\]\s*$/m);
  });
  it("storefront bundles contain no external origins, so an empty allowed_sources stays true", () => {
    const dir = new URL("../extensions/bundlekit-theme/assets/", import.meta.url);
    for (const f of readdirSync(dir).filter((n) => n.endsWith(".js"))) {
      const code = readFileSync(new URL(f, dir), "utf8");
      const origins = [...code.matchAll(/https?:\/\/[a-z0-9.-]+/gi)].map((m) => m[0]);
      expect(origins, f).toEqual([]);
    }
  });
  it("the only network paths the storefront uses are same-origin", () => {
    const code =
      read("extensions/bundlekit-theme/assets/bundlekit-cart.js") +
      read("extensions/bundlekit-theme/assets/bundlekit-bundle.js");
    expect(code).toContain("/cart/add.js");
    expect(code).toContain("/cart.js");
    expect(read("extensions/bundlekit-theme/blocks/app-embed.liquid")).toContain('"/apps/bundlekit/event"');
  });
  it("keeps expiring offline tokens on (required for custom apps created on or after 1 Dec 2026)", () => {
    expect(read("app/shopify.server.ts")).toMatch(/expiringOfflineAccessTokens:\s*true/);
  });
  it("app proxy and scopes match what the code uses", () => {
    expect(toml).toMatch(/subpath = "bundlekit"/);
    expect(toml).toMatch(/prefix = "apps"/);
    expect(toml).toMatch(
      /scopes = "read_products,write_products,read_orders,write_discounts,write_online_store_pages"/,
    );
  });
});
