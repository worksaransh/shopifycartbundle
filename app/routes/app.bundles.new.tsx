import { useEffect, useState } from "react";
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
import { currencyExponent, decimalToMinor } from "@bundlekit/pricing";
import { BUNDLE_CARD_CSS, formatMoney, renderBundleCard } from "@bundlekit/widgets";
import {
  BUNDLE_TYPES,
  discountError,
  parseDiscountInput,
  tierSummary,
  type BundleKind,
  type DiscountKind,
} from "../lib/bundle-ui";
import { authenticate } from "../shopify.server";
import { createBundle } from "../services/bundles/service.server";
import { bundleInputSchema, fieldErrors } from "../services/bundles/validation";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { admin } = await authenticate.admin(request);
  const res = await admin.graphql(`#graphql
    query WizardShop { shop { currencyCode } }`);
  const { data } = (await res.json()) as { data: { shop: { currencyCode: string } } };
  return { currency: data.shop.currencyCode };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const form = await request.formData();
  let payload: { type?: string } | null = null;
  try {
    payload = JSON.parse(String(form.get("payload")));
  } catch {
    return {
      ok: false as const,
      errors: { form: "Something went wrong reading the form. Reload the page and try again." },
    };
  }
  const result = await createBundle(session.shop, payload);
  if (!result.ok) return result;
  // Saved. Bundles that use a builder page go to their page setup; others go to the list. If the bundle could not go live
  // (for example the rules no longer fit), it was saved as a draft and the message travels with the redirect.
  const notice = result.synced
    ? ""
    : `?notice=${encodeURIComponent(result.syncMessage ?? "Saved, but not live yet.")}`;
  if (payload?.type === "MIX_MATCH" || payload?.type === "ANY_ITEM") {
    throw redirect(`/app/bundles/${result.id}${notice || "?new=1"}`);
  }
  throw redirect(`/app/bundles${notice}`);
};

type PickedItem = {
  gid: string;
  handle?: string;
  title: string;
  imageUrl?: string;
  priceMinor: number;
  quantity: number;
};
type Tier = { quantity: string; value: string };

/** Shape of what shopify.resourcePicker returns that we use. */
interface PickerResource {
  id: string;
  handle?: string;
  title: string;
  images?: { originalSrc?: string }[];
  image?: { originalSrc?: string } | null;
  variants?: { price?: string }[];
}

const STEPS = ["Type", "Items", "Price"] as const;
const TYPE_ORDER: BundleKind[] = ["FIXED", "MIX_MATCH", "ANY_ITEM"];

export default function NewBundle() {
  const { currency } = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const submit = useSubmit();
  const saving = useNavigation().state === "submitting";
  const exp = currencyExponent(currency);
  const locale = typeof navigator === "undefined" ? "en" : navigator.language;
  const money = (minor: number) => formatMoney(minor, currency, locale);

  const [step, setStep] = useState(0);
  const [type, setType] = useState<BundleKind>("FIXED");
  const [items, setItems] = useState<PickedItem[]>([]);
  const [poolQty, setPoolQty] = useState("3");
  const [pricing, setPricing] = useState<"SINGLE" | "TIERED">("SINGLE");
  const [tiers, setTiers] = useState<Tier[]>([
    { quantity: "3", value: "" },
    { quantity: "5", value: "" },
  ]);
  const [title, setTitle] = useState("");
  const [badge, setBadge] = useState("");
  const [discountType, setDiscountType] = useState<DiscountKind>("PERCENT");
  const [discountText, setDiscountText] = useState("15");
  const [touched, setTouched] = useState<Record<string, boolean>>({});

  const pool = type !== "FIXED";
  const tiered = pool && pricing === "TIERED";
  const dirty = items.length > 0 || title !== "" || badge !== "" || type !== "FIXED";

  // Unsaved-changes guard
  useEffect(() => {
    if (!dirty || saving) return;
    const h = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty, saving]);

  const tierNums = tiers.map((t) => ({
    quantity: /^\d+$/.test(t.quantity.trim()) ? Number(t.quantity) : NaN,
    discountValue: parseDiscountInput(t.value, discountType, exp),
  }));
  const singleValue = parseDiscountInput(discountText, discountType, exp);
  const finite = (n: number) => (Number.isFinite(n) ? n : 0);
  const poolQuantity = tiered
    ? finite(tierNums[0]?.quantity)
    : /^\d+$/.test(poolQty.trim())
      ? Number(poolQty)
      : 0;

  const generatedTitle =
    type === "FIXED"
      ? items
          .map((i) => i.title)
          .join(" + ")
          .slice(0, 80)
      : type === "MIX_MATCH"
        ? items[0]
          ? `Pick ${poolQuantity || "any"} from ${items[0].title}`.slice(0, 80)
          : ""
        : `Pick any ${poolQuantity || "items"}`;
  const effectiveTitle = title.trim() || generatedTitle;

  const input = {
    type,
    title: effectiveTitle,
    ...(badge.trim() ? { badge: badge.trim() } : {}),
    discountType,
    discountValue: tiered ? finite(tierNums[0]?.discountValue) : finite(singleValue),
    items:
      type === "FIXED"
        ? items.map((i) => ({
            productGid: i.gid,
            ...(i.handle ? { handle: i.handle } : {}),
            quantity: i.quantity,
          }))
        : type === "MIX_MATCH"
          ? items.map((i) => ({
              collectionGid: i.gid,
              ...(i.handle ? { handle: i.handle } : {}),
              quantity: poolQuantity,
            }))
          : [{ any: true as const, quantity: poolQuantity }],
    ...(tiered
      ? {
          tiers: tierNums.map((t) => ({
            quantity: finite(t.quantity),
            discountValue: finite(t.discountValue),
          })),
        }
      : {}),
  };
  const parsed = bundleInputSchema.safeParse(input);
  const errors: Record<string, string> = parsed.success ? {} : fieldErrors(parsed.error);
  if (!tiered && !Number.isFinite(singleValue)) errors.discountValue = discountError(discountType);
  if (tiered && tierNums.some((t) => !Number.isFinite(t.quantity) || !Number.isFinite(t.discountValue))) {
    errors.tiers = `Fill in every tier: a whole number of items and ${discountType === "PERCENT" ? "a percent from 1 to 90" : "an amount like 999 or 149.50"}.`;
  }
  const serverErrors = actionData && !actionData.ok ? actionData.errors : {};
  const show = (k: string) => (touched[k] ? (errors[k] ?? serverErrors[k]) : serverErrors[k]);

  async function pick() {
    const kind = type === "FIXED" ? "product" : "collection";
    const selection = (await shopify.resourcePicker({
      type: kind,
      multiple: type === "FIXED",
      action: "select",
    })) as PickerResource[] | undefined;
    if (!selection?.length) return;
    const next: PickedItem[] = selection.map((r) => {
      let priceMinor = 0;
      try {
        priceMinor = decimalToMinor(r.variants?.[0]?.price ?? "0", exp);
      } catch {
        priceMinor = 0;
      }
      return {
        gid: r.id,
        handle: r.handle,
        title: r.title,
        imageUrl: r.images?.[0]?.originalSrc ?? r.image?.originalSrc,
        priceMinor,
        quantity: 1,
      };
    });
    setItems((cur) =>
      type === "FIXED" ? [...cur.filter((c) => !next.some((n) => n.gid === c.gid)), ...next] : next,
    );
    setTouched((t) => ({ ...t, items: true }));
  }

  const setQty = (gid: string, q: number) =>
    setItems((cur) =>
      cur.map((i) => (i.gid === gid ? { ...i, quantity: Math.max(1, Math.min(99, q || 1)) } : i)),
    );
  const remove = (gid: string) => setItems((cur) => cur.filter((i) => i.gid !== gid));
  const setTier = (i: number, patch: Partial<Tier>) =>
    setTiers((cur) => cur.map((t, j) => (j === i ? { ...t, ...patch } : t)));

  const chooseType = (v: BundleKind) => {
    setType(v);
    setItems([]);
    setTouched({});
    if (v === "FIXED") setPricing("SINGLE");
  };

  const buildPreview = () => {
    if (type !== "FIXED" || items.length === 0 || !Number.isFinite(singleValue)) return "";
    return renderBundleCard({
      id: "preview",
      title: effectiveTitle || "Your bundle",
      badge: badge.trim() || undefined,
      items: items.map((i) => ({
        title: i.title,
        imageUrl: i.imageUrl,
        quantity: i.quantity,
        unitPriceMinor: i.priceMinor,
        productId: i.gid,
      })),
      discountType,
      discountValue: singleValue,
      currency,
      locale,
      labels: {
        bundlePrice: "Bundle price",
        save: "Save {percent}%",
        add: "Add bundle to cart",
        priceAtCheckout: "Price at checkout",
      },
    });
  };
  const previewHtml = buildPreview();

  function next() {
    setTouched((t) => ({ ...t, items: true }));
    if (step === 1 && (errors.items || (!tiered && errors.items))) return;
    setStep((s) => Math.min(2, s + 1));
  }
  function save() {
    setTouched({ items: true, title: true, discountValue: true, badge: true, tiers: true });
    if (!parsed.success || errors.discountValue || errors.tiers) return;
    const fd = new FormData();
    fd.set("payload", JSON.stringify(parsed.data));
    submit(fd, { method: "post" });
  }

  const tierPreview = tiered && !errors.tiers ? tierSummary(tierNums, discountType, money) : "";

  return (
    <s-page heading="Create bundle">
      <s-button slot="breadcrumb-actions" href="/app/bundles">
        Bundles
      </s-button>

      {serverErrors.form && (
        <s-banner tone="critical" heading="Could not save">
          {serverErrors.form}
        </s-banner>
      )}

      <s-section heading={`Step ${step + 1} of 3: ${STEPS[step]}`}>
        <s-stack gap="base">
          {step === 0 && (
            <>
              <s-paragraph>What kind of bundle do you want to sell?</s-paragraph>
              <s-choice-list
                label="Bundle type"
                name="type"
                onChange={(e: Event) => {
                  const v = (e.currentTarget as HTMLElement & { values?: string[] }).values?.[0] as
                    BundleKind | undefined;
                  if (v && TYPE_ORDER.includes(v)) chooseType(v);
                }}
              >
                {TYPE_ORDER.map((k) => (
                  <s-choice key={k} value={k} selected={type === k}>
                    {`${BUNDLE_TYPES[k].label}. ${BUNDLE_TYPES[k].example}`}
                  </s-choice>
                ))}
              </s-choice-list>
            </>
          )}

          {step === 1 && (
            <>
              {type === "FIXED" && (
                <>
                  <s-paragraph>Pick at least 2 products.</s-paragraph>
                  <s-button onClick={pick}>{items.length ? "Change selection" : "Pick products"}</s-button>
                  {items.map((i) => (
                    <s-stack key={i.gid} direction="inline" gap="base" alignItems="center">
                      <s-text>{i.title}</s-text>
                      <s-number-field
                        label="Quantity"
                        min={1}
                        max={99}
                        value={String(i.quantity)}
                        onInput={(e: Event) =>
                          setQty(i.gid, Number((e.currentTarget as HTMLInputElement).value))
                        }
                      />
                      <s-button tone="critical" variant="tertiary" onClick={() => remove(i.gid)}>
                        Remove
                      </s-button>
                    </s-stack>
                  ))}
                </>
              )}
              {type === "MIX_MATCH" && (
                <>
                  <s-paragraph>Pick the collection shoppers choose from.</s-paragraph>
                  <s-button onClick={pick}>{items.length ? "Change collection" : "Pick collection"}</s-button>
                  {items[0] && <s-text>{items[0].title}</s-text>}
                </>
              )}
              {type === "ANY_ITEM" && (
                <s-paragraph>
                  Shoppers can pick any product in your store. You choose how many items they pick and the
                  price on the next step.
                </s-paragraph>
              )}
              {pool && !tiered && (
                <s-number-field
                  label="Items shoppers pick"
                  min={2}
                  max={99}
                  value={poolQty}
                  onInput={(e: Event) => setPoolQty((e.currentTarget as HTMLInputElement).value)}
                />
              )}
              {pool && (
                <s-text>
                  You can price by tiers (for example 3 items for ₹999, 5 items for ₹1,499) on the next step.
                </s-text>
              )}
              {show("items") && <s-text tone="critical">{show("items")}</s-text>}
            </>
          )}

          {step === 2 && (
            <>
              {pool && (
                <s-choice-list
                  label="Pricing"
                  name="pricing"
                  onChange={(e: Event) => {
                    const v = (e.currentTarget as HTMLElement & { values?: string[] }).values?.[0];
                    if (v === "SINGLE" || v === "TIERED") setPricing(v);
                  }}
                >
                  <s-choice value="SINGLE" selected={pricing === "SINGLE"}>
                    One price for {poolQuantity || "N"} items
                  </s-choice>
                  <s-choice value="TIERED" selected={pricing === "TIERED"}>
                    Tiered pricing: buy more, pay less (2 to 5 tiers)
                  </s-choice>
                </s-choice-list>
              )}
              <s-select
                label="How is the price set?"
                value={discountType}
                onChange={(e: Event) => {
                  setDiscountType((e.currentTarget as HTMLSelectElement).value as DiscountKind);
                  setDiscountText("");
                  setTiers((cur) => cur.map((t) => ({ ...t, value: "" })));
                }}
              >
                <s-option value="PERCENT">Percent off</s-option>
                <s-option value="AMOUNT">{`Amount off (${currency})`}</s-option>
                <s-option value="FIXED_PRICE">
                  {pool ? `Fixed price for the group (${currency})` : `Fixed bundle price (${currency})`}
                </s-option>
              </s-select>

              {!tiered && (
                <s-text-field
                  label={discountType === "PERCENT" ? "Percent off (1 to 90)" : `Amount in ${currency}`}
                  value={discountText}
                  error={show("discountValue")}
                  onInput={(e: Event) => setDiscountText((e.currentTarget as HTMLInputElement).value)}
                  onBlur={() => setTouched((t) => ({ ...t, discountValue: true }))}
                />
              )}

              {tiered && (
                <>
                  {tiers.map((t, i) => (
                    <s-stack key={i} direction="inline" gap="base" alignItems="end">
                      <s-text-field
                        label={`Tier ${i + 1}: items`}
                        value={t.quantity}
                        onInput={(e: Event) =>
                          setTier(i, { quantity: (e.currentTarget as HTMLInputElement).value })
                        }
                        onBlur={() => setTouched((x) => ({ ...x, tiers: true }))}
                      />
                      <s-text-field
                        label={
                          discountType === "PERCENT"
                            ? "Percent off"
                            : discountType === "AMOUNT"
                              ? `Amount off (${currency})`
                              : `Price for the group (${currency})`
                        }
                        value={t.value}
                        onInput={(e: Event) =>
                          setTier(i, { value: (e.currentTarget as HTMLInputElement).value })
                        }
                        onBlur={() => setTouched((x) => ({ ...x, tiers: true }))}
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
                      onClick={() => {
                        const last = tierNums[tierNums.length - 1];
                        setTiers([
                          ...tiers,
                          {
                            quantity: String((Number.isFinite(last?.quantity) ? last.quantity : 1) + 1),
                            value: "",
                          },
                        ]);
                      }}
                    >
                      Add tier
                    </s-button>
                  )}
                  {show("tiers") && <s-text tone="critical">{show("tiers")}</s-text>}
                </>
              )}

              <s-text-field
                label="Title"
                details="Leave empty to use a name made from your choices."
                value={title}
                placeholder={generatedTitle}
                error={show("title")}
                onInput={(e: Event) => setTitle((e.currentTarget as HTMLInputElement).value)}
                onBlur={() => setTouched((t) => ({ ...t, title: true }))}
              />
              <s-text-field
                label="Badge text (optional)"
                value={badge}
                error={show("badge")}
                onInput={(e: Event) => setBadge((e.currentTarget as HTMLInputElement).value)}
                onBlur={() => setTouched((t) => ({ ...t, badge: true }))}
              />
            </>
          )}

          <s-stack direction="inline" gap="base">
            {step > 0 && <s-button onClick={() => setStep((s) => s - 1)}>Back</s-button>}
            {step < 2 ? (
              <s-button variant="primary" onClick={next}>
                Next
              </s-button>
            ) : (
              <s-button variant="primary" onClick={save} {...(saving ? { loading: true } : {})}>
                Save and activate
              </s-button>
            )}
          </s-stack>
        </s-stack>
      </s-section>

      <s-section heading="Preview">
        {type === "FIXED" ? (
          previewHtml ? (
            <>
              <style>{BUNDLE_CARD_CSS}</style>
              {/* Output of renderBundleCard: every merchant string is HTML-escaped there. */}
              <div dangerouslySetInnerHTML={{ __html: previewHtml }} />
            </>
          ) : (
            <s-paragraph>
              The preview appears once you pick products and a valid discount. If it stays empty, the discount
              may not lower the price.
            </s-paragraph>
          )
        ) : (
          <s-stack gap="small">
            <s-text type="strong">{effectiveTitle || "Your bundle"}</s-text>
            <s-text>
              {type === "ANY_ITEM"
                ? "Shoppers pick from any product in your store."
                : items[0]
                  ? `Shoppers pick from "${items[0].title}".`
                  : "Pick a collection to see how it reads."}
            </s-text>
            {tiered ? (
              <s-text>{tierPreview || "Fill in the tiers to see the prices."}</s-text>
            ) : poolQuantity >= 2 && Number.isFinite(singleValue) ? (
              <s-text>
                {discountType === "PERCENT"
                  ? `Pick ${poolQuantity} items and save ${singleValue}%.`
                  : discountType === "AMOUNT"
                    ? `Pick ${poolQuantity} items and save ${money(singleValue)}.`
                    : `Pick ${poolQuantity} items for ${money(singleValue)}.`}
              </s-text>
            ) : null}
            <s-text>After saving you can create a page where shoppers build this bundle.</s-text>
          </s-stack>
        )}
      </s-section>
    </s-page>
  );
}

export function ErrorBoundary() {
  return boundary.error(useRouteError());
}

export const headers: HeadersFunction = (args) => boundary.headers(args);
