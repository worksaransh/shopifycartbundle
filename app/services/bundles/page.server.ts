import { NAMESPACE, PAGE_BUNDLE_KEY } from "@bundlekit/config-schema";
import db from "../../db.server";
import { GqlClient, ShopifyApiError, type AdminLike } from "../sync/gql";

/**
 * Creates the Shopify page that shows a bundle's builder ("Build your own bundle"). The page is created UNPUBLISHED
 * with a page metafield holding the bundle id; the Bundle builder block only renders on pages that carry that
 * metafield, so it is safe even when added to the shared default page template. Needs the write_online_store_pages scope.
 * Ref: pageCreate (Admin GraphQL): requires write_content or write_online_store_pages.
 */
export const CREATE_PAGE = `#graphql
  mutation CreateBundlePage($page: PageCreateInput!) {
    pageCreate(page: $page) {
      page { id handle }
      userErrors { code field message }
    }
  }`;

export type PageResult =
  { ok: true; gid: string; handle: string; created: boolean } | { ok: false; message: string };

/** a-z, 0-9 and hyphens only; never empty. */
export function slugify(title: string): string {
  const s = title
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 50)
    .replace(/-+$/g, "");
  return `bundle-${s || "builder"}`;
}

const PERMISSION_MESSAGE =
  "BundleKit needs permission to create pages. Open the app again and approve the new permission, then try again.";

export async function createBundlePage(
  domain: string,
  bundleId: string,
  admin: AdminLike,
  gqlOptions: ConstructorParameters<typeof GqlClient>[1] = {},
): Promise<PageResult> {
  const shop = await db.shop.findUnique({ where: { domain }, select: { id: true } });
  if (!shop) return { ok: false, message: "Shop not found. Reopen the app from Shopify admin." };
  const bundle = await db.bundle.findFirst({ where: { shopId: shop.id, id: bundleId } });
  if (!bundle) return { ok: false, message: "This bundle no longer exists. Go back to Bundles." };
  if (bundle.type === "FIXED") {
    return {
      ok: false,
      message:
        "Fixed bundles show on the product page. Only mix-and-match and any-item bundles use a bundle page.",
    };
  }
  if (bundle.pageGid && bundle.pageHandle)
    return { ok: true, gid: bundle.pageGid, handle: bundle.pageHandle, created: false };

  const client = new GqlClient(admin, gqlOptions);
  const base = slugify(bundle.title);
  for (let attempt = 0; attempt < 3; attempt++) {
    const handle = attempt === 0 ? base : `${base}-${Math.random().toString(36).slice(2, 6)}`;
    let res: {
      pageCreate: {
        page: { id: string; handle: string } | null;
        userErrors: { code?: string; message: string }[];
      };
    };
    try {
      res = await client.request(CREATE_PAGE, {
        page: {
          title: bundle.title,
          handle,
          body: "",
          isPublished: false,
          metafields: [
            { namespace: NAMESPACE, key: PAGE_BUNDLE_KEY, type: "single_line_text_field", value: bundle.id },
          ],
        },
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : "";
      if (/access denied|write_online_store_pages|write_content|not approved/i.test(msg))
        return { ok: false, message: PERMISSION_MESSAGE };
      if (e instanceof ShopifyApiError && e.retriable)
        return { ok: false, message: "Shopify was busy. Try again in a minute." };
      return { ok: false, message: `Shopify could not create the page: ${msg.slice(0, 200)}` };
    }
    const { page, userErrors } = res.pageCreate;
    if (page) {
      await db.bundle.updateMany({
        where: { shopId: shop.id, id: bundle.id },
        data: { pageGid: page.id, pageHandle: page.handle },
      });
      return { ok: true, gid: page.id, handle: page.handle, created: true };
    }
    if (userErrors.some((u) => u.code === "TAKEN" || /taken/i.test(u.message))) continue; // try another handle
    return {
      ok: false,
      message: `Shopify could not create the page: ${userErrors
        .map((u) => u.message)
        .join("; ")
        .slice(0, 200)}`,
    };
  }
  return { ok: false, message: "Could not find a free page address. Rename the bundle and try again." };
}

/** Admin link to the page, to publish it (https://{shop}/admin/pages/{id}). */
export function pageAdminUrl(domain: string, gid: string): string {
  return `https://${domain}/admin/pages/${gid.split("/").pop()}`;
}
