import { useState } from "react";
import type { ActionFunctionArgs, HeadersFunction, LoaderFunctionArgs } from "react-router";
import { useActionData, useLoaderData, useNavigation, useRouteError, useSubmit } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import db from "../db.server";
import { ListSkeleton } from "../components/ListSkeleton";
import { authenticate } from "../shopify.server";
import { createBogoRule, deleteBogoRules, setBogoStatus } from "../services/bogo/service.server";
import { bogoFieldErrors, bogoInputSchema, bogoSummary } from "../services/bogo/validation";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const shop = await db.shop.findUnique({ where: { domain: session.shop }, select: { id: true } });
  if (!shop) return { rules: [] };
  const rules = await db.bogoRule.findMany({
    where: { shopId: shop.id },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  return {
    rules: rules.map((r) => ({
      id: r.id,
      title: r.title ?? "",
      status: r.status,
      summary: bogoSummary(r),
      startsAt: r.startsAt?.toISOString().slice(0, 10) ?? null,
      endsAt: r.endsAt?.toISOString().slice(0, 10) ?? null,
    })),
  };
};

const none = {} as Record<string, string>;

export const action = async ({ request }: ActionFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const form = await request.formData();
  const intent = String(form.get("intent"));
  const ids = form.getAll("ids").map(String);

  if (intent === "create") {
    let payload: unknown;
    try {
      payload = JSON.parse(String(form.get("payload")));
    } catch {
      return {
        ok: false,
        message: "Something went wrong reading the form. Reload and try again.",
        errors: none,
      };
    }
    const r = await createBogoRule(session.shop, payload);
    if (!r.ok) return { ok: false, message: "Fix the highlighted fields.", errors: r.errors };
    return {
      ok: r.synced,
      message: r.synced ? "Offer saved and live." : `Saved, but not live yet: ${r.syncMessage}`,
      errors: none,
    };
  }
  if (ids.length === 0) return { ok: false, message: "Select an offer first.", errors: none };
  const r =
    intent === "delete"
      ? await deleteBogoRules(session.shop, ids)
      : await setBogoStatus(session.shop, ids, intent === "activate" ? "ACTIVE" : "PAUSED");
  return {
    ok: r.synced,
    message: r.synced ? "Done." : `Saved, but not live yet: ${r.syncMessage}`,
    errors: none,
  };
};

interface PickerResource {
  id: string;
  title: string;
}
type Kind = "PRODUCT" | "COLLECTION";

export default function Bogo() {
  const { rules } = useLoaderData<typeof loader>();
  const result = useActionData<typeof action>();
  const submit = useSubmit();
  const nav = useNavigation();
  const busy = nav.state === "submitting";
  const reloading = nav.state === "loading" && nav.location?.pathname === "/app/bogo";

  const [title, setTitle] = useState("");
  const [buyType, setBuyType] = useState<Kind>("PRODUCT");
  const [buy, setBuy] = useState<PickerResource[]>([]);
  const [buyQty, setBuyQty] = useState("2");
  const [getType, setGetType] = useState<"SAME" | Kind>("SAME");
  const [get, setGet] = useState<PickerResource[]>([]);
  const [getQty, setGetQty] = useState("1");
  const [percentOff, setPercentOff] = useState("100");
  const [startsAt, setStartsAt] = useState("");
  const [endsAt, setEndsAt] = useState("");
  const [touched, setTouched] = useState(false);

  const num = (s: string) => (/^\d+$/.test(s.trim()) ? Number(s) : NaN);
  const input = {
    ...(title.trim() ? { title: title.trim() } : {}),
    buyType,
    buyGids: buy.map((b) => b.id),
    buyQty: num(buyQty),
    getType,
    getGids: getType === "SAME" ? [] : get.map((g) => g.id),
    getQty: num(getQty),
    percentOff: num(percentOff),
    ...(startsAt ? { startsAt } : {}),
    ...(endsAt ? { endsAt } : {}),
  };
  const parsed = bogoInputSchema.safeParse(input);
  const errors: Record<string, string> = parsed.success ? {} : bogoFieldErrors(parsed.error);
  const serverErrors = result?.errors ?? {};
  const err = (k: string) => (touched ? (errors[k] ?? serverErrors[k]) : serverErrors[k]);

  async function pick(kind: Kind, set: (r: PickerResource[]) => void) {
    const sel = (await shopify.resourcePicker({
      type: kind === "PRODUCT" ? "product" : "collection",
      multiple: kind === "PRODUCT",
      action: "select",
    })) as PickerResource[] | undefined;
    if (sel?.length) set(sel.map((s) => ({ id: s.id, title: s.title })));
  }
  const bulk = (intent: string, id: string) => {
    const fd = new FormData();
    fd.set("intent", intent);
    fd.append("ids", id);
    submit(fd, { method: "post" });
  };
  const save = () => {
    setTouched(true);
    if (!parsed.success) return;
    const fd = new FormData();
    fd.set("intent", "create");
    fd.set("payload", JSON.stringify(parsed.data));
    submit(fd, { method: "post" });
  };
  const kindSelect = (label: string, value: string, onChange: (v: string) => void, withSame: boolean) => (
    <s-select
      label={label}
      value={value}
      onChange={(e: Event) => onChange((e.currentTarget as HTMLSelectElement).value)}
    >
      {withSame && <s-option value="SAME">Same items (cheapest is discounted)</s-option>}
      <s-option value="PRODUCT">Specific products</s-option>
      <s-option value="COLLECTION">One collection</s-option>
    </s-select>
  );

  return (
    <s-page heading="Buy X get Y and free gifts">
      {result && (
        <s-banner tone={result.ok ? "success" : "critical"} heading={result.ok ? "Done" : "Not saved"}>
          {result.message}
        </s-banner>
      )}

      <s-section heading="New offer">
        <s-stack gap="base">
          <s-paragraph>
            Examples: buy 2 get 1 free (same items, the cheapest one is free), or buy 2 of a product and get a
            gift product free. The shopper adds the gift to the cart; the price drops at checkout.
          </s-paragraph>
          <s-text-field
            label="Offer name (optional)"
            value={title}
            placeholder="Buy 2 get 1 free"
            onInput={(e: Event) => setTitle((e.currentTarget as HTMLInputElement).value)}
          />

          <s-heading>The shopper buys</s-heading>
          {kindSelect(
            "Buy from",
            buyType,
            (v) => {
              setBuyType(v as Kind);
              setBuy([]);
            },
            false,
          )}
          <s-stack direction="inline" gap="base" alignItems="center">
            <s-button onClick={() => pick(buyType, setBuy)}>
              {buy.length ? "Change selection" : buyType === "PRODUCT" ? "Pick products" : "Pick collection"}
            </s-button>
            <s-text>{buy.map((t) => t.title).join(", ")}</s-text>
          </s-stack>
          {err("buyGids") && <s-text tone="critical">{err("buyGids")}</s-text>}
          <s-text-field
            label="Buy quantity"
            value={buyQty}
            error={err("buyQty")}
            onInput={(e: Event) => setBuyQty((e.currentTarget as HTMLInputElement).value)}
            onBlur={() => setTouched(true)}
          />

          <s-heading>The shopper gets</s-heading>
          {kindSelect(
            "Get",
            getType,
            (v) => {
              setGetType(v as "SAME" | Kind);
              setGet([]);
            },
            true,
          )}
          {getType !== "SAME" && (
            <s-stack direction="inline" gap="base" alignItems="center">
              <s-button onClick={() => pick(getType as Kind, setGet)}>
                {get.length
                  ? "Change selection"
                  : getType === "PRODUCT"
                    ? "Pick gift products"
                    : "Pick collection"}
              </s-button>
              <s-text>{get.map((t) => t.title).join(", ")}</s-text>
            </s-stack>
          )}
          {err("getGids") && <s-text tone="critical">{err("getGids")}</s-text>}
          <s-stack direction="inline" gap="base">
            <s-text-field
              label="Get quantity"
              value={getQty}
              error={err("getQty")}
              onInput={(e: Event) => setGetQty((e.currentTarget as HTMLInputElement).value)}
              onBlur={() => setTouched(true)}
            />
            <s-text-field
              label="Percent off (100 = free)"
              value={percentOff}
              error={err("percentOff")}
              onInput={(e: Event) => setPercentOff((e.currentTarget as HTMLInputElement).value)}
              onBlur={() => setTouched(true)}
            />
          </s-stack>

          <s-stack direction="inline" gap="base">
            <s-text-field
              label="Start date (optional)"
              placeholder="2026-12-01"
              value={startsAt}
              error={err("startsAt")}
              onInput={(e: Event) => setStartsAt((e.currentTarget as HTMLInputElement).value)}
            />
            <s-text-field
              label="End date (optional)"
              placeholder="2026-12-31"
              value={endsAt}
              error={err("endsAt")}
              onInput={(e: Event) => setEndsAt((e.currentTarget as HTMLInputElement).value)}
            />
          </s-stack>

          {parsed.success && <s-text>Preview: {bogoSummary(parsed.data)}</s-text>}
          <s-button variant="primary" onClick={save} {...(busy ? { loading: true } : {})}>
            Save and activate
          </s-button>
        </s-stack>
      </s-section>

      {reloading ? (
        <ListSkeleton label="Loading offers…" rows={3} />
      ) : (
        <s-section heading="Your offers">
          {rules.length === 0 ? (
            <s-paragraph>No offers yet. Fill in the form above and save your first one.</s-paragraph>
          ) : (
            <s-table>
              <s-table-header-row>
                <s-table-header>Offer</s-table-header>
                <s-table-header>Dates</s-table-header>
                <s-table-header>Status</s-table-header>
                <s-table-header>Actions</s-table-header>
              </s-table-header-row>
              <s-table-body>
                {rules.map((r) => (
                  <s-table-row key={r.id}>
                    <s-table-cell>{r.title ? `${r.title}: ${r.summary}` : r.summary}</s-table-cell>
                    <s-table-cell>
                      {r.startsAt || r.endsAt ? `${r.startsAt ?? "any"} to ${r.endsAt ?? "any"}` : "Always"}
                    </s-table-cell>
                    <s-table-cell>
                      <s-badge tone={r.status === "ACTIVE" ? "success" : "neutral"}>
                        {r.status === "ACTIVE" ? "Active" : "Paused"}
                      </s-badge>
                    </s-table-cell>
                    <s-table-cell>
                      <s-stack direction="inline" gap="small">
                        <s-button onClick={() => bulk(r.status === "ACTIVE" ? "pause" : "activate", r.id)}>
                          {r.status === "ACTIVE" ? "Pause" : "Resume"}
                        </s-button>
                        <s-button tone="critical" onClick={() => bulk("delete", r.id)}>
                          Delete
                        </s-button>
                      </s-stack>
                    </s-table-cell>
                  </s-table-row>
                ))}
              </s-table-body>
            </s-table>
          )}
        </s-section>
      )}
    </s-page>
  );
}

export function ErrorBoundary() {
  return boundary.error(useRouteError());
}

export const headers: HeadersFunction = (args) => boundary.headers(args);
