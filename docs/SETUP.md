# Setup guide: install BundleKit on any Shopify store

This guide works for any Shopify store and any theme: a new development store, your own store, or a client's store.
Time: about 45 minutes the first time, about 10 minutes for each additional store.

> **Status:** the code is built and passes its automated tests, but it has not been run on a real store yet. Follow this guide
> on a **development store first**, then run the checklist in [RUNBOOK.md](RUNBOOK.md) before installing on a live store.

## 0. Read this first: four rules from Shopify (checked against shopify.dev on 2026-12-04)

| #   | Rule                                                                                                                                                                                                                                                      | What it means for you                                                                                                                                                                                                                                                                     |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **The distribution method cannot be changed once chosen.**                                                                                                                                                                                                | **Custom** distribution (for one store at a time, installed by link) and **Public** (App Store) are different, permanent choices. Use one app for client stores (Custom). When you later want an App Store listing, create a **second app** for it. Do not pick Public for the pilot app. |
| 2   | **IP allowlist.** Since 20 Nov 2026 a custom app needs an IP allowlist before it can be installed on a store **outside your own organization** (for existing installs: from 1 Jan 2027). Without it, Admin API calls from your server fail with HTTP 403. | Set it up in step 4. Stores inside your own organization (your dev stores) do not need it, but Shopify recommends it.                                                                                                                                                                     |
| 3   | **Network access declaration.** From 8 Dec 2026, apps with a theme app extension or an app proxy must declare `allowed_sources`.                                                                                                                          | Already done: `shopify.app.toml` declares `allowed_sources = []` (the storefront code only calls the store's own origin). A test guards it.                                                                                                                                               |
| 4   | **Expiring offline tokens** are required for custom apps created on or after 1 Dec 2026.                                                                                                                                                                  | Already on in `app/shopify.server.ts`.                                                                                                                                                                                                                                                    |

## 1. What you need

- A **Shopify Partner account** (free): partners.shopify.com.
- A **development store** (free, from the Partner dashboard) for testing. Never test on a live store first.
- A **Postgres database**. A free Supabase project works. Copy two connection strings: the **pooled** one (port 6543) and the **direct** one (port 5432).
- **Node.js 22.12 or newer**, **Git**, and the **Shopify CLI**:

```bash
npm install -g @shopify/cli
```

## 2. One-time setup on your computer

```bash
git clone https://github.com/worksaransh/shopifycartbundle.git
cd shopifycartbundle
git checkout claude/compassionate-babbage-9kfrrc
npm install
cp .env.example .env
```

Generate the encryption key and paste it into `.env` as `TOKEN_ENCRYPTION_KEY`:

```bash
openssl rand -base64 32
```

In `.env` set `DATABASE_URL` (pooled) and `DIRECT_URL` (direct). Optional: `SUPPORT_EMAIL` (shown in Settings) and `CRON_SECRET`
(`openssl rand -hex 32`, enables the daily repair job). Leave the `SHOPIFY_*` lines empty: `shopify app dev` fills them in.
If it reports that `SCOPES` is missing, set it to `read_products,write_products,read_orders,write_discounts,write_online_store_pages`.

Create the database tables:

```bash
npx prisma migrate deploy
```

## 3. Install on your development store

```bash
shopify auth login
shopify app config link
npm run dev
```

`config link` creates the app in your Partner account. `npm run dev` asks which development store to use, starts the app and opens the
install screen. Approve the permissions. The BundleKit **Home** screen opens inside Shopify admin.

## 4. Install on another store (a client's, or your own live store)

Do this only after the checklist in [RUNBOOK.md](RUNBOOK.md) has passed on the development store.

1. **Host the app** somewhere with a public HTTPS address (any Node host). Set the same environment variables as in `.env`, with `SHOPIFY_APP_URL` set to your public address.
   Run `npm run setup` (generates the database client and applies migrations), then `npm run build` and `npm start`.
2. **Update the app URLs.** In `shopify.app.toml` set `application_url`, `auth.redirect_urls` and `app_proxy.url` to your public address,
   then release it to every store:

```bash
shopify app deploy
```

3. **Set the IP allowlist** (rule 2 above). In the Dev Dashboard open your app and configure allowed IPs. If your host has fixed outbound
   IP addresses, list them (or the CIDR range). If it uses changing addresses (typical for serverless hosting), allow your hosting provider's
   ASN and list the countries it runs in. Shopify checks the source of every Admin API request, and requests from outside the list fail with 403.
4. **Choose Custom distribution** (rule 1). In the Dev Dashboard, open the app's Distribution card, select **Custom distribution**, enter the
   store's `myshopify.com` domain, click **Generate link**, and send the link to the store owner. Each store needs its own link (unless the stores
   belong to one Plus organization).
5. The store owner opens the link and approves the permissions. BundleKit then appears in their Shopify admin under Apps.

## 5. Theme setup (any theme)

BundleKit never edits your theme's code. Everything is added from the theme editor, on a **draft copy** of your theme first. In the app,
the Home checklist and Settings page have one-click buttons for each step below.

| Your theme                                                                            | What works                                                               | What to do                                                                                                                                                                                                                                                                                                                                                    |
| ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Online Store 2.0 theme** (Dawn, Sense, Craft, Refresh and most themes from 2021 on) | Everything: product-page blocks, cart bar, upsells                       | Click **Turn on in theme editor** (cart embed) and **Add Bundle block** / **Add Volume tiers block** (adds them in a new "Apps" section on the product page). Save in the editor. For "build your own bundle" (mix-and-match and any-item) bundles, use **Create bundle page** on the bundle's edit page, then add the **Bundle builder** block to that page. |
| **Older ("vintage") theme** with no JSON templates                                    | Cart bar and upsells (app embed) only                                    | Product-page blocks cannot be added without changing theme code, which BundleKit does not do. Upgrade the theme, or use the cart features only.                                                                                                                                                                                                               |
| **Custom theme** (for example a store-specific theme with its own cart drawer)        | Product-page blocks. The cart bar and upsells need a matching "adapter". | Built-in adapters cover Dawn-style themes, a common older drawer layout, and the "Fusion" custom theme. For any other theme, open **Settings > Cart location** and enter the CSS selector of your cart (example: `#cart-drawer .cart__items`). If nothing is found, BundleKit does nothing and your cart is untouched.                                        |
| **Headless or custom storefront**                                                     | Not supported                                                            | BundleKit works through theme app extensions only.                                                                                                                                                                                                                                                                                                            |

**Check for duplicates.** Many themes already have their own free-shipping bar or cart upsell. Showing both is confusing: turn one off
(the theme's setting, or leave BundleKit's unconfigured).

## 6. Create the features

Bundle types: **Fixed** (specific products), **Mix and match** (shoppers pick from one collection) and **Any items** (shoppers pick from your whole
store), each with one price or **tiered pricing** ("3 items for ₹999, 5 items for ₹1,499"). Mix-and-match and any-item bundles use a bundle page
(created from the bundle's edit page; it needs the `write_online_store_pages` permission, which the store owner approves on install or at next app open).

Follow [CLIENT_GUIDE.md](CLIENT_GUIDE.md) (about 15 minutes): create a bundle, a volume discount, an upsell rule, and set the free-shipping amount.

## 7. Check it works (5-minute smoke test)

1. Open the store preview of your **draft theme** in a private window.
2. Open a product page: the Bundle card and the Volume tier table appear. Tap a tier: the quantity changes.
3. Add the bundle to the cart: the cart drawer or page shows the shipping bar and an upsell.
4. Go to checkout (stop at the payment step): the bundle discount is shown. Remove one bundle item and re-check: the discount is gone.
5. In Settings press **Turn all features off**: the widgets disappear and checkout still works. Turn them back on.

**Checkout compatibility (important).** BundleKit's discounts are Shopify Functions, which run in **Shopify's own checkout**. If the store uses a
third-party checkout (for example Fastrr/Shiprocket, GoKwik or similar), discounts may not apply there. Test a real bundle through that checkout
before relying on it. If they do not apply, keep the widgets off for that store.

## 8. Going live safely

- Test on the draft theme, then publish the theme only when the smoke test passes.
- Start with one bundle. Check the first real orders on the Home screen and compare with Shopify's own order report.
- Keep **Settings > Turn all features off** in reach: it hides every widget without affecting checkout or existing orders.
- Uninstalling removes the app. About 48 hours later Shopify sends a request and BundleKit deletes every row it holds for that store.

## 9. Troubleshooting

| Symptom                                                | Likely cause                                                                                             | Fix                                                                    |
| ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| App will not start: "Invalid environment"              | A required value is missing in `.env`                                                                    | Read the list in the message; fill in each variable                    |
| Database connection error                              | Pooled and direct URLs swapped, or wrong password                                                        | `DATABASE_URL` = pooled, `DIRECT_URL` = direct                         |
| Home banner: "Your changes are not live" with HTTP 403 | The IP allowlist does not include your server                                                            | Add your host's IPs or ASN and country in the Dev Dashboard            |
| Banner says Shopify was busy                           | Temporary Shopify limit                                                                                  | Press **Retry**                                                        |
| Save says "limit is 9500"                              | Too many active rules for the checkout budget                                                            | Pause a rule you do not need                                           |
| Blocks do not appear in the theme editor               | Extension not deployed, or an older theme                                                                | `shopify app deploy`; check the theme type in step 5                   |
| Cart bar or upsells missing                            | Embed off, or the cart was not recognised                                                                | Turn the embed on; set the cart selector in Settings                   |
| Discount missing at checkout                           | Incomplete bundle, rule paused, a merchant product discount on the same items, or a third-party checkout | See "Client reports a wrong discount" in [RUNBOOK.md](RUNBOOK.md)      |
| `shopify app function build` fails                     | First build of the Function (never run yet)                                                              | Send the exact output so it can be fixed                               |
| Order numbers on Home stay at zero                     | Order permission, or the webhook payload differs from what was assumed                                   | Check Partner dashboard webhook delivery; see [METRICS.md](METRICS.md) |

More: [RUNBOOK.md](RUNBOOK.md) (deploy, rollback, secrets), [THEME_NOTES.md](THEME_NOTES.md) (a worked example for a custom theme),
[SECURITY.md](SECURITY.md), [REVIEW.md](REVIEW.md).
