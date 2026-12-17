# CLIENT GUIDE: setting BundleKit up for a new store

For an account manager. About 15 minutes. Not yet timed with a person who has not seen the app.

## 0. Before you start

- Install the app from your link and open it from Shopify admin (Apps > BundleKit).
- In Shopify admin: Online Store > Themes > Customize > App embeds, turn on **BundleKit cart**. Back in the app, press **I did this**.

## 1. Bundle (about 1 minute)

Three kinds. Pick the one that fits the offer:

| Kind              | Shopper experience                                  | Example                |
| ----------------- | --------------------------------------------------- | ---------------------- |
| **Fixed bundle**  | Specific products sold together on the product page | Mug + plate for ₹999   |
| **Mix and match** | Shopper picks items from one collection             | Any 3 candles for ₹999 |
| **Any items**     | Shopper picks items from your whole store           | Any 3 items for ₹999   |

**Fixed bundle**

1. Bundles > Create bundle. Pick **Fixed bundle**, Next.
2. Pick 2 or more products, Next.
3. Choose how the price is set: percent off, amount off, or a fixed bundle price. The preview shows the shopper's card. **Save and activate**.
4. Theme editor > open a product page > add the **Bundle** block (the Home checklist has a one-click button). Save.
   Shoppers add all items with one button. If any item is removed from the cart, the discount disappears at checkout.

**Mix and match / Any items**

1. Create bundle > pick the kind. For mix and match, pick the collection. Next.
2. Choose **One price** (for example any 3 items for ₹999) or **Tiered pricing** (buy more, pay less):
   add 2 to 5 tiers, for example 3 items for ₹999 and 5 items for ₹1,499. The quantity must rise on each tier, and the price must not drop.
3. Save and activate. You land on the bundle's page, where **Create bundle page** makes the page shoppers use.
4. Follow the three steps shown there: add the **Bundle builder** block, publish the page in Shopify admin, preview it.

Good to know: shoppers must pick exactly one of your tier sizes (the page tells them how many more to add), so nobody is left with unpriced extras.
The builder shows the first 100 products of the collection (or of your store); shoppers can search them. Fixed-price and amount-off tiers apply only
to carts in your store currency; percent tiers work in any currency.

## 1b. Buy X get Y and free gifts

Buy X get Y > choose what the shopper buys and the quantity > choose what they get: "Same items" (buy 2 get 1 free, the cheapest one is free) or a gift product / collection > set the percent off (100 = free) > Save and activate.
For a gift, the shopper adds the gift to the cart themselves; the price drops to free at checkout. Items already in a complete bundle are skipped.

## 2. Volume discount

Volume discounts > pick products (or one collection) > keep or edit the tiers (at least 2, quantities rising) > Save and activate.
Add the **Volume tiers** block to the product page. Dates use the store's time zone and include both days.
Items inside a complete bundle do not also get a volume discount unless you turn on stacking.

## 3. Cart upsell

Cart upsell > pick the trigger product or collection > pick up to 3 offer products > optional discount percent > Save and activate.
Offers are never pre-selected. They hide when already in the cart.

## 4. Free-shipping bar

Settings > turn on the bar > enter the same amount as the free-shipping rate in Shopify > Save settings.
The bar hides for carts in another currency.

## 5. Check it works

- Open the store in a private window, add a bundle, open the cart and check out as far as the payment step: the discount is shown there.
- Settings > **Turn all features off** is the emergency switch. It hides every widget; checkout discounts are unaffected.

## Troubleshooting

| Symptom                            | Likely cause                                                                    | Fix                                                                                              |
| ---------------------------------- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Banner "Your changes are not live" | Shopify was busy or rejected an update                                          | Press **Retry**; read the message in the banner                                                  |
| Bundle block shows nothing         | Product has no active bundle, one item is missing, or kill switch is on         | Check Bundles status; Settings emergency switch                                                  |
| Shipping bar or upsells missing    | App embed off, or theme not recognised                                          | Turn on the embed; Settings > Cart container selector                                            |
| Discount missing at checkout       | Bundle incomplete, bundle paused, or another product discount on the same lines | Check the cart has every item; BundleKit does not combine with other product discounts by design |
| "Rules too large" on save          | Too many active rules for the checkout budget                                   | Pause a rule you do not need                                                                     |
| Wrong discount reported            | See RUNBOOK "Client reports a wrong discount"                                   |                                                                                                  |
