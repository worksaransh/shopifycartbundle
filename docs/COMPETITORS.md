# Competitor scan (listing-level only)

**Status: partial.** Chrome was not available. `apps.shopify.com` is not reachable from this container's network, and detail pages could not be read. The only data below is from one earlier fetch of the public App Store search results for "product bundles" (2026-12-17). It shows names, ratings, review counts and taglines. It does NOT show pricing tiers, full feature lists or review text. Nothing here is verified beyond that.

## Apps seen (23 results, 17 relevant)

| # | App | Rating (reviews) | Tagline highlights |
|---|-----|------------------|--------------------|
| 1 | Bundler – Product Bundles | 4.9 (2,818) | quantity breaks, volume discounts, bundle offers, free plan |
| 2 | Easy Bundles: Bundle Builder | 4.9 (1,666) | mix and match, BYOB |
| 3 | Bundlex | 5.0 (251) | bundle offers, quantity breaks, BOGO |
| 4 | FBP: Fast Bundles & Upsell | 5.0 (3,729) | bundles, builder, upsell, BOGO |
| 5 | Kaching Bundles & Upsells | 5.0 (7,147) | quantity breaks, bundles, BOGO, upsells |
| 6 | SMART Bundles & Upsells | 5.0 (846) | free plan |
| 7 | Simple Bundles & Kits | 4.9 (861) | BYOB, BOGO, upsell, inventory sync |
| 8 | Easify Box Builder | 5.0 (323) | mix and match, BYOB |
| 9 | BOGOS | 5.0 (4,940) | free gift, bundles, volume discounts |
| 10 | MaxBundle | 4.7 (588) | bundles |
| 11 | AI Product Bundle Builder | 4.8 (54) | mix and match, build your box, volume bundles |
| 12 | Pumper Bundles Quantity Breaks | 4.9 (3,717) | bundle offers, free gift, volume discount |
| 13 | Koala Bundles Volume Discounts | 4.9 (834) | bundles, volume discounts |
| 14 | AOV.ai Bundles | 5.0 (1,722) | bundles, volume discount, free plan |
| 15 | Kefi Bundle Builder | 5.0 (156) | build-a-box, BYOB, quantity breaks |
| 16 | Shopify Bundles (first-party) | 2.9 (561) | fixed bundles, multipacks, free |
| 17 | Moon Bundles CartDrawer Upsell | 4.9 (705) | cart drawer, free gifts, post-purchase, BOGO, quantity breaks |

## What the taglines suggest we lack or only partly cover

In scope for BundleKit:
- **BOGO / free gift with purchase.** Appears in about 7 of 17 taglines. We do not have it.
- **Inventory sync for bundles.** We do not track component stock.
- **Built for Shopify badge.** We have not applied. It is Phase 10.
- **Dedicated review of Markets / multi-currency.** Fixed-price and amount tiers apply only in the store currency.
- **Larger builder pools.** Ours is capped at 50 products.

Deliberately out of v1 scope (per the master brief), so backlog and not defects:
- Post-purchase upsell pages, subscriptions, AI recommendations, A/B testing, loyalty, WhatsApp.

Where we already match the taglines: quantity breaks (volume tiers), mix and match, any-item bundles, tiered bundles, bundle page creation, cart-drawer upsell, free-shipping bar, analytics with attribution.

## To finish this analysis

Pricing, plan limits, theme-compat notes and review complaints need the detail pages. Either allow `apps.shopify.com` in the session network, or paste the listing text for the apps you care about.
