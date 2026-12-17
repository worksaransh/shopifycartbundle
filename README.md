# BundleKit

One Shopify app for four things that raise order value: **product bundles**, **volume discounts**, **cart upsells** and a
**free-shipping progress bar**. It starts as a custom (unlisted) app for 2 to 5 D2C stores, and the App Store listing path
stays open.

> Working name. Built with the Shopify React Router app template, Prisma/Postgres, Shopify Functions and a theme app extension.

## What it does

| Feature                                                           | Shopper sees                                                                                               | How the discount is enforced                                                              |
| ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| **Bundles** (fixed, mix-and-match, any items; one price or tiers) | Bundle card on the product page, or a "build your own bundle" page with search, steppers and tier progress | Discount Function keyed on a `_bundle_id` line property. Incomplete bundle = no discount. |
| **Volume discounts**                                              | Tier table on the product page, active tier highlights                                                     | Discount Function reads the tier rule from a metafield                                    |
| **Buy X get Y / free gift**                                       | "Buy X get Y" screen in the app (no storefront block)                                                      | Discount Function: cheapest units free or N% off; gift items need to be in the cart       |
| **Cart upsell**                                                   | 1 to 3 offer cards in the cart drawer or page                                                              | Same Function, via `_upsell_id` line property                                             |
| **Free-shipping bar**                                             | Progress bar above the cart subtotal                                                                       | Display only (shipping itself is configured in Shopify)                                   |

The storefront only **displays** prices. Every discount is computed in a Shopify Function, so it holds at checkout and with
any theme. The browser is never trusted for a price.

## How it works

```mermaid
flowchart LR
  A[Admin app<br/>React Router + Polaris] -->|save rules| DB[(Postgres)]
  DB -->|sync| M[Shopify metafields<br/>$app:bundlekit]
  M --> F[Discount Function<br/>checkout]
  M --> T[Theme app extension<br/>storefront]
  T -->|sendBeacon| P[App proxy]
  W[orders/paid webhook] --> DB
  P --> DB
```

- Rules live in Postgres and are synced to metafields. The storefront and the Functions read **only metafields**, so the
  app server is never on the render or checkout path.
- Each bundle or volume rule gets its own automatic discount node with a small config metafield, because Functions receive
  `null` for metafield values over 10,000 bytes. See [docs/DECISIONS.md](docs/DECISIONS.md).
- Pricing math is pure TypeScript in `packages/pricing` (integer minor units, half-up rounding, exact allocation), shared by
  the Function, the admin preview and the storefront.

## Repository layout

```
app/                       Admin app (React Router): routes, services, webhooks, app proxy
  services/sync/           Postgres -> metafield sync, retry, reconciliation
packages/
  pricing/                 Pure money math + property tests (fast-check)
  config-schema/           Versioned zod contract for every metafield
extensions/                bundlekit-discount (Function), bundlekit-theme (blocks + app embed)
packages/storefront        Vanilla-JS storefront modules (built into the theme extension by npm run build:storefront)
packages/widgets           Shared card renderer, strings, CSS, contrast helper
prisma/                    Schema, migrations, seed
tests/                     Vitest suites (webhooks, sync, schema, logging, crypto)
docs/                      UX_SPEC, DECISIONS, BACKLOG, RUNBOOK, METRICS, SECURITY, REVIEW, CLIENT_GUIDE, PILOT_*, LISTING_GAPS
```

## Status

All code below is built and covered by automated tests (249 tests at the time of writing, run in CI). **Nothing has been run on a real Shopify store yet**:
no install, no checkout, no theme rendering, no Lighthouse. That is the main remaining risk; the exact steps are the
"Dev-store verification checklist" in [docs/RUNBOOK.md](docs/RUNBOOK.md).

| Phase | Scope                                                                       | State                                                                                                     |
| ----- | --------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| 0     | Scaffold, Prisma schema, HMAC-verified idempotent webhooks, CI              | Built, tested                                                                                             |
| 1     | Pricing core (property-tested), metafield contract, sync, reconcile         | Built, tested against a fake Shopify                                                                      |
| 2     | Discount Function (JS, fails open), bundle wizard and list, Home checklist  | Built; 24 fixture carts pass. **Function not yet built with the Shopify CLI**                             |
| 3     | Volume discounts (tiers, dates in shop time zone, bundle conflicts)         | Built, tested                                                                                             |
| 4     | Theme app extension: Bundle and Volume blocks                               | Built; jsdom-tested. **Not rendered on a real theme**                                                     |
| 5     | Cart embed: shipping bar, upsells, theme adapters, kill switch, settings    | Built; jsdom-tested. **Adapters unverified on real themes**                                               |
| 6     | Analytics and attribution, KPIs, CSV                                        | Built; 10-order hand calculation matches. **Webhook payload assumptions unverified**                      |
| 7     | Onboarding checklist, client guide, settings with contrast warnings         | Built. Not timed with a new user                                                                          |
| 8     | Hardening: privacy webhooks, tenant-scope test, health check, audit, review | Partly done. Error tracking, backups, Playwright E2E need accounts or a store                             |
| 9     | 30-day pilot                                                                | **Not started** (needs two real stores). Plan and decision gate: [docs/PILOT_PLAN.md](docs/PILOT_PLAN.md) |
| 10    | App Store listing                                                           | **Not started and gated** on the pilot. Gaps: [docs/LISTING_GAPS.md](docs/LISTING_GAPS.md)                |

Known limits: about 10 to 20 active rules per shop (checkout config budget), per-instance rate limiting, last-write-wins sync.
See [docs/REVIEW.md](docs/REVIEW.md) for the full list of findings and which are still open.

## Install on any Shopify store

Works with any store and any Online Store 2.0 theme (and the cart features on older themes). Full guide: **[docs/SETUP.md](docs/SETUP.md)**.

1. **Accounts:** a Shopify Partner account (free), a development store, and a Postgres database (Supabase is fine).
2. **Get the code and settings:**

```bash
git clone https://github.com/worksaransh/shopifycartbundle.git && cd shopifycartbundle
npm install
cp .env.example .env          # set DATABASE_URL, DIRECT_URL and TOKEN_ENCRYPTION_KEY
npx prisma migrate deploy
```

3. **Install on your development store:**

```bash
shopify auth login
shopify app config link
npm run dev
```

4. **Turn it on in the theme.** In the app, press the buttons on the Home checklist: _Turn on in theme editor_, _Add Bundle block_, _Add Volume tiers block_. BundleKit never edits your theme code.
5. **Create a bundle** (Bundles > Create bundle), then test it with the 5-minute smoke test in [docs/SETUP.md](docs/SETUP.md#7-check-it-works-5-minute-smoke-test).
6. **For a client store:** host the app, set the IP allowlist, and generate a Custom distribution install link per store (SETUP.md, step 4).

**Four Shopify rules to know before installing on a client store** (details in [SETUP.md](docs/SETUP.md#0-read-this-first-four-rules-from-shopify-checked-against-shopifydev-on-2026-12-04)):
the distribution method (Custom or Public) cannot be changed once chosen; custom apps on stores outside your organization need an
**IP allowlist**; apps with a theme extension must declare `network_access.allowed_sources` (done: empty list); and expiring offline tokens are
required for new custom apps (done).

Checkout note: discounts are Shopify Functions and apply in Shopify's own checkout. Test them if the store uses a third-party checkout.

## Design preview

Rendered from the real built storefront widgets in headless Chromium (not from a live store). Checked at 320, 390 and 1440 px, left-to-right
and right-to-left: no horizontal scroll, touch targets of at least 44 px, a 3 px focus ring, 6.4:1 button contrast. Re-run with
`node scripts/visual-check.cjs` (needs Playwright).

| Bundle card, phone (320 px)                                    | Bundle card, right-to-left                                    | Cart drawer: shipping bar and upsells                    |
| -------------------------------------------------------------- | ------------------------------------------------------------- | -------------------------------------------------------- |
| ![Bundle card at 320 px](docs/screenshots/bundle-card-320.png) | ![Bundle card, RTL](docs/screenshots/bundle-card-rtl-320.png) | ![Cart drawer](docs/screenshots/cart-drawer-desktop.png) |

## Scripts

| Command                | What it does                                             |
| ---------------------- | -------------------------------------------------------- |
| `npm run lint`         | ESLint                                                   |
| `npm run format:check` | Prettier check (`npm run format` to fix)                 |
| `npm run typecheck`    | React Router typegen + `tsc --noEmit`                    |
| `npm test`             | Vitest (unit, property and integration-with-fakes tests) |
| `npm run build`        | Production build                                         |
| `npm run db:migrate`   | Create a migration in development                        |

CI (`.github/workflows/ci.yml`) runs migrations on a clean Postgres, then lint, format, typecheck and tests on every push.

## Security and compliance

- Every webhook route verifies the HMAC; the three mandatory privacy webhooks and `app/uninstalled` are handled, with
  idempotency receipts.
- Access and refresh tokens are encrypted at rest (AES-256-GCM). Logs redact tokens, auth headers and emails.
- All environment variables are validated at boot; the app refuses to start with a clear list of what is wrong.
- We store no customer data beyond order IDs and totals.

## Documentation

- [docs/SETUP.md](docs/SETUP.md): install on any Shopify store, theme setup, troubleshooting
- [docs/UX_SPEC.md](docs/UX_SPEC.md): screens, widgets, UX rules, data model
- [docs/DECISIONS.md](docs/DECISIONS.md): versions, scopes, limits, and why
- [docs/RUNBOOK.md](docs/RUNBOOK.md): env vars, deploy, rollback, sync operations
- [docs/BACKLOG.md](docs/BACKLOG.md): deferred ideas (v1 scope is the four features above)
