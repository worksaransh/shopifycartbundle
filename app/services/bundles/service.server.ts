import { Prisma } from "@prisma/client";
import db from "../../db.server";
import { fieldErrors, bundleInputSchema, type BundleInput } from "./validation";
import { syncShopMetafields } from "../sync/repo.server";
import { syncOrRollback } from "../sync/activate.server";

/** Tiers as stored and synced: each tier carries the bundle's discount type, values as strings (the config contract). */
function tiersJson(b: BundleInput): Prisma.InputJsonValue {
  return (b.tiers ?? []).map((t) => ({
    quantity: t.quantity,
    discountType: b.discountType,
    discountValue: String(t.discountValue),
  }));
}

export type SaveResult =
  | { ok: true; id: string; synced: boolean; syncMessage?: string }
  | { ok: false; errors: Record<string, string> };

async function shopIdOf(domain: string): Promise<string> {
  const shop = await db.shop.findUnique({ where: { domain }, select: { id: true } });
  if (!shop) throw new Error("Shop not found. Reopen the app from Shopify admin.");
  return shop.id;
}

/** Validates, stores as ACTIVE, then syncs metafields and the discount node. Every query is scoped by shopId. */
export async function createBundle(domain: string, raw: unknown): Promise<SaveResult> {
  const parsed = bundleInputSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, errors: fieldErrors(parsed.error) };
  const b: BundleInput = parsed.data;
  const shopId = await shopIdOf(domain);
  const row = await db.bundle.create({
    data: {
      shopId,
      type: b.type,
      title: b.title,
      badge: b.badge || null,
      status: "ACTIVE",
      discountType: b.discountType,
      // a tiered bundle prices each tier itself; keep the first tier here so the row always has a valid value
      discountValue: String(b.tiers ? b.tiers[0].discountValue : b.discountValue),
      ...(b.tiers ? { tiers: tiersJson(b) } : {}),
      items: b.items.map((i) => ({
        ...(i.any
          ? { any: true }
          : i.productGid
            ? { productGid: i.productGid }
            : { collectionGid: i.collectionGid }),
        ...(i.handle ? { handle: i.handle } : {}),
        quantity: i.quantity,
      })),
    },
  });
  const sync = await syncOrRollback(domain, async () => {
    await db.bundle.updateMany({ where: { shopId, id: row.id }, data: { status: "DRAFT" } });
  });
  return { ok: true, id: row.id, synced: sync.synced, ...(sync.synced ? {} : { syncMessage: sync.message }) };
}

/** Pause or resume. Paused bundles stay in the database (history kept) but leave the metafields and the pack. */
export async function setBundlesStatus(domain: string, ids: string[], status: "ACTIVE" | "PAUSED") {
  const shopId = await shopIdOf(domain);
  const before =
    status === "ACTIVE"
      ? await db.bundle.findMany({ where: { shopId, id: { in: ids } }, select: { id: true, status: true } })
      : [];
  const { count } = await db.bundle.updateMany({ where: { shopId, id: { in: ids } }, data: { status } });
  const sync = await syncOrRollback(domain, async () => {
    for (const b of before)
      await db.bundle.updateMany({ where: { shopId, id: b.id }, data: { status: b.status } });
  });
  return { changed: count, synced: sync.synced, syncMessage: sync.synced ? undefined : sync.message };
}

/** Delete the bundle row. Attribution rows keep their refId, so historical stats survive. */
export async function deleteBundles(domain: string, ids: string[]) {
  const shopId = await shopIdOf(domain);
  const { count } = await db.bundle.deleteMany({ where: { shopId, id: { in: ids } } });
  const sync = await syncShopMetafields(domain);
  return { changed: count, synced: sync.ok, syncMessage: sync.ok ? undefined : sync.message };
}

export interface BundleEdit {
  title: string;
  badge?: string;
  discountType: BundleInput["discountType"];
  discountValue: number;
  /** New quantity per component GID. Products and collections themselves are not changed here (create a new bundle). */
  quantities: Record<string, number>;
  /** Tiered bundles: new tiers (quantity and price/discount). Ignored for bundles without tiers. */
  tiers?: { quantity: number; discountValue: number }[];
}

interface StoredItem {
  any?: boolean;
  productGid?: string;
  collectionGid?: string;
  handle?: string;
  quantity: number;
}

/**
 * Edit title, badge, discount and quantities. Same validation as the wizard. If the new values cannot go live for a
 * reason Retry cannot fix (for example the rule pack no longer fits), the previous values are restored.
 */
export async function updateBundle(domain: string, id: string, edit: BundleEdit): Promise<SaveResult> {
  const shopId = await shopIdOf(domain);
  const existing = await db.bundle.findFirst({ where: { shopId, id } });
  if (!existing)
    return {
      ok: false,
      errors: { form: "This bundle no longer exists. Go back to Bundles and pick another." },
    };

  const stored = (existing.items ?? []) as unknown as StoredItem[];
  const items = stored.map((i) => ({
    ...i,
    quantity: edit.quantities[i.productGid ?? i.collectionGid ?? (i.any ? "any" : "")] ?? i.quantity,
  }));
  const parsed = bundleInputSchema.safeParse({
    type: existing.type,
    title: edit.title,
    badge: edit.badge,
    discountType: edit.discountType,
    discountValue: existing.tiers && edit.tiers?.length ? edit.tiers[0].discountValue : edit.discountValue,
    items,
    ...(existing.tiers && edit.tiers ? { tiers: edit.tiers } : {}),
  });
  if (!parsed.success) return { ok: false, errors: fieldErrors(parsed.error) };
  const b = parsed.data;

  await db.bundle.updateMany({
    where: { shopId, id },
    data: {
      title: b.title,
      badge: b.badge || null,
      discountType: b.discountType,
      discountValue: String(b.tiers ? b.tiers[0].discountValue : b.discountValue),
      ...(b.tiers ? { tiers: tiersJson(b) } : {}),
      items,
    },
  });
  const sync = await syncOrRollback(domain, async () => {
    await db.bundle.updateMany({
      where: { shopId, id },
      data: {
        title: existing.title,
        badge: existing.badge,
        discountType: existing.discountType,
        discountValue: existing.discountValue,
        tiers: (existing.tiers ?? Prisma.JsonNull) as Prisma.InputJsonValue,
        items: stored as unknown as Prisma.InputJsonValue,
      },
    });
  });
  return { ok: true, id, synced: sync.synced, ...(sync.synced ? {} : { syncMessage: sync.message }) };
}
