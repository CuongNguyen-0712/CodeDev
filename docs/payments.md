# Payments

Learners buy premium courses with VietQR (payOS) or a card (Stripe PaymentIntents with Stripe Elements). Both use the provider layer in `services/payments/`. Design: [the payment spec](superpowers/specs/2026-11-27-payos-payment-design.md) and [the checkout page spec](superpowers/specs/2026-11-28-checkout-page-design.md). This page is the runbook.

## Checkout page flow

- The course page has one button that opens `/checkout/<courseId>`. The page shows the order summary and a method picker (hidden when only one method is enabled). Opening the page or choosing a method calls no API.
- VietQR: the confirm button creates the order and the QR renders inline with a countdown. When it reaches zero the buyer can create a new code. The page polls the order and opens the order page when it completes.
- Card: the form uses Stripe Elements (three separate fields). `@stripe/stripe-js/pure` loads lazily, only when the card method is chosen. The PaymentIntent is created only when the buyer presses pay. A declined card keeps the same PaymentIntent, so the buyer can try another card without a new order. 3-D Secure runs through Stripe's own challenge.
- The checkout call answers one of four kinds: `redirect` (mock provider), `qr` (VietQR), `card` (PaymentIntent client secret) and `order` (nothing left to pay, go to `/orders/<orderId>`).
- Method switch: creating a checkout with one method cancels the buyer's open order of the other method for that course (payOS cancels the payment link, Stripe cancels the PaymentIntent) and closes it as cancelled. If the other provider cannot cancel it, the app syncs the order instead, so a payment that already arrived is not lost.
- Cancel: while the QR is shown (and on the order page of a pending gateway order) the buyer can press "Hủy giao dịch" and confirm. `POST /api/commerce/orders/<orderId>/cancel` cancels at the provider first, then closes the order as cancelled (event `<providerRef>:user:cancelled`). If the provider refuses because the money already arrived, the order is synced and comes back `completed`. If the provider is down the answer is 502 `PROVIDER_UNAVAILABLE` and the order stays pending. An order that is no longer pending is answered as it stands (cancelling twice is safe); a pending order whose payment is no longer pending answers 409 `ORDER_NOT_CANCELLABLE`. Any answer other than `cancelled` (paid, or flagged for refund after a partial transfer) opens the order page. After a cancel the panel takes a new idempotency key, so the next QR is a new order.
- Reprice: a reused open order whose price changed is cancelled at the provider and a fresh order is made at the new price. If that cancel fails and no payment arrived, checkout answers 409 `ORDER_CHANGED`; the panel drops its idempotency key and the buyer tries again.
- Errors show as a toast below `md` and as an inline alert from `md`.

Access is granted only from a verified webhook or from the provider's status API, never from return-URL parameters.

## Methods and providers per environment

| | production | staging (Vercel Preview) | local |
|---|---|---|---|
| `PAYMENT_METHODS` | `vietqr,card` | `vietqr` | `vietqr,card` |
| `PAYMENT_PROVIDER` | `payos` | `mock` | `mock`, or `payos` with its own channel |
| Stripe keys | `rk_live_` / `sk_live_`, only in Vercel Production | none | `sk_test_` / `rk_test_` in `.env.local` |
| `STRIPE_WEBHOOK_SECRET` | live endpoint `whsec_` | none | from `stripe listen` |

- `PAYMENT_PROVIDER` is one name, never a list. It picks the VietQR provider only; card always uses Stripe. `payos,stripe` matches nothing and turns VietQR off; `envCheck` reports it in production.
- `PAYMENT_METHODS` (comma list of `vietqr`, `card`; default `vietqr`) gates new checkouts only. Webhooks and the hourly reconcile follow each provider's keys, so old orders still settle after a method is turned off.
- The Stripe key mode must match the environment: production accepts only `_live_` keys, every other environment only `_test_` keys. A mismatch disables Stripe, and `lib/envCheck.mjs` reports it.
- `mock` is never enabled in production.
- Staging keeps `mock`. Vercel Preview URLs change per deploy and may sit behind Deployment Protection, so neither provider can reach a webhook there.
- Local payOS needs a public tunnel to receive webhooks. Without one, the order page still confirms payment through sync. Local Stripe: `stripe listen --forward-to localhost:3000/api/webhooks/payments/stripe`, then copy the `whsec_` it prints into `.env.local`. In PowerShell run `stripe.cmd listen --forward-to localhost:3000/api/webhooks/payments/stripe`, because PowerShell blocks `stripe.ps1`.
- The card form also needs `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` (`pk_test_` locally, `pk_live_` in Vercel Production). It is public and read at build time, so set it before the build.
- The course page is server-rendered from a `"use cache"` entry. After you change `PAYMENT_METHODS` it can show the previous methods for up to 5 minutes. A redeploy clears it.

## First-time setup

### payOS

1. Create a payment channel in the payOS dashboard and finish its verification.
2. Put `PAYOS_CLIENT_ID`, `PAYOS_API_KEY`, `PAYOS_CHECKSUM_KEY` in Vercel Production, which is where the app reads them. Also keep them in the local `.env.production`: the webhook script in step 4 runs on your machine and reads them from there. Local development uses its own channel in `.env.local`.
3. Set `PAYMENT_PROVIDER=payos` and `PAYMENT_METHODS=vietqr` in Vercel Production, then deploy.
4. Register the webhook:

   ```
   npm run payos:webhook -- --env .env.production --origin https://<domain>
   ```

   The script sends `<origin>/api/webhooks/payments/payos` to payOS and prints the HTTP status, `code` and `desc`. It exits non-zero unless `code` is `00`. It refuses an origin that is not https and never prints keys.

payOS has no sandbox. Every test is a real bank transfer.

### Stripe

1. Use a live Stripe account for an entity in a country Stripe supports (see below).
2. Create a restricted key (`rk_live_`) with exactly these permissions: PaymentIntents (write), Refunds (write). A secret key (`sk_live_`) also works. Put it in Vercel Production only. A missing permission shows as a Stripe 403: checkout answers 502 to the buyer, and a webhook that cannot read the PaymentIntent answers 5xx so Stripe retries.
3. In the Stripe Dashboard create a live webhook endpoint `https://<domain>/api/webhooks/payments/stripe` with exactly these 6 events:
   - `payment_intent.succeeded`
   - `payment_intent.payment_failed` (the app only logs it so declines show in the log; it does not change the order)
   - `payment_intent.canceled`
   - `charge.refunded`
   - `charge.dispute.created`
   - `refund.failed`
4. Copy the endpoint's `whsec_` value into `STRIPE_WEBHOOK_SECRET` in Vercel. Copy the live publishable key (`pk_live_`) into `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` in Vercel Production and redeploy: the card form needs it.
5. Test keys belong in `.env.local`, not `.env`, so they never reach production.

### Turning card on in production

Without `STRIPE_WEBHOOK_SECRET` the Stripe provider is fully off, webhook included. `envCheck` only warns ("card payments off") while `card` is not in `PAYMENT_METHODS`.

1. Create the live endpoint and set `STRIPE_WEBHOOK_SECRET` and `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` (steps above).
2. Add `card` to `PAYMENT_METHODS`.
3. Redeploy.
4. Run the real-card smoke test below. Problems that only show with live keys (key permissions, endpoint, events) appear for the first time here.

If `card` is in `PAYMENT_METHODS` but Stripe is not enabled, `envCheck` reports an error at start.

## Stripe availability and minimum amount

- Stripe does not open accounts for businesses based in Vietnam. Live card payments need a legal entity in a Stripe-supported country. Without one, card works only in test mode. With one, money settles abroad and the VND conversion costs a fee.
- VND has no decimal part in Stripe. The minimum charge is about 0.50 USD in the settlement currency. The app hides `card` for prices under 15,000 VND (`STRIPE_MIN_AMOUNT_VND`), so cheap courses can be bought with VietQR only. If you settle in a currency other than USD, the minimum differs and the constant needs a change.

## Smoke tests after a payments deploy

- payOS: buy a low-priced course with a real transfer. Check that the order page turns to paid and the entitlement exists. Then refund that order (below).
- Stripe, local: start `stripe listen` (`stripe.cmd listen ...` in PowerShell), then buy with a test card, check the order, refund it from the admin. Test cards (any future expiry, any CVC):
  - `4242 4242 4242 4242`: succeeds.
  - `4000 0027 6000 3184`: 3-D Secure challenge.
  - `4000 0000 0000 0002`: declined. The buyer stays on the form and can retry with another card on the same PaymentIntent.
- Stripe, first live run: buy with a real card, check the order, refund it.
- `GET /api/health` should show no payment or Inngest problem.

No automated test calls a real provider.

## "Refund needed" orders

An order ends as "refund needed" when money arrived that the app did not grant access for:

- `already_owned_refund_required`: the buyer already had the course. This includes paying twice by two methods.
- `underpaid_refund_required`: the buyer paid less than the price (payOS). A `paid` sync with more than the price grants access and only logs the overpayment; refund the extra by hand on request.

To refund, open the order in the admin (permission `order.refund`, recent sign-in required). Money orders are refundable when `completed`, or when they carry one of the two marks above and are not yet `refunded`.

**payOS and mock (by hand):**

1. Open the refund dialog in the admin. For payOS it shows the amount payOS received for the order (the app asks payOS when the dialog opens). The confirm button stays disabled until that amount is shown.
2. Transfer exactly that amount back to the buyer by bank transfer, outside the app. It can differ from the price (underpaid orders).
3. Back in the dialog enter the reason and the transfer reference. The reference is required.
4. On confirm the app checks payOS again. If nothing was received it answers 409 `NOTHING_RECEIVED`.
5. In one transaction the payment and order become `refunded`, the entitlement is revoked and the audit log records the reason, the reference and the refunded amount.

**Stripe (through the API):**

1. Enter the reason. No reference is needed.
2. The app calls the Refunds API. If Stripe is unreachable the answer is 502 and nothing changes.
3. `succeeded`: the order is marked refunded and access is revoked at once.
4. `pending` or `requires_action`: the audit log records "refund requested" and the answer is `{ "status": "pending" }`. Access stays until the `charge.refunded` webhook arrives and completes the refund.
5. `failed` or `canceled`: 502 `REFUND_FAILED`, nothing changes.
6. A later `refund.failed` event is only logged as a warning (`[payments] stripe refund.failed <refund id> pi <payment intent>`). The buyer still has access and the order stays `completed`. Re-run the refund in the Stripe Dashboard.

Refund errors:

| Status | Code | Meaning |
|---|---|---|
| 422 | `TRANSFER_REFERENCE_REQUIRED` | payOS or mock refund without a reference |
| 409 | `NOTHING_RECEIVED` | payOS reports no money paid |
| 409 | `ORDER_NOT_REFUNDABLE` | order is not in a refundable state |
| 409 | `ORDER_CHANGED` | the order changed while the refund was running; reload and retry |
| 502 | `PROVIDER_UNAVAILABLE` | the provider could not be reached |
| 502 | `REFUND_FAILED` | Stripe refused or failed the refund |

Partial refunds are not supported. A partial `charge.refunded` event is ignored and logged.

## Monthly reconciliation

The app can miss a payment only if a provider records one wrongly. Check by hand once a month:

- payOS: compare the bank statement with the payOS orders for the month.
- Stripe: compare the Stripe Dashboard payments with the Stripe orders in the admin.

Webhook loss is covered separately: the order page syncs with the provider when it opens, and the `sweeper` job runs `payment-reconcile` at the top of every hour. It checks pending payments created in the last 7 days. One failing payment does not stop the others. If Inngest is off in production, only webhooks and the order-page sync remain, and `envCheck` reports it.

## Provider outage and payOS quota

- If a provider cannot be reached or refuses a checkout (including payOS running out of its plan quota), checkout answers 502 `PROVIDER_UNAVAILABLE` and the order is closed. The buyer can try again.
- To hide a method while the provider is down, remove it from `PAYMENT_METHODS` and redeploy. Old orders still settle. To switch a provider off completely, do it in this order. Unsetting its variables (`PAYOS_*` or `STRIPE_WEBHOOK_SECRET`) also stops its webhooks, sync, hourly reconcile and refunds, so a payment still in flight would be lost.
  1. Remove the method from `PAYMENT_METHODS` and redeploy. New checkouts stop.
  2. Wait until no order of that provider is pending (at least 1 hour, the order lifetime plus one reconcile run). Check `/admin/orders` and settle every row marked refund needed.
  3. Only then remove the keys.
- If neither method is available, checkout answers 503 `PAYMENTS_DISABLED`.
- Neon Free suspends an idle database, so a webhook can answer 5xx. Stripe retries for up to 3 days. For payOS the order-page sync and the hourly reconcile cover it.

## Key rotation

- payOS: roll the three keys in the dashboard and in Vercel together, redeploy, then run `npm run payos:webhook` again.
- Stripe API key: create the new key, replace `STRIPE_SECRET_KEY` in Vercel, redeploy, revoke the old key.
- Stripe webhook secret: when you roll the secret in the Dashboard, Stripe signs with both the old and the new secret (two `v1` values) for up to 7 days. The app accepts a request when at least one `v1` matches. Set the new `whsec_` in Vercel and redeploy inside that window.
- Never put live keys in `.env.local` or in any file that is committed.

## Disputes

When a card dispute opens (`charge.dispute.created`) the app revokes the entitlement. It does nothing when the dispute ends. If you win, grant access again by hand (admin entitlements). Stripe charges the dispute fee.
