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
import { currencyExponent, decimalToMinor, minorToDecimal } from "@bundlekit/pricing";
import db from "../db.server";
import { productPreviewUrl } from "../lib/theme-links";
import { authenticate } from "../shopify.server";
import { updateBundle } from "../services/bundles/service.server";

interface StoredItem {
  productGid?: string;
  collectionGid?: string;
  handle?: string;
  quantity: number;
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
  return {
    id: bundle.id,
    type: bundle.type,
    status: bundle.status,
    title: bundle.title,
    badge: bundle.badge ?? "",
    discountType: bundle.discountType,
    discountText:
      bundle.discountType === "PERCENT"
        ? bundle.discountValue
        : minorToDecimal(Number(bundle.discountValue), exp),
    currency,
    items: items.map((i) => ({
      gid: (i.productGid ?? i.collectionGid) as string,
      title: titles.get((i.productGid ?? i.collectionGid) as string) ?? "Item no longer in your store",
      quantity: i.quantity,
      isCollection: !!i.collectionGid,
    })),
    previewUrl: productPreviewUrl(session.shop, items.find((i) => i.productGid)?.handle),
  };
};

export const action = async ({ request, params }: ActionFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const form = await request.formData();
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

type DiscountType = "PERCENT" | "AMOUNT" | "FIXED_PRICE";

export default function EditBundle() {
  const d = useLoaderData<typeof loader>();
  const result = useActionData<typeof action>();
  const submit = useSubmit();
  const saving = useNavigation().state === "submitting";
  const exp = currencyExponent(d.currency);

  const [title, setTitle] = useState(d.title);
  const [badge, setBadge] = useState(d.badge);
  const [discountType, setDiscountType] = useState<DiscountType>(d.discountType as DiscountType);
  const [discountText, setDiscountText] = useState(d.discountText);
  const [qty, setQty] = useState<Record<string, number>>(
    Object.fromEntries(d.items.map((i) => [i.gid, i.quantity])),
  );
  const [touched, setTouched] = useState(false);

  const discountValue = (() => {
    const t = discountText.trim();
    if (discountType === "PERCENT") return /^\d+$/.test(t) ? Number(t) : NaN;
    try {
      return decimalToMinor(t, exp);
    } catch {
      return NaN;
    }
  })();
  const dirty =
    title !== d.title ||
    badge !== d.badge ||
    discountType !== d.discountType ||
    discountText !== d.discountText ||
    d.items.some((i) => qty[i.gid] !== i.quantity);
  const serverErrors = result && !result.ok ? result.errors : {};
  const err = (k: string) => serverErrors[k];
  const valueError =
    touched && !Number.isFinite(discountValue)
      ? discountType === "PERCENT"
        ? "Enter a whole number from 1 to 90."
        : "Enter an amount like 150 or 149.50."
      : err("discountValue");

  const save = () => {
    setTouched(true);
    if (!Number.isFinite(discountValue)) return;
    const fd = new FormData();
    fd.set(
      "payload",
      JSON.stringify({
        title,
        badge: badge.trim() || undefined,
        discountType,
        discountValue,
        quantities: qty,
      }),
    );
    submit(fd, { method: "post" });
  };

  return (
    <s-page heading={`Edit bundle: ${d.title}`}>
      <s-button slot="breadcrumb-actions" href="/app/bundles">
        Bundles
      </s-button>

      {result && result.ok && !result.synced && (
        <s-banner tone="critical" heading="Saved, but not live yet">
          {result.syncMessage}
        </s-banner>
      )}
      {err("form") && (
        <s-banner tone="critical" heading="Could not save">
          {err("form")}
        </s-banner>
      )}

      <s-section heading="Details">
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
          <s-select
            label="Discount type"
            value={discountType}
            onChange={(e: Event) => {
              setDiscountType((e.currentTarget as HTMLSelectElement).value as DiscountType);
              setDiscountText("");
            }}
          >
            <s-option value="PERCENT">Percent off</s-option>
            <s-option value="AMOUNT">{`Amount off (${d.currency})`}</s-option>
            <s-option value="FIXED_PRICE">{`Fixed bundle price (${d.currency})`}</s-option>
          </s-select>
          <s-text-field
            label={discountType === "PERCENT" ? "Percent off (1 to 90)" : `Amount in ${d.currency}`}
            value={discountText}
            error={valueError}
            onInput={(e: Event) => setDiscountText((e.currentTarget as HTMLInputElement).value)}
            onBlur={() => setTouched(true)}
          />
        </s-stack>
      </s-section>

      <s-section heading={d.type === "FIXED" ? "Products" : "Collection"}>
        <s-stack gap="base">
          <s-text>To change which products are included, create a new bundle.</s-text>
          {d.items.map((i) => (
            <s-stack key={i.gid} direction="inline" gap="base" alignItems="end">
              <s-text>{i.title}</s-text>
              <s-number-field
                label={i.isCollection ? "Items to pick" : "Quantity"}
                min={i.isCollection ? 2 : 1}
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
