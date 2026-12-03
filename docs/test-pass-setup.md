# Test Pass: how it works and how to switch it on

**The offer:** 3 free drives per account (practice drives and mock tests both count, drives under 1 minute don't). Then the **Test Pass**: one CA$39 payment, plus tax, no subscription. It covers G2 and G and keeps working until the person passes. The sample drive, the 10-second shoulder check and past drives always stay free.

**Until the keys in `app/config.js` (`billingConfig`) are filled in, nothing changes for anyone**: no meter, no limit, no Test Pass screen. Each platform (iPhone, Android, dryv.ca) switches on by itself once its key is set.

## How a purchase flows

| Where | How they pay | Code |
| --- | --- | --- |
| iPhone app | Apple in-app purchase | RevenueCat plugin `@revenuecat/purchases-capacitor` (native/) |
| Android app | Google Play billing | same plugin |
| dryv.ca | Card, on RevenueCat's hosted checkout (Stripe) | `webCheckoutUrl` in `app/lib/billing.js` |

- RevenueCat's App User ID is always the **Firebase uid**, so a pass bought anywhere works everywhere.
- **Source of truth:** RevenueCat's Firebase function kit (`@revenuecat/firestore-revenuecat-purchases`) runs on our Firebase project and sets the `revenueCatEntitlements` custom claim on the person's sign-in. The app checks for `test_pass` there. Only the server can set it.
- In the phone apps, the store's own receipt also counts for the minute before the account hears about a purchase.
- Free drives used: `users/{uid}.drivesUsed` in Firestore. `firestore.rules` only lets it go up by one, so deleting drives doesn't reset it. Offline drives are counted on the phone and sent up later.
- After a card payment RevenueCat sends people to `https://dryv.ca/?paid=1&app_user_id=…`; the app shows "Confirming your payment…" and waits for the claim.

## Names to use in every dashboard

| What | Value |
| --- | --- |
| Product ID (App Store and Google Play) | `ca.dryv.testpass` |
| App Store type | Non-Consumable |
| Google Play type | One-time product |
| RevenueCat entitlement | `test_pass` |
| RevenueCat offering | `default` (current), one package, Lifetime |
| Firestore customers collection | `customers` |
| Firestore events collection | `revenuecat_events` |
| Web success page | `https://dryv.ca/?paid=1` |

## Setup order

1. Firebase: upgrade project `dryv-ca` to Blaze (pay as you go; set a budget alert). Needed for the RevenueCat function.
2. RevenueCat: create project "Dryv", add the iOS app (`ca.dryv.app`), the Android app (`ca.dryv.app`) and a Web Billing app (connect Stripe, currency CAD, turn on Stripe Tax for Ontario HST).
3. Stores: create `ca.dryv.testpass` at CA$39 in App Store Connect (Non-Consumable) and Play Console (One-time product); finish the Paid Apps agreement, banking and tax forms in both.
4. RevenueCat: import both products, make entitlement `test_pass` with all of them, make the `default` offering with one Lifetime package. Create a Web Purchase Link for it with success page `https://dryv.ca/?paid=1`.
5. Function kit, from Cloud Shell in `~/driving-coach`:
   ```
   firebase functions:kits:install --package @revenuecat/firestore-revenuecat-purchases --project dryv-ca
   firebase deploy --only functions:revenuecat --project dryv-ca
   ```
   Instance ID `revenuecat`, location `northamerica-northeast2` (Toronto, next to Firestore), customers `customers`, events `revenuecat_events`, custom claims `ENABLED`, shared secret from RevenueCat (Project > Integrations > Firebase). Paste the function URL into that RevenueCat page.
6. Put the two public SDK keys (`appl_…`, `goog_…`) and the Web Purchase Link in `app/config.js`, merge, deploy.
7. Test with sandbox purchases (RevenueCat sandbox link, App Store sandbox tester, Play licence tester) before going live.

## Checks

- `cd app && npm test`: pass rules and price text (`test/pass.test.mjs`), translations.
- `cd tools/rules-test && npm install && npm test`: the counter can only go up by one; purchase records can't be read or written by the app.
- `node tools/pass-check/check.cjs`: browser check against a fake Firebase and a fake store (limits, offline counting, web checkout and return, refunds, app purchase, cancel).
