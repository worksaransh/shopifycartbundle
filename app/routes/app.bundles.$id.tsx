import { useState } from "react";
import type { ActionFunctionArgs, HeadersFunction, LoaderFunctionArgs } from "react-router";
import {
  redirect,
  useActionData,
  useLoaderData,
  useNavigation,
  useRouteError,
  useSubmit,
} from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { currencyExponent } from "@bundlekit/pricing";
import { formatMoney } from "@bundlekit/widgets";
import db from "../db.server";
import {
  BUNDLE_TYPES,
  discountError,
  formatDiscountInput,
  parseDiscountInput,
  tierSummary,
  type BundleKind,
  type DiscountKind,
} from "../lib/bundle-ui";
import { env } from "../lib/env.server";
import { productPreviewUrl, themeLinks } from "../lib/theme-links";
import { authenticate } from "../shopify.server";
import { updateBundle } from "../services/bundles/service.server";
import { createBundlePage, pageAdminUrl } from "../services/bundles/page.server";

interface StoredItem {
  any?: boolean;
  productGid?: string;
  collectionGid?: string;
  handle?: string;
  quantity: number;
}
interface StoredTier {
  quantity: number;
  discountType: DiscountKind;
  discountValue: string;
}

export const loader = async ({ request, params }: LoaderFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);
  const shop = await db.shop.findUnique({ where: { domain: session.shop }, select: { id: true } });
  const bundle = shop ? await db.bundle.findFirst({ where: { shopId: shop.id, id: params.id } }) : null;
  if (!bundle) throw new Response("This bundle no longer exists.", { status: 404 });

  const items = (bundle.items ?? []) as unknown as StoredItem[];
  const ids = items.map((i) => i.productGid ?? i.collectionGid).filter((x): x is string => !!x);
  const res = await admin.graphql(
    `#graphql
    query EditBundle($ids: [ID!]!) {
      shop { currencyCode }
      nodes(ids: $ids) { ... on Product { id title } ... on Collection { id title } }
    }`,
    { variables: { ids } },
  );
  const { data } = (await res.json()) as {
    data: { shop: { currencyCode: string }; nodes: ({ id: string; title: string } | null)[] };
  };
  const titles = new Map(
    data.nodes.filter((n): n is { id: string; title: string } => !!n).map((n) => [n.id, n.title]),
  );
  const currency = data.shop.currencyCode;
  const exp = currencyExponent(currency);
  const type = bundle.type as BundleKind;
  const discountType = bundle.discountType as DiscountKind;
  const tiers = ((bundle.tiers ?? []) as unknown as StoredTier[]).map((t) => ({
    quantity: String(t.quantity),
    value: formatDiscountInput(t.discountValue, discountType, exp),
  }));
  const url = new URL(request.url);
  const links = themeLinks(session.shop, env().SHOPIFY_API_KEY);

  return {
    id: bundle.id,
    type,
    status: bundle.status,
    title: bundle.title,
    badge: bundle.badge ?? "",
    discountType,
    discountText: formatDiscountInput(bundle.discountValue, discountType, exp),
    currency,
    tiers,
    items: items.map((i) => {
      const gid = i.productGid ?? i.collectionGid ?? "any";
      return {
        gid,
        title: i.any ? "Any product in your store" : (titles.get(gid) ?? "Item no longer in your store"),
        quantity: i.quantity,
        isPool: !!(i.collectionGid || i.any),
      };
    }),
    previewUrl: productPreviewUrl(session.shop, items.find((i) => i.productGid)?.handle),
    page:
      bundle.pageGid && bundle.pageHandle
        ? {
            handle: bundle.pageHandle,
            adminUrl: pageAdminUrl(session.shop, bundle.pageGid),
            storefrontUrl: `https://${session.shop}/pages/${bundle.pageHandle}`,
          }
        : null,
    builderLink: links.builderBlock,
    isNew: url.searchParams.get("new") === "1",
    notice: url.searchParams.get("notice"),
  };
};

export const action = async ({ request, params }: ActionFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);
  const form = await request.formData();

  if (form.get("intent") === "create-page") {
    const r = await createBundlePage(session.shop, String(params.id), admin);
    return r.ok
      ? {
          ok: true as const,
          pageCreated: true,
          message: r.created
            ? "Page created. Follow the three steps below to show it to shoppers."
            : "This bundle already has a page.",
        }
      : { ok: false as const, errors: { page: r.message } };
  }

  let payload: Parameters<typeof updateBundle>[2];
  try {
    payload = JSON.parse(String(form.get("payload")));
  } catch {
    return {
      ok: false as const,
      errors: { form: "Something went wrong reading the form. Reload the page and try again." },
    };
  }
  const result = await updateBundle(session.shop, String(params.id), payload);
  if (result.ok && result.synced) throw redirect("/app/bundles");
  return result;
};

export default function EditBundle() {
  const d = useLoaderData<typeof loader>();
  const result = useActionData<typeof action>();
  const submit = useSubmit();
  const nav = useNavigation();
  const saving = nav.state === "submitting" && nav.formData?.get("intent") !== "create-page";
  const creatingPage = nav.state === "submitting" && nav.formData?.get("intent") === "create-page";
  const exp = currencyExponent(d.currency);
  const locale = typeof navigator === "undefined" ? "en" : navigator.language;
  const money = (m: number) => formatMoney(m, d.currency, locale);
  const pool = d.type !== "FIXED";
  const tiered = d.tiers.length > 0;

  const [title, setTitle] = useState(d.title);
  const [badge, setBadge] = useState(d.badge);
  const [discountType] = useState<DiscountKind>(d.discountType);
  const [discountText, setDiscountText] = useState(d.discountText);
  const [tiers, setTiers] = useState(d.tiers);
  const [qty, setQty] = useState<Record<string, number>>(
    Object.fromEntries(d.items.map((i) => [i.gid, i.quantity])),
  );
  const [touched, setTouched] = useState(false);

  const discountValue = parseDiscountInput(discountText, discountType, exp);
  const tierNums = tiers.map((t) => ({
    quantity: /^\d+$/.test(t.quantity.trim()) ? Number(t.quantity) : NaN,
    discountValue: parseDiscountInput(t.value, discountType, exp),
  }));
  const tiersValid = tierNums.every((t) => Number.isFinite(t.quantity) && Number.isFinite(t.discountValue));
  const dirty =
    title !== d.title ||
    badge !== d.badge ||
    discountText !== d.discountText ||
    JSON.stringify(tiers) !== JSON.stringify(d.tiers) ||
    d.items.some((i) => qty[i.gid] !== i.quantity);
  const serverErrors = result && !result.ok ? result.errors : {};
  const err = (k: string) => (serverErrors as Record<string, string>)[k];
  const valueError =
    touched && !tiered && !Number.isFinite(discountValue)
      ? discountError(discountType)
      : err("discountValue");

  const save = () => {
    setTouched(true);
    if (tiered ? !tiersValid : !Number.isFinite(discountValue)) return;
    const fd = new FormData();
    fd.set(
      "payload",
      JSON.stringify({
        title,
        badge: badge.trim() || undefined,
        discountType,
        discountValue: tiered ? tierNums[0].discountValue : discountValue,
        quantities: qty,
        ...(tiered ? { tiers: tierNums } : {}),
      }),
    );
    submit(fd, { method: "post" });
  };
  const createPage = () => {
    const fd = new FormData();
    fd.set("intent", "create-page");
    submit(fd, { method: "post" });
  };
  const setTier = (i: number, patch: Partial<{ quantity: string; value: string }>) =>
    setTiers((cur) => cur.map((t, j) => (j === i ? { ...t, ...patch } : t)));

  return (
    <s-page heading={`Edit bundle: ${d.title}`}>
      <s-button slot="breadcrumb-actions" href="/app/bundles">
        Bundles
      </s-button>

      {d.isNew && (
        <s-banner tone="success" heading="Bundle saved and live">
          {pool
            ? "Next, create a page where shoppers build this bundle (see Bundle page below)."
            : "It now shows on the product pages of its products."}
        </s-banner>
      )}
      {d.notice && (
        <s-banner tone="warning" heading="Saved, but not live yet">
          {d.notice}
        </s-banner>
      )}
      {result && result.ok && "pageCreated" in result && (
        <s-banner tone="success" heading="Done">
          {result.message}
        </s-banner>
      )}
      {result && result.ok && !("pageCreated" in result) && !result.synced && (
        <s-banner tone="critical" heading="Saved, but not live yet">
          {result.syncMessage}
        </s-banner>
      )}
      {err("form") && (
        <s-banner tone="critical" heading="Could not save">
          {err("form")}
        </s-banner>
      )}

      <s-section heading={`Details (${BUNDLE_TYPES[d.type].label})`}>
        <s-stack gap="base">
          <s-text-field
            label="Title"
            value={title}
            error={err("title")}
            onInput={(e: Event) => setTitle((e.currentTarget as HTMLInputElement).value)}
          />
          <s-text-field
            label="Badge text (optional)"
            value={badge}
            error={err("badge")}
            onInput={(e: Event) => setBadge((e.currentTarget as HTMLInputElement).value)}
          />
          {!tiered && (
            <s-text-field
              label={
                discountType === "PERCENT"
                  ? "Percent off (1 to 90)"
                  : discountType === "AMOUNT"
                    ? `Amount off (${d.currency})`
                    : `Price (${d.currency})`
              }
              value={discountText}
              error={valueError}
              onInput={(e: Event) => setDiscountText((e.currentTarget as HTMLInputElement).value)}
              onBlur={() => setTouched(true)}
            />
          )}
          <s-text>{`Bundle ID: ${d.id}`}</s-text>
        </s-stack>
      </s-section>

      {tiered && (
        <s-section heading="Tiers">
          <s-stack gap="base">
            <s-text>Shoppers get the tier price for exactly that many items.</s-text>
            {tiers.map((t, i) => (
              <s-stack key={i} direction="inline" gap="base" alignItems="end">
                <s-text-field
                  label={`Tier ${i + 1}: items`}
                  value={t.quantity}
                  onInput={(e: Event) =>
                    setTier(i, { quantity: (e.currentTarget as HTMLInputElement).value })
                  }
                  onBlur={() => setTouched(true)}
                />
                <s-text-field
                  label={
                    discountType === "PERCENT"
                      ? "Percent off"
                      : discountType === "AMOUNT"
                        ? `Amount off (${d.currency})`
                        : `Price for the group (${d.currency})`
                  }
                  value={t.value}
                  onInput={(e: Event) => setTier(i, { value: (e.currentTarget as HTMLInputElement).value })}
                  onBlur={() => setTouched(true)}
                />
                {tiers.length > 2 && (
                  <s-button
                    tone="critical"
                    variant="tertiary"
                    onClick={() => setTiers((c) => c.filter((_, j) => j !== i))}
                  >
                    Remove
                  </s-button>
                )}
              </s-stack>
            ))}
            {tiers.length < 5 && (
              <s-button
                onClick={() =>
                  setTiers([
                    ...tiers,
                    {
                      quantity: String(
                        (Number.isFinite(tierNums[tierNums.length - 1]?.quantity)
                          ? tierNums[tierNums.length - 1].quantity
                          : 1) + 1,
                      ),
                      value: "",
                    },
                  ])
                }
              >
                Add tier
              </s-button>
            )}
            {touched && !tiersValid && <s-text tone="critical">Fill in every tier.</s-text>}
            {err("tiers") && <s-text tone="critical">{err("tiers")}</s-text>}
            {tiersValid && <s-text>{tierSummary(tierNums, discountType, money)}</s-text>}
          </s-stack>
        </s-section>
      )}

      {!tiered && (
        <s-section
          heading={d.type === "FIXED" ? "Products" : d.type === "MIX_MATCH" ? "Collection" : "Items"}
        >
          <s-stack gap="base">
            <s-text>
              {d.type === "FIXED"
                ? "To change which products are included, create a new bundle."
                : "To change the collection, create a new bundle."}
            </s-text>
            {d.items.map((i) => (
              <s-stack key={i.gid} direction="inline" gap="base" alignItems="end">
                <s-text>{i.title}</s-text>
                <s-number-field
                  label={i.isPool ? "Items shoppers pick" : "Quantity"}
                  min={i.isPool ? 2 : 1}
                  max={99}
                  value={String(qty[i.gid])}
                  onInput={(e: Event) =>
                    setQty({ ...qty, [i.gid]: Number((e.currentTarget as HTMLInputElement).value) || 1 })
                  }
                />
              </s-stack>
            ))}
            {err("items") && <s-text tone="critical">{err("items")}</s-text>}
          </s-stack>
        </s-section>
      )}

      {pool && (
        <s-section heading="Bundle page">
          <s-stack gap="base">
            {!d.page ? (
              <>
                <s-paragraph>
                  Shoppers build this bundle on a page of its own. BundleKit creates the page (hidden until
                  you publish it), so you only add one block to it.
                </s-paragraph>
                <s-button variant="primary" onClick={createPage} {...(creatingPage ? { loading: true } : {})}>
                  Create bundle page
                </s-button>
                {err("page") && <s-text tone="critical">{err("page")}</s-text>}
              </>
            ) : (
              <>
                <s-text type="strong">{`Page created: /pages/${d.page.handle}`}</s-text>
                <s-stack gap="small">
                  <s-text>1. Add the Bundle builder block to the page.</s-text>
                  <s-button href={d.builderLink} target="_blank">
                    Add the block in the theme editor
                  </s-button>
                  <s-text>2. Publish the page in Shopify admin.</s-text>
                  <s-button href={d.page.adminUrl} target="_blank">
                    Open the page in Shopify admin
                  </s-button>
                  <s-text>3. Check how it looks on your store.</s-text>
                  <s-button href={d.page.storefrontUrl} target="_blank">
                    Preview the page
                  </s-button>
                </s-stack>
                <s-text>
                  The block only shows on this page, so adding it to the shared page template does not change
                  your other pages.
                </s-text>
              </>
            )}
          </s-stack>
        </s-section>
      )}

      <s-section>
        <s-stack direction="inline" gap="base">
          <s-button
            variant="primary"
            onClick={save}
            {...(saving ? { loading: true } : {})}
            {...(!dirty ? { disabled: true } : {})}
          >
            Save changes
          </s-button>
          <s-button href="/app/bundles">Cancel</s-button>
          {d.previewUrl && (
            <s-button href={d.previewUrl} target="_blank">
              Preview on my store
            </s-button>
          )}
        </s-stack>
        <s-text>{dirty ? "You have unsaved changes." : "No changes yet."}</s-text>
      </s-section>
    </s-page>
  );
}

export function ErrorBoundary() {
  return boundary.error(useRouteError());
}

export const headers: HeadersFunction = (args) => boundary.headers(args);
