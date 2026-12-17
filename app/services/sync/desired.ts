import {
  KEYS,
  MAX_SYNC_PRODUCTS,
  STOREFRONT_MAX_BYTES,
  FUNCTION_MAX_BYTES,
  productBundlesSchema,
  productVolumeSchema,
  rulePackSchema,
  shopUpsellsSchema,
  shopBuildersSchema,
  serialize,
  shopConfigSchema,
  SCHEMA_VERSION,
  type BundleConfig,
  type VolumeRuleConfig,
  type BogoRuleConfig,
} from "@bundlekit/config-schema";

/** Rows as stored by Prisma, reduced to what sync needs. */
export interface BundleRow {
  id: string;
  type: "FIXED" | "MIX_MATCH" | "ANY_ITEM";
  title: string;
  badge?: string | null;
  status: "ACTIVE" | "PAUSED" | "DRAFT";
  discountType: "PERCENT" | "AMOUNT" | "FIXED_PRICE";
  discountValue: string;
  tiers?: unknown;
  items: unknown;
  startsAt: Date | null;
  endsAt: Date | null;
}
export interface VolumeRow {
  id: string;
  status: "ACTIVE" | "PAUSED" | "DRAFT";
  targetType: "PRODUCT" | "COLLECTION";
  targetGids: string[];
  tiers: unknown;
  startsAt: Date | null;
  endsAt: Date | null;
}
export interface BogoRow {
  id: string;
  title: string | null;
  status: "ACTIVE" | "PAUSED" | "DRAFT";
  buyType: "PRODUCT" | "COLLECTION";
  buyGids: string[];
  buyQty: number;
  getType: string;
  getGids: string[];
  getQty: number;
  percentOff: number;
  startsAt: Date | null;
  endsAt: Date | null;
}
export interface UpsellRow {
  id: string;
  status: "ACTIVE" | "PAUSED" | "DRAFT";
  triggerType: "PRODUCT" | "COLLECTION";
  triggerGids: string[];
  offerGids: string[];
  offerHandles: string[];
  layout: string;
  maxOffers: number;
  hideIfInCart: boolean;
  discountPercent: number | null;
}
export interface SyncState {
  shopId: string;
  shopDomain: string;
  settings: unknown;
  bundles: BundleRow[];
  volumeRules: VolumeRow[];
  upsellRules: UpsellRow[];
  bogoRules?: BogoRow[];
  syncedProductGids: string[];
  ruleDiscountGid: string | null;
}

export interface DesiredMetafield {
  ownerId: string;
  key: string;
  value: string;
}
export interface Desired {
  metafields: DesiredMetafield[];
  /** Products that should carry at least one of our metafields. */
  productGids: string[];
}

export class TooManyProductsError extends Error {
  constructor(count: number) {
    super(
      `Rules touch ${count} products; the limit is ${MAX_SYNC_PRODUCTS}. Narrow a collection or split the rule.`,
    );
  }
}

interface RawItem {
  productGid?: string;
  collectionGid?: string;
  handle?: string;
  any?: boolean;
  quantity: number;
}

/** Stored as UTC midnight of the chosen calendar date; read back as that same YYYY-MM-DD. */
const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : undefined);

export function toBundleConfig(b: BundleRow): BundleConfig {
  const items = (b.items ?? []) as RawItem[];
  return {
    id: b.id,
    title: b.title,
    ...(b.badge ? { badge: b.badge } : {}),
    type: b.type,
    discountType: b.discountType,
    discountValue: b.discountValue,
    components: items.map((i) => ({
      ...(i.any
        ? { any: true as const }
        : i.productGid
          ? { productId: i.productGid }
          : { collectionId: i.collectionGid }),
      ...(i.handle ? { handle: i.handle } : {}),
      quantity: i.quantity,
    })),
    ...(b.tiers ? { tiers: b.tiers as BundleConfig["tiers"] } : {}),
    startsAt: iso(b.startsAt),
    endsAt: iso(b.endsAt),
  };
}

export function toVolumeConfig(v: VolumeRow): VolumeRuleConfig {
  return volumeRowToConfig(v);
}
function volumeRowToConfig(v: VolumeRow): VolumeRuleConfig {
  return {
    id: v.id,
    targetType: v.targetType,
    targetIds: v.targetGids,
    mode: "GROUP",
    tiers: v.tiers as VolumeRuleConfig["tiers"],
    startsAt: iso(v.startsAt),
    endsAt: iso(v.endsAt),
  };
}

export function toBogoConfig(r: BogoRow): BogoRuleConfig {
  const same = r.getType === "SAME";
  return {
    id: r.id,
    ...(r.title ? { title: r.title } : {}),
    buyType: r.buyType,
    buyIds: r.buyGids,
    buyQty: r.buyQty,
    getType: same ? "SAME" : r.getType === "COLLECTION" ? "COLLECTION" : "PRODUCT",
    getIds: same ? [] : r.getGids,
    getQty: r.getQty,
    percentOff: r.percentOff,
    startsAt: iso(r.startsAt),
    endsAt: iso(r.endsAt),
  };
}

/** Collections referenced by ACTIVE rules; their product membership must be resolved before building. */
export function collectionGidsOf(state: SyncState): string[] {
  const out = new Set<string>();
  for (const b of state.bundles) {
    if (b.status !== "ACTIVE") continue;
    for (const i of (b.items ?? []) as RawItem[]) if (i.collectionGid) out.add(i.collectionGid);
  }
  for (const v of state.volumeRules) {
    if (v.status === "ACTIVE" && v.targetType === "COLLECTION") v.targetGids.forEach((g) => out.add(g));
  }
  for (const r of state.bogoRules ?? []) {
    if (r.status !== "ACTIVE") continue;
    if (r.buyType === "COLLECTION") r.buyGids.forEach((g) => out.add(g));
    if (r.getType === "COLLECTION") r.getGids.forEach((g) => out.add(g));
  }
  for (const u of state.upsellRules) {
    if (u.status === "ACTIVE" && u.triggerType === "COLLECTION") u.triggerGids.forEach((g) => out.add(g));
  }
  return [...out].sort();
}

/**
 * Pure: turns DB state into the exact metafield values that should exist. Output is deterministic
 * (sorted keys, sorted owners) so reconciliation can compare byte-for-byte after normalisation.
 */
export function buildDesired(
  state: SyncState,
  shopGid: string,
  collectionProducts: ReadonlyMap<string, readonly string[]>,
  /** Shop currency: stamped into shippingBar.currency so the storefront can skip carts in another currency. */
  currency?: string,
): Desired {
  const metafields: DesiredMetafield[] = [];

  const config = shopConfigSchema.parse({ schemaVersion: SCHEMA_VERSION, ...(state.settings as object) });
  if (currency) config.shippingBar = { ...config.shippingBar, currency };
  metafields.push({
    ownerId: shopGid,
    key: KEYS.shopConfig,
    value: serialize(shopConfigSchema, config, STOREFRONT_MAX_BYTES, "Shop settings"),
  });

  const upsellRules = state.upsellRules
    .filter((u) => u.status === "ACTIVE")
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((u) => {
      const triggers = new Set<string>();
      for (const g of u.triggerGids) {
        if (u.triggerType === "PRODUCT") triggers.add(g);
        else collectionProducts.get(g)?.forEach((p) => triggers.add(p));
      }
      return {
        id: u.id,
        triggerProductIds: [...triggers].sort().slice(0, 200),
        offerIds: u.offerGids,
        offerHandles: u.offerHandles,
        discountPercent: u.discountPercent ?? 0,
        maxOffers: Math.min(u.maxOffers, u.offerGids.length),
        hideIfInCart: u.hideIfInCart,
        layout: u.layout === "CAROUSEL" ? "CAROUSEL" : "STACKED",
      };
    })
    // a collection trigger that currently has no products can never fire
    .filter((u) => u.triggerProductIds.length > 0);
  metafields.push({
    ownerId: shopGid,
    key: KEYS.shopUpsells,
    value: serialize(
      shopUpsellsSchema,
      { schemaVersion: SCHEMA_VERSION, rules: upsellRules },
      STOREFRONT_MAX_BYTES,
      "Upsell rules",
    ),
  });

  // Bundles with a builder UI (mix-and-match, any-item) for the bundle-page block. Separate from per-product metafields
  // because an any-item bundle belongs to no product.
  const builders = state.bundles
    .filter((b) => b.status === "ACTIVE" && (b.type === "MIX_MATCH" || b.type === "ANY_ITEM"))
    .sort((a, b) => a.id.localeCompare(b.id))
    .map(toBundleConfig);
  metafields.push({
    ownerId: shopGid,
    key: KEYS.shopBuilders,
    value: serialize(
      shopBuildersSchema,
      { schemaVersion: SCHEMA_VERSION, bundles: builders },
      STOREFRONT_MAX_BYTES,
      "Bundle builder list",
    ),
  });

  const perProductBundles = new Map<string, BundleConfig[]>();
  for (const b of state.bundles
    .filter((x) => x.status === "ACTIVE")
    .sort((a, b) => a.id.localeCompare(b.id))) {
    const cfg = toBundleConfig(b);
    const products = new Set<string>();
    for (const c of cfg.components) {
      if (c.productId) products.add(c.productId);
      if (c.collectionId) collectionProducts.get(c.collectionId)?.forEach((p) => products.add(p));
    }
    for (const p of products) perProductBundles.set(p, [...(perProductBundles.get(p) ?? []), cfg]);
  }

  const perProductVolume = new Map<string, VolumeRuleConfig[]>();
  for (const v of state.volumeRules
    .filter((x) => x.status === "ACTIVE")
    .sort((a, b) => a.id.localeCompare(b.id))) {
    const cfg = volumeRowToConfig(v);
    const products = new Set<string>();
    for (const t of cfg.targetIds) {
      if (cfg.targetType === "PRODUCT") products.add(t);
      else collectionProducts.get(t)?.forEach((p) => products.add(p));
    }
    for (const p of products) perProductVolume.set(p, [...(perProductVolume.get(p) ?? []), cfg]);
  }

  const products = [...new Set([...perProductBundles.keys(), ...perProductVolume.keys()])].sort();
  if (products.length > MAX_SYNC_PRODUCTS) throw new TooManyProductsError(products.length);

  for (const p of products) {
    const bundles = perProductBundles.get(p);
    if (bundles) {
      metafields.push({
        ownerId: p,
        key: KEYS.productBundles,
        value: serialize(
          productBundlesSchema,
          { schemaVersion: SCHEMA_VERSION, bundles },
          STOREFRONT_MAX_BYTES,
          `Bundles for ${p}`,
        ),
      });
    }
    const rules = perProductVolume.get(p);
    if (rules) {
      metafields.push({
        ownerId: p,
        key: KEYS.productVolume,
        value: serialize(
          productVolumeSchema,
          { schemaVersion: SCHEMA_VERSION, rules },
          STOREFRONT_MAX_BYTES,
          `Volume rules for ${p}`,
        ),
      });
    }
  }
  return { metafields, productGids: products };
}

export interface BuiltPack {
  json: string;
  /** True when no active bundle, volume rule or discounted upsell exists (the discount can be switched off). */
  empty: boolean;
}

/**
 * The rule pack read by the Function from the shop's single discount node. Deterministic output.
 * Fails with ConfigTooLargeError when active rules exceed the 9,500-byte Function budget.
 */
export function buildRulePack(state: SyncState, currency: string): BuiltPack {
  const bundles = state.bundles
    .filter((b) => b.status === "ACTIVE")
    .sort((a, b) => a.id.localeCompare(b.id))
    .map(toBundleConfig)
    // handles and badge are for Liquid only; keep them out of the size-limited Function pack
    .map(({ badge: _badge, ...b }) => ({
      ...b,
      components: b.components.map(({ handle: _handle, ...c }) => c),
    }));
  const volume = state.volumeRules
    .filter((v) => v.status === "ACTIVE")
    .sort((a, b) => a.id.localeCompare(b.id))
    .map(volumeRowToConfig);
  const bogo = (state.bogoRules ?? [])
    .filter((r) => r.status === "ACTIVE")
    .sort((a, b) => a.id.localeCompare(b.id))
    .map(toBogoConfig);
  const upsells = state.upsellRules
    .filter((u) => u.status === "ACTIVE" && (u.discountPercent ?? 0) > 0)
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((u) => ({ id: u.id, offerIds: u.offerGids, percentOff: u.discountPercent as number }));
  const collectionIds = new Set<string>();
  for (const b of bundles)
    for (const c of b.components) if (c.collectionId) collectionIds.add(c.collectionId);
  for (const v of volume) if (v.targetType === "COLLECTION") v.targetIds.forEach((g) => collectionIds.add(g));
  for (const r of bogo) {
    if (r.buyType === "COLLECTION") r.buyIds.forEach((g) => collectionIds.add(g));
    if (r.getType === "COLLECTION") r.getIds.forEach((g) => collectionIds.add(g));
  }
  const settings = (state.settings ?? {}) as { stackVolumeWithBundles?: boolean };
  const json = serialize(
    rulePackSchema,
    {
      schemaVersion: SCHEMA_VERSION,
      bundles,
      volume,
      bogo,
      upsells,
      stackVolumeWithBundles: settings.stackVolumeWithBundles === true,
      collectionIds: [...collectionIds].sort(),
      currency,
    },
    FUNCTION_MAX_BYTES,
    "Active rules",
  );
  return { json, empty: bundles.length + volume.length + bogo.length + upsells.length === 0 };
}
