import { describe, expect, it } from "vitest";
import { productPreviewUrl, themeLinks } from "../app/lib/theme-links";

const KEY = "4f9f6772986151b160e59ae5d34ba8dd";

describe("theme editor deep links", () => {
  const l = themeLinks("dev.myshopify.com", KEY);
  it("activates the cart embed by api key and the block's file name", () => {
    expect(l.embed).toBe(
      `https://dev.myshopify.com/admin/themes/current/editor?context=apps&template=product&activateAppId=${KEY}/app-embed`,
    );
  });
  it("adds the bundle and volume blocks to a new Apps section on the product template", () => {
    expect(l.bundleBlock).toBe(
      `https://dev.myshopify.com/admin/themes/current/editor?template=product&addAppBlockId=${KEY}/bundle&target=newAppsSection`,
    );
    expect(l.volumeBlock).toContain(`addAppBlockId=${KEY}/volume`);
    expect(l.volumeBlock).toContain("target=newAppsSection");
  });
  it("can point at a specific theme id (a draft) instead of the live theme", () => {
    expect(themeLinks("dev.myshopify.com", KEY, "191630344503").productPage).toBe(
      "https://dev.myshopify.com/admin/themes/191630344503/editor?template=product",
    );
  });
  it("block handles equal the real file names in the theme extension", async () => {
    const { readdirSync } = await import("node:fs");
    const files = readdirSync(new URL("../extensions/bundlekit-theme/blocks", import.meta.url)).map((f) =>
      f.replace(/\.liquid$/, ""),
    );
    for (const handle of ["bundle", "bundle-builder", "volume", "app-embed"]) expect(files).toContain(handle);
  });
  it("builds product preview links only from safe handles", () => {
    expect(productPreviewUrl("dev.myshopify.com", "blue-mug")).toBe(
      "https://dev.myshopify.com/products/blue-mug",
    );
    expect(productPreviewUrl("dev.myshopify.com", "../admin")).toBeNull();
    expect(productPreviewUrl("dev.myshopify.com", undefined)).toBeNull();
  });
});
