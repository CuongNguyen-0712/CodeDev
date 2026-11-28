# Checkout Page Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the two direct-payment buttons with one "Thanh toán" button that opens an in-app checkout page (VietQR with an inline QR, or a Stripe Elements card form), create orders only on the final click, cancel the other method's open order on switch, and make purchase errors readable (toast on mobile, solid alert with a red retry button elsewhere).

**Architecture:** Stripe moves from hosted Checkout Session to a PaymentIntent confirmed in the browser with split card Elements; payOS additionally returns its QR string. `commerceService.checkout` returns a typed result (`redirect` | `qr` | `card` | `order`) and cancels other-provider open orders first. A new page `app/[locale]/checkout/[courseId]` renders layout A (two columns, `lg`+) / B (one column below `lg`); `PurchaseProblem` becomes a shared responsive component.

**Tech Stack:** Next.js App Router, React Query, next-intl, Sonner (via `notify`), `qrcode` (installed), `@stripe/stripe-js` + `@stripe/react-stripe-js` (new), vitest.

**Spec:** `docs/superpowers/specs/2026-11-28-checkout-page-design.md` (builds on `docs/superpowers/specs/2026-11-27-payos-payment-design.md`).

**Branch:** new branch `feat/checkout-page` from `develop` (`be9b95a6`), in a worktree.

## Global Constraints

- Card number, expiry and CVC only ever live in Stripe iframes; never in app DOM inputs, requests, logs or DB.
- No order or provider transaction is created by opening the page or choosing a method; only by "Tạo mã QR" / "Thanh toán".
- Invariant from the payment spec: received money ends as access granted or an order flagged for refund; nothing grants twice.
- No DB migration; do not edit `db/functions/*.sql` or `db/schema.sql`.
- Only new dependencies: `@stripe/stripe-js`, `@stripe/react-stripe-js`. Stripe.js loads lazily, only on the checkout page, with `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`.
- Breakpoints: two-column layout from `lg` (1024px); toast below `md` (768px, `useIsMobile()` in `hooks/use-mobile.js`).
- Retry button in the alert: solid red, white text, contrast ≥ 4.5:1 in light and dark (dark measured: `#dc2626` passes).
- Every UI string in both `messages/en/*.json` and `messages/vi/*.json`.
- Stripe calls keep `fetch` + `AbortSignal.timeout(10_000)` + `Idempotency-Key` on POST, no `Stripe-Version`.
- UI tasks follow `ui-consistency:finding-patterns` → `implementing` → `verifying`.
- Integration tests use the shared local PostgreSQL; prefix test data `PAY_`.
- Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. A card attempt is declined, then the buyer retries with another card: same order, same PaymentIntent, no second order. Test in Task 5.
2. The price changes between page load and click: no `confirmCardPayment` call, "Giá đã thay đổi" shown, price refetched. Test in Task 5.
3. The buyer double-clicks "Thanh toán" / "Tạo mã QR": exactly one API call. Tests in Tasks 4 and 5.
4. The QR countdown reaches zero while the page is open: "Tạo mã mới" appears and uses a new idempotency key; the old order is not reused. Test in Task 4.
5. Switching VietQR → card → VietQR leaves at most one pending order. Test in Task 2.

---

## File Structure

| File | Responsibility |
|---|---|
| `services/payments/stripe.js` | PaymentIntent create/status/refund/cancel, new webhook mapping |
| `services/payments/payos.js` | return `qrCode`/`description`; `cancel` |
| `services/commerce.service.js`, `db/commerce.db.js` | typed checkout result; cancel other-method orders |
| `components/commerce/purchaseProblem.jsx` (new) | shared error UI: toast below `md`, alert from `md` |
| `components/commerce/purchaseActions.jsx` | one "Thanh toán" link; uses `purchaseProblem` |
| `app/[locale]/checkout/[courseId]/page.jsx` (new) | route shell |
| `components/commerce/checkout/checkoutPage.jsx` (new) | layout A/B, method picker, summary, errors |
| `components/commerce/checkout/vietqrPanel.jsx` (new) | "Tạo mã QR", QR, countdown, waiting/poll |
| `components/commerce/checkout/cardPanel.jsx` (new) | Stripe Elements form, price check, confirm |
| `docs/payments.md` | Stripe events and key permissions |

---

### Task 1: Provider adapters (Stripe PaymentIntent, payOS QR and cancel)

**Files:**
- Modify: `services/payments/stripe.js`, `services/payments/payos.js`
- Test: `__tests__/payments/stripe.test.js`, `__tests__/payments/payos.test.js`

**Interfaces:**
- Produces:
  - `stripeProvider.createCheckout({ orderId, paymentId, amountMinor, currency, courseTitle }) -> Promise<{ providerRef: string, checkoutUrl: null, clientSecret: string, status: string }>` (`status` = PaymentIntent status).
  - `stripeProvider.fetchStatus(piId) -> { state, amountPaid }`; `stripeProvider.refund({ providerRef, orderId }) -> { id, status, amount }`; `stripeProvider.cancel(piId) -> Promise<void>`.
  - `payosProvider.createCheckout(...) -> { providerRef, checkoutUrl, qrCode: string, description: string }`; `payosProvider.cancel(paymentLinkId) -> Promise<void>`.
  - `cancel` throws `Error("<provider> cancel <http status> <code>")` on any failure (including "already paid").

- [ ] **Step 1: Failing Stripe tests**

```js
it("creates a PaymentIntent", async () => {
  // fetch -> 200 { id: "pi_1", client_secret: "pi_1_secret_x", status: "requires_payment_method" }
  const out = await stripeProvider.createCheckout({ orderId, paymentId, amountMinor: 249000, currency: "VND", courseTitle: "Postgres" });
  expect(out).toEqual({ providerRef: "pi_1", checkoutUrl: null, clientSecret: "pi_1_secret_x", status: "requires_payment_method" });
  const [url, init] = fetch.mock.calls[0];
  expect(url).toBe("https://api.stripe.com/v1/payment_intents");
  expect(init.headers["Idempotency-Key"]).toBe(`checkout:${paymentId}`);
  const form = new URLSearchParams(init.body);
  expect(form.get("amount")).toBe("249000");
  expect(form.get("currency")).toBe("vnd");
  expect(form.get("payment_method_types[0]")).toBe("card");
  expect(form.get("metadata[paymentId]")).toBe(paymentId);
  expect(form.get("metadata[orderId]")).toBe(orderId);
  expect(form.has("expires_at")).toBe(false);
});
it("maps payment_intent.succeeded", …);       // { type: "payment.succeeded", eventId: evt id, providerRef: "pi_1", paymentId: metadata.paymentId, amountMinor: amount_received, currency: "VND" }
it("returns null for payment_intent.payment_failed and logs the id", …);
it("maps payment_intent.canceled to payment.cancelled", …);
it("returns null with a warning for a PaymentIntent without metadata.paymentId", …);
it("returns null for checkout.session.* events (no longer subscribed)", …);
it("keeps charge.refunded, charge.dispute.created and refund.failed behaviour", …); // existing tests stay green
it("fetchStatus reads /payment_intents/{id}: succeeded->paid(amount_received), canceled->closed(0), others->pending", …);
it("refund posts payment_intent=providerRef without reading a session", …);
it("cancel posts /payment_intents/{id}/cancel with Idempotency-Key cancel:<id> and throws on 4xx", …);
```

- [ ] **Step 2: Failing payOS tests:** `createCheckout` returns `qrCode` and `description` from the response `data` (and throws if `qrCode` is not a non-empty string); `cancel("pl_1")` posts `/v2/payment-requests/pl_1/cancel` with `{ cancellationReason: "Customer switched payment method" }` and throws on HTTP error or `code !== "00"`.
- [ ] **Step 3: Run** `npx vitest run __tests__/payments/stripe.test.js __tests__/payments/payos.test.js` — FAIL.
- [ ] **Step 4: Implement** per spec 6.4 and the Interfaces block. Remove the `checkout.session.*` mapping and the session reads.
- [ ] **Step 5: Run** — PASS. Also `npx vitest run __tests__/payments` (integration tests that build Stripe session events must be updated to `payment_intent.succeeded` in this task). Commit `feat(payments): Stripe PaymentIntents and payOS QR/cancel`.

---

### Task 2: Typed checkout result and cancel-on-switch

**Files:**
- Modify: `services/commerce.service.js`, `db/commerce.db.js`
- Test: `__tests__/payments/payments.integration.test.js`

**Interfaces:**
- Consumes: Task 1 `createCheckout` results and `cancel`.
- Produces:
  - `commerceService.checkout({ userId, courseId, idempotencyKey, method }) ->` one of
    - `{ orderId, kind: "redirect", checkoutUrl, amountMinor, currency }` (mock; or payOS reused order)
    - `{ orderId, kind: "qr", qrCode, checkoutUrl, description, expiresAt, amountMinor, currency }` (payOS new)
    - `{ orderId, kind: "card", clientSecret, amountMinor, currency }` (Stripe)
    - `{ orderId, kind: "order" }` (Stripe PaymentIntent already `succeeded` or `canceled`)
  - `commerceDb.listOpenOrdersForSwitch({ userId, courseId, excludeProvider }) -> rows { payment_id, provider, provider_ref, currency, amount_minor }` — the user's gateway orders for that course whose latest payment is `pending` and provider ≠ `excludeProvider`.
  - `commerceService.cancelOtherMethodOrders({ userId, courseId, provider }) -> Promise<{ cancelled, synced, failed }>` (exported for tests).

- [ ] **Step 1: Failing integration tests**

```js
it("card checkout returns kind card with clientSecret and amount, and stores no checkout_url", …);
it("repeating card checkout with the same key returns the same clientSecret (Stripe idempotency)", …);
it("card checkout whose PaymentIntent is already succeeded returns kind order", …);
it("payOS checkout returns kind qr with qrCode, description, expiresAt", …);
it("reusing a pending payOS order returns kind redirect with the payOS url", …);
it("mock checkout returns kind redirect to /checkout/mock/<orderId>", …);
it("switching VietQR -> card cancels the payOS link and closes the old order", …);      // payOS cancel called; old order cancelled; event id "<ref>:switch:cancelled"
it("switch when the old link was already paid grants access and the new checkout is 409 ALREADY_OWNED", …); // cancel throws, fetchStatus PAID
it("switch when the provider is down still creates the new order", …);                    // cancel throws, fetchStatus throws
it("VietQR -> card -> VietQR leaves at most one pending order", …);                        // Review Focus 5
```

- [ ] **Step 2: Run** `npx vitest run __tests__/payments/payments.integration.test.js` — FAIL.
- [ ] **Step 3: Implement.** `checkout` calls `cancelOtherMethodOrders` before `createMoneyOrder`. When `checkout_url` exists → `redirect`. Otherwise call `createCheckout`; Stripe result with `status` `succeeded`/`canceled` → `order` (and do not attach a client secret). `expiresAt` = the order's `expires_at` (ISO). Cancel flow per spec 6.2b: `provider.cancel` → on success (or provider without `cancel`) `applyPaymentEvent` `payment.cancelled` with `eventId = "<provider_ref>:switch:cancelled"`; on throw → `syncPayment(row)` inside try/catch (log ids + error name only). Update `app/api/commerce/checkout/route.js` only if it shapes the response.
- [ ] **Step 4: Run** — PASS; `npx vitest run __tests__/payments __tests__/premium`. Commit `feat(payments): typed checkout result and cancel on method switch`.

---

### Task 3: Shared purchase error UI and the single "Thanh toán" button

**Files:**
- Create: `components/commerce/purchaseProblem.jsx`
- Modify: `components/commerce/purchaseActions.jsx`, `app/globals.css` (only if a new token is needed), `messages/{en,vi}/commerce.json`
- Test: `__tests__/payments/purchaseProblem.test.jsx` (new), `__tests__/payments/purchaseActions.test.jsx`

**Interfaces:**
- Produces: `<PurchaseProblem problem={{ code, title, message }} action={{ label, onClick, href? } | null} onDismiss />` — below `md` it renders nothing and fires `notify(500, title, { description: message, id: "purchase-problem", callback: action?.onClick, actionLabel: action?.label })` once per new problem; from `md` it renders the alert. Plus `actionFor(code, handlers, t) -> { label, onClick } | null` mapping: `ALREADY_OWNED` → "Vào học", `OFFER_UNAVAILABLE`/`COURSE_UNAVAILABLE` → "Tải lại giá", `IDEMPOTENCY_CONFLICT` → "Xem đơn hàng", `RATE_LIMITED` → null, other → "Thử lại".

- [ ] **Step 1:** Run `ui-consistency:finding-patterns` on `purchaseActions.jsx` and `components/ui/alert.jsx`.
- [ ] **Step 2: Failing tests:** desktop (mock `useIsMobile` false) renders `role="alert"` with the title, message and one action button whose class includes the solid destructive style; mobile (true) renders no alert and calls `notify` with `id: "purchase-problem"` and the mapped `actionLabel`; each code maps to its label; the course page shows one link "Thanh toán" to `/checkout/<courseId>` when `money.methods` is non-empty, and none when empty; the old method buttons are gone.
- [ ] **Step 3: Run** `npx vitest run __tests__/payments/purchaseProblem.test.jsx __tests__/payments/purchaseActions.test.jsx` — FAIL.
- [ ] **Step 4: Implement.** Alert: own full-width row (`basis-full`, no `max-w-xl`), solid `bg-destructive-soft`, `border-destructive`, secondary text with ≥ 4.5:1 contrast (measure; add a token in `globals.css` only if no existing one passes), retry as solid red button with white text. Remove `startCheckout`, the method buttons and their tests; keep redeem, enrol and load/entitlement errors on the new component.
- [ ] **Step 5: Run** — PASS; `npx vitest run __tests__/i18n`. Commit `feat(commerce): readable purchase errors and one checkout button`.

---

### Task 4: Checkout page, method picker, VietQR panel

**Files:**
- Create: `app/[locale]/checkout/[courseId]/page.jsx`, `components/commerce/checkout/checkoutPage.jsx`, `components/commerce/checkout/vietqrPanel.jsx`
- Modify: `mutations/premium.mutation.js` (checkout result typing only if needed), `messages/{en,vi}/commerce.json`
- Test: `__tests__/payments/checkoutPage.test.jsx` (new)

**Interfaces:**
- Consumes: Task 2 result kinds; Task 3 `PurchaseProblem`, `actionFor`; `useCourseDetails(courseId)`; `useCheckout()`; order polling + `useSyncOrder` as used in `components/commerce/orderStatusPage.jsx`.
- Produces: `CheckoutPage({ courseId })` rendering a method slot that Task 5 fills: `<CardPanel course money onProblem />` (placeholder "card unavailable" until Task 5).

- [ ] **Step 1:** `ui-consistency:finding-patterns` on the course page and `orderStatusPage.jsx`; follow the mock page's route shell (`PageMessages`, `instant = false`, `robots: noindex`).
- [ ] **Step 2: Failing tests:**

```js
it("opening the page and choosing a method calls no API", …);
it("one method: picker hidden and that method preselected", …);
it("owned course shows 'Vào học' and no form; no methods shows 'chưa mở thanh toán'", …);
it("Tạo mã QR: one call even on double click; renders the QR image with an accessible label, amount, description and countdown", …); // Review Focus 3
it("countdown at zero shows 'Tạo mã mới', which calls checkout with a new idempotency key", …);           // Review Focus 4
it("kind redirect from payOS shows 'Mã QR đã tạo trước đó' and 'Mở trang payOS', no countdown", …);
it("kind redirect from mock navigates to the mock page; kind order navigates to /orders/<id>", …);
it("polls the order while waiting and navigates to /orders/<id> when it completes", …);
it("PAYMENTS_DISABLED shows the note in the method block and hides the confirm button", …);
it("layout: summary column renders beside the form from lg, above it below lg", …); // class-level assertion
```

- [ ] **Step 3: Run** `npx vitest run __tests__/payments/checkoutPage.test.jsx` — FAIL.
- [ ] **Step 4: Implement** per spec 5 and 6.1/6.2/6.5. QR via `qrcode` `toDataURL` in an `<img alt>`. Idempotency key per method in a ref; reset on `IDEMPOTENCY_CONFLICT`, `PROVIDER_UNAVAILABLE` and "Tạo mã mới". Sync while waiting reuses the order page's capped (≤ 6) sync logic — extract it into a small hook if it is not already one, and use that hook in both places.
- [ ] **Step 5: Run** — PASS; `npx vitest run __tests__/payments __tests__/i18n`. Commit `feat(commerce): checkout page with VietQR`.

---

### Task 5: Card form with Stripe Elements

**Files:**
- Create: `components/commerce/checkout/cardPanel.jsx`
- Modify: `package.json` (`@stripe/stripe-js`, `@stripe/react-stripe-js`), `components/commerce/checkout/checkoutPage.jsx`, `messages/{en,vi}/commerce.json`
- Test: `__tests__/payments/cardPanel.test.jsx` (new; mock `@stripe/react-stripe-js` and `@stripe/stripe-js`)

**Interfaces:**
- Consumes: Task 2 `kind: "card"` result; Task 3 `PurchaseProblem`.

- [ ] **Step 1: Failing tests:**

```js
it("does not load Stripe.js until the card method is shown", …);
it("button disabled until number, expiry and CVC all report complete", …);
it("click: one checkout call, then confirmCardPayment(clientSecret, { payment_method: { card } }), then /orders/<id>", …); // Review Focus 3
it("declined card shows the error and a second attempt reuses the same idempotency key and clientSecret", …);      // Review Focus 1
it("price in the response differs from the displayed one: no confirmCardPayment, shows 'Giá đã thay đổi', refetches details", …); // Review Focus 2
it("missing publishable key or Stripe.js load failure shows 'Thanh toán thẻ đang không khả dụng' and keeps VietQR usable", …);
it("kind order navigates to /orders/<id> without confirming", …);
```

- [ ] **Step 2: Run** `npx vitest run __tests__/payments/cardPanel.test.jsx` — FAIL.
- [ ] **Step 3: Implement** per spec 6.3: `loadStripe` lazily in the panel, `<Elements options={{ appearance, locale }}>`, `CardNumberElement`/`CardExpiryElement`/`CardCvcElement` with labels "Số thẻ", "Hết hạn", "CVC", note "Số thẻ do Stripe xử lý, CodeDev không lưu", button "Thanh toán {price}". `appearance` from app tokens for light/dark.
- [ ] **Step 4: Run** — PASS; `npm run lint` on touched files. Commit `feat(commerce): card form with Stripe Elements`.

---

### Task 6: Docs and end-to-end check

**Files:**
- Modify: `docs/payments.md`, `docs/superpowers/specs/2026-11-27-payos-payment-design.md` (one line pointing 6.3 to the new spec)

- [ ] **Step 1:** `docs/payments.md`: Stripe endpoint events now `payment_intent.succeeded`, `payment_intent.payment_failed`, `payment_intent.canceled`, `charge.refunded`, `charge.dispute.created`, `refund.failed`; restricted key permissions PaymentIntents (write), Refunds (write); `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` now required for card; local listener command `stripe.cmd listen --forward-to localhost:3000/api/webhooks/payments/stripe` (PowerShell blocks `stripe.ps1`); test cards `4242 4242 4242 4242` and 3-D Secure `4000 0027 6000 3184`.
- [ ] **Step 2: Full verification:** `npx vitest run` (full suite) green; `npm run lint` no new problems; `npm run build` succeeds.
- [ ] **Step 3: Browser check** (`ui-consistency:verifying`), local with `PAYMENT_METHODS=vietqr,card`, `PAYMENT_PROVIDER=mock` and Stripe test keys + listener: course page → one button → checkout page; VietQR mock path; card `4242…` → order completed; 3-D Secure card; declined card `4000 0000 0000 0002` then success; switch method cancels the old order; widths 1280 / 768 / 375, light and dark; alert from `md`, toast below `md`.
- [ ] **Step 4:** Commit `docs(payments): checkout page, PaymentIntent events`.
