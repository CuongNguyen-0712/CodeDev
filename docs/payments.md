# Payments

Learners buy premium courses with VietQR (payOS) or a card (Stripe Checkout). Both use the provider layer in `services/payments/`. Design: [the spec](superpowers/specs/2026-11-27-payos-payment-design.md). This page is the runbook.

Access is granted only from a verified webhook or from the provider's status API, never from return-URL parameters.

## Methods and providers per environment

| | production | staging (Vercel Preview) | local |
|---|---|---|---|
| `PAYMENT_METHODS` | `vietqr` | `vietqr` | `vietqr,card` |
| `PAYMENT_PROVIDER` | `payos` | `mock` | `mock`, or `payos` with its own channel |
| Stripe keys | `rk_live_` / `sk_live_`, only in Vercel Production | none | `sk_test_` / `rk_test_` in `.env.local` |
| `STRIPE_WEBHOOK_SECRET` | not set yet (card off) | none | from `stripe listen` |

- `PAYMENT_METHODS` (comma list of `vietqr`, `card`; default `vietqr`) gates new checkouts only. Webhooks and the hourly reconcile follow each provider's keys, so old orders still settle after a method is turned off.
- The Stripe key mode must match the environment: production accepts only `_live_` keys, every other environment only `_test_` keys. A mismatch disables Stripe, and `lib/envCheck.mjs` reports it.
- `mock` is never enabled in production.
- Staging keeps `mock`. Vercel Preview URLs change per deploy and may sit behind Deployment Protection, so neither provider can reach a webhook there.
- Local payOS needs a public tunnel to receive webhooks. Without one, the order page still confirms payment through sync. Local Stripe: `stripe listen --forward-to localhost:3000/api/webhooks/payments/stripe`, then copy the `whsec_` it prints into `.env.local`.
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
2. Create a restricted key (`rk_live_`) with exactly these permissions: Checkout Sessions (write), PaymentIntents (read), Refunds (write). A secret key (`sk_live_`) also works. Put it in Vercel Production only. A missing permission shows as a Stripe 403: checkout answers 502 to the buyer, and a webhook that cannot read the PaymentIntent answers 5xx so Stripe retries.
3. In the Stripe Dashboard create a live webhook endpoint `https://<domain>/api/webhooks/payments/stripe` with exactly these 7 events:
   - `checkout.session.completed`
   - `checkout.session.async_payment_succeeded`
   - `checkout.session.async_payment_failed`
   - `checkout.session.expired`
   - `charge.refunded`
   - `charge.dispute.created`
   - `refund.failed`
4. Copy the endpoint's `whsec_` value into `STRIPE_WEBHOOK_SECRET` in Vercel.
5. Test keys belong in `.env.local`, not `.env`, so they never reach production.

### Turning card on in production later

Until then production ships `PAYMENT_METHODS=vietqr` and no `STRIPE_WEBHOOK_SECRET`. Without the secret the Stripe provider is fully off, webhook included. `envCheck` only warns ("card payments off") while `card` is not in `PAYMENT_METHODS`.

1. Create the live endpoint and set `STRIPE_WEBHOOK_SECRET` (steps above).
2. Add `card` to `PAYMENT_METHODS`.
3. Redeploy.
4. Run the real-card smoke test below. Problems that only show with live keys (key permissions, endpoint, events) appear for the first time here.

If `card` is in `PAYMENT_METHODS` but Stripe is not enabled, `envCheck` reports an error at start.

## Stripe availability and minimum amount

- Stripe does not open accounts for businesses based in Vietnam. Live card payments need a legal entity in a Stripe-supported country. Without one, card works only in test mode. With one, money settles abroad and the VND conversion costs a fee.
- VND has no decimal part in Stripe. The minimum charge is about 0.50 USD in the settlement currency. The app hides `card` for prices under 15,000 VND (`STRIPE_MIN_AMOUNT_VND`), so cheap courses can be bought with VietQR only. If you settle in a currency other than USD, the minimum differs and the constant needs a change.

## Smoke tests after a payments deploy

- payOS: buy a low-priced course with a real transfer. Check that the order page turns to paid and the entitlement exists. Then refund that order (below).
- Stripe, local: start `stripe listen`, buy with test card `4242 4242 4242 4242`, check the order, refund it from the admin.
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
