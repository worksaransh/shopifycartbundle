import db from "../../db.server";
import { syncShopMetafields } from "../sync/repo.server";
import { syncOrRollback } from "../sync/activate.server";
import { bogoFieldErrors, bogoInputSchema } from "./validation";

export type BogoSaveResult =
  | { ok: true; id: string; synced: boolean; syncMessage?: string }
  | { ok: false; errors: Record<string, string> };

async function shopOf(domain: string) {
  const shop = await db.shop.findUnique({ where: { domain }, select: { id: true } });
  if (!shop) throw new Error("Shop not found. Reopen the app from Shopify admin.");
  return shop;
}
const day = (d?: string) => (d ? new Date(`${d}T00:00:00.000Z`) : null);

export async function createBogoRule(domain: string, raw: unknown): Promise<BogoSaveResult> {
  const parsed = bogoInputSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, errors: bogoFieldErrors(parsed.error) };
  const v = parsed.data;
  const shop = await shopOf(domain);
  const row = await db.bogoRule.create({
    data: {
      shopId: shop.id,
      title: v.title || null,
      buyType: v.buyType,
      buyGids: v.buyGids,
      buyQty: v.buyQty,
      getType: v.getType,
      getGids: v.getType === "SAME" ? [] : v.getGids,
      getQty: v.getQty,
      percentOff: v.percentOff,
      status: "ACTIVE",
      startsAt: day(v.startsAt),
      endsAt: day(v.endsAt),
    },
  });
  const sync = await syncOrRollback(domain, async () => {
    await db.bogoRule.updateMany({ where: { shopId: shop.id, id: row.id }, data: { status: "DRAFT" } });
  });
  return { ok: true, id: row.id, synced: sync.synced, ...(sync.synced ? {} : { syncMessage: sync.message }) };
}

export async function setBogoStatus(domain: string, ids: string[], status: "ACTIVE" | "PAUSED") {
  const shop = await shopOf(domain);
  const before =
    status === "ACTIVE"
      ? await db.bogoRule.findMany({
          where: { shopId: shop.id, id: { in: ids } },
          select: { id: true, status: true },
        })
      : [];
  const { count } = await db.bogoRule.updateMany({
    where: { shopId: shop.id, id: { in: ids } },
    data: { status },
  });
  const sync = await syncOrRollback(domain, async () => {
    for (const r of before)
      await db.bogoRule.updateMany({ where: { shopId: shop.id, id: r.id }, data: { status: r.status } });
  });
  return { changed: count, synced: sync.synced, syncMessage: sync.synced ? undefined : sync.message };
}

export async function deleteBogoRules(domain: string, ids: string[]) {
  const shop = await shopOf(domain);
  const { count } = await db.bogoRule.deleteMany({ where: { shopId: shop.id, id: { in: ids } } });
  const sync = await syncShopMetafields(domain);
  return { changed: count, synced: sync.ok, syncMessage: sync.ok ? undefined : sync.message };
}
