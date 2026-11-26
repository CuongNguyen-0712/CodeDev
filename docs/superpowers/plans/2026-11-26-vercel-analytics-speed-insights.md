# Vercel Web Analytics và Speed Insights Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Bật Vercel Web Analytics và Speed Insights cho trang learner, không để URL chứa bí mật rời trình duyệt.

**Architecture:** Hàm thuần `scrubAnalyticsUrl` trong `lib/` lọc URL; client component `VercelInsights` render hai component của Vercel với `beforeSend` dùng hàm đó; `app/[locale]/layout.jsx` render component chỉ khi `process.env.VERCEL` có giá trị.

**Tech Stack:** Next.js 16 App Router, `@vercel/analytics@^2.0.1` (`/next`), `@vercel/speed-insights@^2.1.0` (`/next`), Vitest.

**Spec:** `docs/superpowers/specs/2026-11-26-vercel-analytics-speed-insights-design.md`

## Global Constraints

- Chỉ trang learner (`app/[locale]`); không gắn ở `components/layouts/appDocument.jsx`, `/admin`, `/studio`.
- Query bị xóa: `token`, `secret`, `code`, `email`; xóa luôn hash.
- Không tải script khi không chạy trên Vercel (`process.env.VERCEL` rỗng).
- Không custom event (`track()`).
- `sampleRate` của Speed Insights để mặc định.
- Hai package đã có trong `package.json`; không thêm dependency.
- Working tree có thay đổi chưa commit của việc khác (i18n, `attachDatabasePool` trong `lib/db.js` và `docs/environments.md`). Mỗi commit chỉ stage file của task. Trước Task 2, thay đổi `attachDatabasePool` phải được commit riêng (hoặc người dùng quyết định khác), để `docs/environments.md` chỉ còn đoạn analytics khi commit Task 2.

## Review Focus

- Tên query khác hoa thường (`?Token=x`, `?EMAIL=a`): vẫn bị xóa (so sánh không phân biệt hoa thường). Test ở Task 1.
- Query lặp (`?token=a&token=b`): xóa hết mọi lần xuất hiện. Test ở Task 1.
- Bí mật trong hash (`#token=x`): hash bị xóa. Test ở Task 1.
- URL không parse được: trả `null` để không gửi event, thay vì gửi URL gốc. Test ở Task 1.
- Query vô hại (`mode`, `provider`, `page`) và path có locale (`/vi/auth/verify-email`): giữ nguyên, đúng thứ tự. Test ở Task 1.

---

### Task 1: `scrubAnalyticsUrl`

**Files:**
- Create: `lib/analyticsUrl.js`
- Test: `__tests__/setup/analyticsUrl.test.js`

**Interfaces:**
- Produces: `export function scrubAnalyticsUrl(url: string): string | null` và `export const SCRUBBED_QUERY_PARAMS = ["token", "secret", "code", "email"]`.

- [ ] **Step 1: Viết test fail**

```js
import { describe, expect, it } from "vitest";
import { scrubAnalyticsUrl } from "@/lib/analyticsUrl";

const O = "https://codedev.example";

describe("scrubAnalyticsUrl", () => {
    it("removes secret query params and keeps the rest in order", () => {
        expect(scrubAnalyticsUrl(`${O}/auth/link/confirm?token=t&mode=claim&provider=github`))
            .toBe(`${O}/auth/link/confirm?mode=claim&provider=github`);
        expect(scrubAnalyticsUrl(`${O}/vi/auth/verify-email?token=t`)).toBe(`${O}/vi/auth/verify-email`);
        expect(scrubAnalyticsUrl(`${O}/x?secret=s&code=c&email=a%40b.c&page=2`)).toBe(`${O}/x?page=2`);
    });
    it("matches param names case-insensitively and removes repeats", () => {
        expect(scrubAnalyticsUrl(`${O}/x?Token=a&EMAIL=b&token=c`)).toBe(`${O}/x`);
    });
    it("drops the hash", () => {
        expect(scrubAnalyticsUrl(`${O}/x?page=1#token=t`)).toBe(`${O}/x?page=1`);
    });
    it("leaves URLs without query or hash unchanged", () => {
        expect(scrubAnalyticsUrl(`${O}/course/abc`)).toBe(`${O}/course/abc`);
    });
    it("returns null for an unparsable URL", () => {
        expect(scrubAnalyticsUrl("not a url")).toBeNull();
    });
});
```

- [ ] **Step 2: Chạy, xác nhận fail**

Run: `npm test -- __tests__/setup/analyticsUrl.test.js`
Expected: FAIL, không resolve được `@/lib/analyticsUrl`.

- [ ] **Step 3: Viết `scrubAnalyticsUrl(url)` trong `lib/analyticsUrl.js`**

Dùng `new URL(url)` trong try/catch (lỗi trả `null`); xóa mọi key của `searchParams` có `key.toLowerCase()` thuộc `SCRUBBED_QUERY_PARAMS`; đặt `hash = ""`; trả `href`. Comment một dòng: lọc trước khi URL rời trình duyệt, xem spec.

- [ ] **Step 4: Chạy, xác nhận pass**

Run: `npm test -- __tests__/setup/analyticsUrl.test.js`
Expected: 5 passed.

- [ ] **Step 5: Commit**

```bash
git add lib/analyticsUrl.js __tests__/setup/analyticsUrl.test.js
git commit -m "feat(analytics): scrub secret query params from analytics URLs"
```

### Task 2: Gắn `VercelInsights` vào layout learner

**Files:**
- Create: `components/analytics/vercelInsights.jsx`
- Modify: `app/[locale]/layout.jsx` (hàm `LocaleLayout`)
- Modify: `docs/environments.md` (gần đoạn `DB_POOL_MAX`)

**Interfaces:**
- Consumes: `scrubAnalyticsUrl(url: string): string | null` từ `@/lib/analyticsUrl`.
- Produces: `export default function VercelInsights(): JSX.Element` (client component, không prop).

- [ ] **Step 1: Viết `components/analytics/vercelInsights.jsx`**

`'use client'`. Một hàm `beforeSend(event)`: `const url = scrubAnalyticsUrl(event.url); return url ? { ...event, url } : null;`. Render `<Analytics beforeSend={beforeSend} />` (`@vercel/analytics/next`) và `<SpeedInsights beforeSend={beforeSend} />` (`@vercel/speed-insights/next`) trong fragment.

- [ ] **Step 2: Sửa `app/[locale]/layout.jsx`**

Trong `LocaleLayout`: `<AppDocument locale={locale}>{children}{process.env.VERCEL && <VercelInsights />}</AppDocument>`. Comment một dòng: chỉ trên Vercel, Docker không có `/_vercel/*`.

- [ ] **Step 3: Thêm đoạn vào `docs/environments.md`**

Ba dòng: bật Web Analytics (Project > Analytics) và Speed Insights (Project > Speed Insights) trong Vercel; chỉ trang learner gửi dữ liệu, chỉ khi `VERCEL` có giá trị; query `token`, `secret`, `code`, `email` và hash bị xóa (`lib/analyticsUrl.js`).

- [ ] **Step 4: Lint và build**

Run: `npx eslint components/analytics/vercelInsights.jsx "app/[locale]/layout.jsx" lib/analyticsUrl.js`
Expected: không lỗi.

Run: `npm run build`
Expected: build thành công. Lỗi chỉ đến từ thay đổi i18n chưa commit của người khác thì ghi lại, không sửa.

- [ ] **Step 5: Kiểm tra không có script ngoài Vercel**

Chạy app local (không có `VERCEL`), mở `/vi/auth/verify-email?token=x`.
Expected: HTML không chứa `/_vercel/insights` hay `/_vercel/speed-insights`; console không có 404 tới `/_vercel/*`.

- [ ] **Step 6: Commit**

```bash
git diff docs/environments.md   # chỉ được có đoạn analytics
git add components/analytics/vercelInsights.jsx "app/[locale]/layout.jsx" docs/environments.md
git commit -m "feat(analytics): Vercel Web Analytics and Speed Insights on learner pages"
```

Sau khi deploy (việc của người dùng): bật hai tính năng trong Vercel, mở `/auth/verify-email?token=x` trên Preview, xác nhận request `/_vercel/insights/view` mang URL không có `token`.
