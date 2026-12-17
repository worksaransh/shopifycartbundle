# REVIEW (hostile reviewer pass, 2026-11-14)

Done by the same agent that wrote the code, so it is a checklist pass, not independent assurance. Re-run before Phase 10.
Commands used are in the session log; the tenant and webhook checks are automated tests.

## Findings

| #   | Sev    | Finding                                                                                                                                                                                                                        | Fix                                                                                                                                                    | Applied                |
| --- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------- |
| 1   | high   | A rule that pushed the rule pack over the 9,500-byte checkout budget stayed ACTIVE while sync failed forever; Retry could never succeed                                                                                        | Non-retriable sync failures now roll the rule back to draft/previous status and re-sync (`syncOrRollback`); retriable ones are kept for Retry. Tested. | Yes                    |
| 2   | high   | **Combined discount codes (merchant code + bundle) are untested.** Unit tests cannot cover Shopify's combination engine                                                                                                        | Test on a dev store: bundle + percent code, bundle + free-shipping code, bundle + merchant product sale                                                | **No (needs a store)** |
| 3   | high   | **Function never built with the Shopify CLI.** Export name, toml `build`, wasm size, input-query cost (limit 30) and instruction count are unmeasured; `$app:bundlekit` in `discountAutomaticAppCreate.metafields` unconfirmed | `shopify app function build` + run the fixtures with `shopify app function run`                                                                        | **No**                 |
| 4   | high   | Liquid blocks and storefront adapters were never rendered on a theme (Dawn, legacy, generic). Selectors follow documented markup only                                                                                          | Dev-store verification checklist (RUNBOOK)                                                                                                             | **No**                 |
| 5   | medium | Cart embed wraps `window.fetch` to notice theme cart changes, and calls `/cart.js` after each change                                                                                                                           | Pass-through, try/catch, removed on destroy. Revisit if a theme conflicts                                                                              | Mitigated              |
| 6   | medium | Liquid `all_products[handle]` is limited per page; we render at most 9 offers                                                                                                                                                  | Verify the limit; cap is in `app-embed.liquid`                                                                                                         | **No**                 |
| 7   | medium | Order webhook payload assumptions (hidden `_` properties present; volume discount title) and protected-customer-data access                                                                                                    | First real orders; METRICS.md lists them                                                                                                               | **No**                 |
| 8   | medium | Rate limiter and sync are per-instance / last-write-wins                                                                                                                                                                       | Shared limiter and per-shop lock before running multiple instances; reconcile heals drift                                                              | **No**                 |
| 9   | medium | Rule pack capacity is about 10 to 20 rules per shop                                                                                                                                                                            | Clear save-time message (finding 1); sharding in BACKLOG                                                                                               | By design              |
| 10  | medium | `AppDistribution.AppStore` is the template default; confirm it is right for custom distribution                                                                                                                                | Confirm on install                                                                                                                                     | **No**                 |
| 11  | low    | Template `console.error` in `entry.server.tsx` could log request-derived errors                                                                                                                                                | Replaced with the redacting logger, message only                                                                                                       | Yes                    |
| 12  | low    | Volume tier selection is not announced to screen readers (only `aria-pressed` and visible text change)                                                                                                                         | Add a polite live announcement                                                                                                                         | **No**                 |
| 13  | low    | API version is repeated in 3 places (`shopify.server.ts`, `shopify.app.toml`, extension toml)                                                                                                                                  | Documented in RUNBOOK                                                                                                                                  | n/a                    |
| 14  | low    | 6 `npm audit` findings (build/migration tooling only)                                                                                                                                                                          | Accepted with reasoning in SECURITY.md                                                                                                                 | n/a                    |

## Checks that came back clean (with how)

- No REST Admin API, Scripts or ScriptTag usage (grep); GraphQL only; one `ApiVersion` constant.
- No price is sent from the browser: storefront posts variant id, quantity and properties only (grep + tests). The Function reads
  prices from the cart. Forged `_bundle_id` / `_upsell_id` get no discount and no attribution (tests).
- Every Prisma query on a shop-owned table is scoped by `shopId` (`tests/tenant-scope.test.ts`, AST-based).
- No log line carries tokens or customer data (grep; redaction test). Webhook payloads are never logged.
- Webhooks: HMAC on all 7 routes (tests), idempotent (receipts + natural keys), refunds reduce revenue, duplicates do not double count.
- Function: fails open; loops bounded by lines x rules; 100-line cart test; tier boundaries and incomplete bundles tested.
- Storefront: 13.8 KB gzipped JS total (guard in CI); async/deferred via theme extension; space reserved for the bar; reduced motion respected; aria-live on every status; generic selector fallback.
- Scope creep: none beyond the four v1 features (plus ops endpoints `/healthz` and `/api/jobs/reconcile`). All four scopes are used
  (`read_products` collection lookups, `write_products` product metafields, `read_orders` webhooks, `write_discounts` the node).

## Ten most likely production incidents and the alert that catches each

| #   | Incident                                                      | Alert                                                                                                                                    |
| --- | ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Function stops applying discounts (bad deploy, API change)    | Nightly synthetic: add a test bundle to a cart on a dev store, assert the cart shows the discount; Partner dashboard Function error rate |
| 2   | Metafield sync keeps failing (throttling, 5xx, revoked token) | Count of shops with `syncStatus = FAILED` for more than 15 minutes                                                                       |
| 3   | A merchant exceeds the rule budget                            | Count of "limit is 9500" sync errors per shop                                                                                            |
| 4   | Theme change breaks the cart adapter                          | Rising `cart_surface_missing` events per shop                                                                                            |
| 5   | Webhook failures (app down, DB errors)                        | Shopify Partner dashboard webhook failure rate + app 5xx on `/webhooks/*`                                                                |
| 6   | Database unavailable or pool exhausted                        | Uptime monitor on `/healthz` (503)                                                                                                       |
| 7   | Access-token refresh failure (expiring offline tokens)        | Sync failures with HTTP 401 in logs                                                                                                      |
| 8   | Stacking complaint with a merchant discount code              | Support-ticket tag + the synthetic in #1 run with a code applied                                                                         |
| 9   | Attribution silently wrong (payload shape change)             | Consistency check: shops with `bundle_added` events but zero touched orders for 7 days                                                   |
| 10  | Beacon abuse or runaway client                                | Count of 429 from `/proxy/event` per shop                                                                                                |

Error tracking, the uptime monitor and these alerts are **not set up** (they need accounts); only `/healthz` and `/api/jobs/reconcile` exist.

## Gap audit 2026-12-04 (UI, UX, backend, features)

Found and fixed in this pass (all with tests, except the visual items which were measured in a browser):

| Gap                                                                                    | Fix                                                                                                       |
| -------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Wizard collected **badge text** but never saved it, so no storefront badge ever showed | Persisted (`Bundle.badge`), synced to the storefront metafield, kept out of the Function pack             |
| **No way to edit a bundle** (create, pause, delete only)                               | Edit page for title, badge, discount, quantities; rollback on failure                                     |
| `.env.example` with empty optional keys **crashed the app at boot**                    | Empty values treated as unset; test loads the shipped example                                             |
| Generic "Open theme editor" button; manual block placement                             | One-click deep links for the embed and the Bundle / Volume blocks (documented format)                     |
| Lists had a spinner or nothing while loading                                           | Shared loading skeleton on Bundles, Volume, Upsell                                                        |
| No "Preview on my store"                                                               | Preview link on each bundle row and on the edit page                                                      |
| Support contact was a placeholder                                                      | Optional `SUPPORT_EMAIL` shown in Settings                                                                |
| **Missing `network_access.allowed_sources`** (required from 2026-12-08)                | Declared as an empty list, with a test                                                                    |
| Bundle card squeezed the product name at 320 px; offer "Save 10%" wrapped              | CSS fixed; re-measured: 18 viewport/direction combinations, 0 overflow, 0 small targets, 0 console errors |
| No setup guide for arbitrary stores                                                    | `docs/SETUP.md` and README                                                                                |

Still open (unchanged unless noted): everything marked **No** in the findings table above; admin screens are English-only (the storefront is
fully string-table driven); shipping-bar "position" setting from the UX spec is not built (the bar sits at the top of the cart);
Settings has no contextual save bar or unsaved-changes guard (the wizard and edit page do); admin pages have not had a screen-reader or
1024 px pass in a browser (they need an installed app to render); Trigger.dev, Sentry, uptime monitor, backups restore test, Playwright E2E.

## Any-item, tiers and bundle page (2026-12-17)

| Area                                     | State                                                                                                                                                                                                      |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pricing math (tiers, any item)           | Done: worked examples plus property tests (never exceeds a line, reconciles, highest tier wins, fixed price never raises)                                                                                  |
| Function                                 | 9 new checkout fixtures (any item, tiers, currencies, malformed tiers, conflicts, dates); fails open                                                                                                       |
| Admin: wizard, edit, list, page creation | Built; services and validation tested; **screens not rendered in a browser** (need an installed app)                                                                                                       |
| Page creation                            | Tested against a fake Shopify (taken handle, missing permission, busy, idempotent). **Not run against Shopify**; the GraphQL was checked against the schema                                                |
| Liquid (builder block and snippet)       | Structurally checked (balanced tags, valid schema, snippets exist). **Not rendered in a theme**; no Shopify linter ran                                                                                     |
| Storefront JS and CSS                    | jsdom behaviour tests; rendered at 320/390/1440 px, LTR and RTL (found and fixed a stretched badge, a very tall phone layout, big gaps, spinner arrows)                                                    |
| Open                                     | `collections['all']` pool is capped at 100 products (search covers those 50 only); the new scope needs approval on existing installs; a tiered bundle with fixed prices is hidden for other-currency carts |
