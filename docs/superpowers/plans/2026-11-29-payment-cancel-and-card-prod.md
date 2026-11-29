# Payment cancel and card on production — Implementation Plan

**Goal:** (1) The buyer can cancel a pending transaction: the VietQR panel after "Tạo mã QR" and the order page of a pending gateway order get a "Hủy giao dịch" action. (2) Card (Stripe) payments work on production.

**Builds on:** `2026-11-27-payos-payment.md`, `2026-11-28-checkout-page.md`, runbook `docs/payments.md`.

**Branch:** `feat/payment-cancel` from `develop`.

## Findings (2026-11-29)

- Provider cancel already exists: `payosProvider.cancel(paymentLinkId)`, `stripeProvider.cancel(piId)`. `commerceService.cancelOtherMethodOrders` and `closeOutdated` use it on method switch and reprice. No buyer-facing route or button calls it.
- After "Tạo mã QR" the panel (`components/commerce/checkout/vietqrPanel.jsx`) only offers "open payOS" and, at expiry, "Tạo mã mới". The buyer cannot abandon the order; it stays `pending` for `ORDER_TTL_MINUTES` (30).
- `.env.production` has `PAYMENT_PROVIDER=payos,stripe`. `getCheckoutProvider` looks the value up as one name, so it resolves to nothing and **VietQR is off** wherever this value is used. Card never reads `PAYMENT_PROVIDER` (it is hardwired to Stripe). `lib/envCheck.mjs` does not flag the bad value.
- `.env.production` has `PAYMENT_METHODS=vietqr,card`, `STRIPE_SECRET_KEY=rk_live_…`, `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY=pk_live_…`, but **no `STRIPE_WEBHOOK_SECRET`**. `stripeProvider.isEnabled()` needs it, so card is off and `envCheck` reports an error.
- `docs/payments.md` still says production ships `vietqr` only.
- Vercel Production env was not checked; it may differ from the local `.env.production`.

## Global Constraints

- Invariant: received money ends as access granted or an order flagged for refund; nothing grants twice. A cancel never closes an order whose money already arrived.
- Cancel at the provider first. If the provider refuses (already paid, or down), sync the order instead of closing it (same rule as method switch).
- No DB migration. Reuse `commerceDb` queries; add one read query if needed.
- Every UI string in `messages/en/*.json` and `messages/vi/*.json`.
- UI tasks follow `ui-consistency:adjusting` → `implementing` → `verifying`.
- Never put live keys in committed files or `.env.local`.

## Review Focus

1. Cancel races a payment: the provider refuses the cancel → order is synced, ends `completed` if paid, never `cancelled`.
2. A webhook `payment.succeeded` arrives after a successful cancel → existing `applyPaymentEvent` path flags refund, no grant lost.
3. Another user's order id → 404. Non-pending order → 409 `ORDER_NOT_CANCELLABLE`.
4. Double click on "Hủy giao dịch" → one API call.
5. After cancel the panel returns to "Tạo mã QR" with a new idempotency key (the cancelled order is not replayed).

---

## Task 1: Service — cancel one order

**Files:** `services/commerce.service.js`, `db/commerce.db.js`, tests.

- Extract the per-row body of `cancelOtherMethodOrders` into `closeOpenPayment(row, source)`: provider cancel → `applyPaymentEvent(payment.cancelled, eventId "<ref>:<source>:cancelled")`, else `syncPayment(row)`. `cancelOtherMethodOrders` calls it with `"switch"`.
- Add `commerceDb.getOpenPayment({ userId, orderId })`: latest payment of a `pending` gateway order of that user (same columns as `listOpenOrdersForSwitch`).
- Add `commerceService.cancelOrder({ userId, orderId })`:
  - no row and order not found → 404; order exists but not pending → 409 `ORDER_NOT_CANCELLABLE`.
  - row without `provider_ref` → sync only (a checkout may still be attaching), answer 409 `ORDER_NOT_CANCELLABLE`.
  - else `closeOpenPayment(row, "user")`; return `getOrder`.
- Tests: cancel success (payOS mock adapter, Stripe mock adapter), provider refuses → synced, foreign order 404, completed order 409, idempotent second cancel.

## Task 2: Route

**Files:** `app/api/commerce/orders/[id]/cancel/route.js` (new).

- `POST`, `apiRoute` with `csrf: true`, `limiter: rateLimiters.commerce`, same `ORDER_ID` check as the GET route.

## Task 3: UI — "Hủy giao dịch"

**Files:** `components/commerce/checkout/vietqrPanel.jsx`, `components/commerce/orderStatusPage.jsx`, `hooks` (a `useCancelOrder` mutation next to `useCheckout`), `messages/{en,vi}/commerce.json`.

- VietQR panel, QR shown and not expired: secondary "Hủy giao dịch" button beside "open payOS". Confirm with the house `AlertDialog` ("Hủy mã QR này? Nếu bạn đã chuyển khoản, đơn sẽ được xác nhận tự động.").
- On success: `setResult(null)`, drop the idempotency key, invalidate the order query, toast "Đã hủy giao dịch".
- On 409 with the order now `completed`: go to `/orders/<id>`.
- Order page: same action for a `pending` gateway order.
- Card panel: out of scope (a declined card already keeps the same PaymentIntent; switching method cancels it).

## Task 4: Card on production (config, mostly manual)

**Code:** `lib/envCheck.mjs` — error when `PAYMENT_PROVIDER` is set and is not one of `mock`, `payos`, `stripe`; error when `vietqr` is enabled and `PAYMENT_PROVIDER` is not `payos` in production.

**Manual steps (owner, in this order):**

1. Vercel Production: set `PAYMENT_PROVIDER=payos` (one value; card does not use it). Fix the local `.env.production` the same way.
2. Stripe Dashboard (live): create the webhook endpoint `https://<domain>/api/webhooks/payments/stripe` with the 6 events in `docs/payments.md`.
3. Vercel Production: set `STRIPE_WEBHOOK_SECRET` (the endpoint's `whsec_`). Check `STRIPE_SECRET_KEY` is the `rk_live_` key with PaymentIntents + Refunds write, and `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` is `pk_live_`.
4. Keep `PAYMENT_METHODS=vietqr,card`. Redeploy (the publishable key is read at build).
5. `GET /api/health`: no payment error. Run the live smoke test: one real card purchase, check the order, refund it from the admin.

Reminder: Stripe does not open accounts for Vietnam entities; the live account must belong to a supported-country entity.

## Task 5: Docs and verification

- `docs/payments.md`: production row → `PAYMENT_METHODS=vietqr,card`, `STRIPE_WEBHOOK_SECRET` set; add "Cancel a transaction" under Checkout page flow; add `ORDER_NOT_CANCELLABLE` to the error table.
- Run the commerce tests and lint on changed files; check the panel in the browser (light, dark, mobile).
