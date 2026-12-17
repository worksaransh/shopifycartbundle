/**
 * Theme-editor deep links so a merchant adds a block or turns on the embed in one click.
 * Ref: https://shopify.dev/docs/apps/build/online-store/theme-app-extensions/configuration (Deep linking):
 *   embed: ?context=apps&template={template}&activateAppId={api_key}/{handle}
 *   block: ?template={template}&addAppBlockId={api_key}/{handle}&target={mainSection|newAppsSection|sectionId:...}
 * `api_key` is the app's client id (public). `handle` is the block's Liquid file name in extensions/bundlekit-theme/blocks.
 */
export const BLOCK_HANDLES = {
  bundle: "bundle",
  builder: "bundle-builder",
  volume: "volume",
  embed: "app-embed",
} as const;

const base = (shopDomain: string, themeId: string) => `https://${shopDomain}/admin/themes/${themeId}/editor`;

export interface ThemeLinks {
  /** Turn on the cart embed (shipping bar and upsells). */
  embed: string;
  /** Add the Bundle block to the product page, in a new "Apps" section (works on any Online Store 2.0 theme). */
  bundleBlock: string;
  /** Add the Bundle builder block to a page (the "Build your own bundle" page), in a new Apps section. */
  builderBlock: string;
  /** Add the Volume tiers block to the product page. */
  volumeBlock: string;
  /** Just open the theme editor on the product page. */
  productPage: string;
}

export function themeLinks(shopDomain: string, apiKey: string, themeId = "current"): ThemeLinks {
  const b = base(shopDomain, themeId);
  const block = (handle: string) =>
    `${b}?template=product&addAppBlockId=${apiKey}/${handle}&target=newAppsSection`;
  return {
    embed: `${b}?context=apps&template=product&activateAppId=${apiKey}/${BLOCK_HANDLES.embed}`,
    bundleBlock: block(BLOCK_HANDLES.bundle),
    volumeBlock: block(BLOCK_HANDLES.volume),
    builderBlock: `${b}?template=page&addAppBlockId=${apiKey}/${BLOCK_HANDLES.builder}&target=newAppsSection`,
    productPage: `${b}?template=product`,
  };
}

/** Storefront URL of a product by handle, to preview a bundle or volume table. Never throws. */
export function productPreviewUrl(shopDomain: string, handle: string | undefined | null): string | null {
  return handle && /^[a-z0-9][a-z0-9-]*$/.test(handle) ? `https://${shopDomain}/products/${handle}` : null;
}
