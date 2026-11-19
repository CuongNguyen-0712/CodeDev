# Đa ngôn ngữ — Bước 1: route `/vi` Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `/vi/...` chạy cho mọi trang người học (chữ vẫn tiếng Anh), URL tiếng Anh hiện có không đổi, admin và studio đứng ngoài locale.

**Architecture:** Trang người học chuyển vào `app/[locale]/`; ba root layout (`[locale]`, `admin`, `studio`) dùng chung một vỏ tài liệu. `proxy.js` giữ bốn kiểm tra hiện có trên đường đã bỏ prefix, rồi giao request cho middleware của next-intl (`as-needed`: `/x` rewrite ngầm sang `/en/x`, `/en/x` redirect về `/x`). Locale phía server đọc từ `next/root-params`; điều hướng phía người học dùng `@/i18n/navigation`.

**Tech Stack:** Next.js 16.4.6 (`cacheComponents`, `partialPrefetching`), next-intl 4.15.1, Vitest.

**Spec:** `docs/superpowers/specs/2026-11-19-multilingual-design.md` — plan này là bước 1 ở mục 8 của spec. Bước 2 (chữ giao diện), 3 (nội dung dịch trong DB) và 4 (thân bài học) có plan riêng, viết sau khi bước 1 xong vì kết quả spike ở Task 4 quyết định cách làm bước 2.

## Global Constraints

- `next-intl` đúng bản 4.15.1; Next.js giữ 16.4.6; `cacheComponents: true` và `partialPrefetching: true` không đổi.
- Locale: `["en", "vi"]`, mặc định `en`, `localePrefix: "as-needed"`, `localeDetection: false` (bật ở cuối bước 2, không phải trong plan này), `alternateLinks: false`, `localeCookie: false` (bật cùng `localeDetection` với `maxAge: 31536000` ở cuối bước 2).
- URL tiếng Anh hiện có giữ nguyên; `/en/x` redirect về `/x`.
- `/admin*` và `/studio*` nằm ngoài `[locale]`, tiếng Anh; `/vi/admin*`, `/vi/studio*` trả 404.
- Trong phạm vi `"use cache"` không đọc `headers()` / `cookies()`; locale đi vào như tham số.
- Mọi trang `/vi` mang `noindex` trong bước này (giao diện chưa dịch, nội dung y hệt bản tiếng Anh).
- Plan này không đụng DB, migration, đường đọc nội dung khóa học hay cache Redis.
- Comment trong code bằng tiếng Anh, chỉ ghi "vì sao". Commit theo dạng `feat:` / `test:` / `docs:` và kết thúc bằng dòng `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- `npm run lint` có 42 lỗi sẵn từ trước; không được thêm lỗi mới ở file đã chạm.

## Review Focus

1. **File công khai đi qua proxy** (`/sitemap.xml`, `/robots.txt`, `/service-worker.js`): matcher hiện tại cho chúng qua proxy; nếu middleware next-intl rewrite thành `/en/sitemap.xml` thì 404. Phải trả như cũ. Test ở Task 2.
2. **Đường có dấu chấm ở segment sau** (`/profile/john.doe`): chỉ segment đầu chứa `.` mới được coi là file; hồ sơ vẫn phải được rewrite sang `/en/profile/john.doe`. Test ở Task 2.
3. **Đăng nhập từ trang `/vi`:** chưa đăng nhập vào `/vi/settings` phải tới `/vi/auth?next=/vi/settings`, đăng nhập xong về lại `/vi/settings`; `safeNextPath` phải chặn `/vi/auth...` như chặn `/auth...`. Test ở Task 2 và Task 5.
4. **Khóa xác minh email trên `/vi/auth/verify-email`:** `goToVerifyRequired` không được đẩy người đang xác minh đi chỗ khác. Test ở Task 5.
5. **Đổi ngôn ngữ giữ query** (`/course?level=beginner` → `/vi/course?level=beginner`). Test ở Task 6.

---

### Task 1: Nhánh làm việc, cấu hình locale

**Files:**
- Branch: lưu code dở vào `wip/multilingual-v0`; làm việc trên `feat/i18n-routing` cắt từ `develop`
- Take from `wip/multilingual-v0`: `i18n/routing.js`, `i18n/request.js`, `i18n/navigation.js`, `messages/en.json`, `messages/vi.json`, `lib/localization/locale.config.js`, `lib/localization/hash.utils.js`, `__tests__/localization/hashUtils.test.js`
- Modify: `lib/localization/locale.config.js`, `i18n/routing.js`, `next.config.js`, `package.json`, `package-lock.json`
- Test: `__tests__/localization/localeConfig.test.js`

**Interfaces:**
- Produces (`@/lib/localization/locale.config`):
  - `SUPPORTED_LOCALES: string[]` = `["en", "vi"]`, `DEFAULT_LOCALE: string` = `"en"`, `LOCALE_LABELS` (giữ như bản dở)
  - `isSupportedLocale(value: unknown): boolean` — so khớp chính xác, không trim, không hạ chữ hoa
  - `splitLocale(pathname: string): { locale: string, path: string, prefixed: boolean }`
  - `withLocale(path: string, locale: string): string` — không thêm prefix cho `DEFAULT_LOCALE`
- Produces (`@/i18n/routing`): `routing` với các giá trị ở Global Constraints

- [ ] **Step 1: Lưu code dở và mở nhánh**

Working tree trên `develop` đang có code dở của spec cũ. Lưu nó lại (bước 3 lấy làm tham khảo) rồi cắt nhánh sạch:

```bash
git switch -c wip/multilingual-v0
git add app/api/course/course-details/route.js app/api/course/courses/route.js "app/course/[id]/page.jsx" app/sitemap.js clients/course.client.js components/ui/navbar.jsx db/course.db.js lib/cacheKeys.js lib/cachedData.js lib/pageCache.js next.config.js package-lock.json package.json proxy.js queries/course.query.js services/course.service.js __tests__/localization app/api/admin/translations app/api/user/preferences components/ui/localeSwitcher.jsx db/localization.db.js db/migrations/20261119_032_multilingual_foundation.sql i18n lib/localization messages services/localization.service.js
git commit -m "wip: multilingual draft v0 (superseded by the 2026-11-19 design)"
git switch develop
git switch -c feat/i18n-routing
```

Expected: `git status` sạch trên `feat/i18n-routing`; `git log -1 wip/multilingual-v0` có commit vừa tạo.

- [ ] **Step 2: Lấy các file giữ lại và cài next-intl**

```bash
git checkout wip/multilingual-v0 -- i18n messages lib/localization/locale.config.js lib/localization/hash.utils.js __tests__/localization/hashUtils.test.js
npm install next-intl@4.15.1
```

Trong `next.config.js` thêm lại hai dòng `createNextIntlPlugin('./i18n/request.js')` và bọc `module.exports = withNextIntl(nextConfig)` như bản dở. Không chép `package-lock.json` từ nhánh wip (bản đó đổi ~2.000 dòng); lockfile phải là kết quả của lệnh `npm install` vừa chạy.

Expected: `git diff --stat package-lock.json` chỉ chứa next-intl và các gói phụ thuộc của nó.

- [ ] **Step 3: Viết test hỏng cho `locale.config`**

`__tests__/localization/localeConfig.test.js`:

```js
expect(splitLocale("/vi/course/x")).toEqual({ locale: "vi", path: "/course/x", prefixed: true });
expect(splitLocale("/vi")).toEqual({ locale: "vi", path: "/", prefixed: true });
expect(splitLocale("/en/course")).toEqual({ locale: "en", path: "/course", prefixed: true });
expect(splitLocale("/course/x")).toEqual({ locale: "en", path: "/course/x", prefixed: false });
expect(splitLocale("/")).toEqual({ locale: "en", path: "/", prefixed: false });
expect(splitLocale("/vietnam")).toEqual({ locale: "en", path: "/vietnam", prefixed: false });
expect(splitLocale("/VI/x")).toEqual({ locale: "en", path: "/VI/x", prefixed: false });

expect(withLocale("/home", "en")).toBe("/home");
expect(withLocale("/home", "vi")).toBe("/vi/home");
expect(withLocale("/", "vi")).toBe("/vi");
expect(withLocale("/auth?next=%2Fx", "vi")).toBe("/vi/auth?next=%2Fx");

expect(isSupportedLocale("vi")).toBe(true);
expect(isSupportedLocale("VI")).toBe(false);
expect(isSupportedLocale(" vi")).toBe(false);
expect(isSupportedLocale(null)).toBe(false);
```

- [ ] **Step 4: Chạy test, xác nhận hỏng**

Run: `npx vitest run __tests__/localization/localeConfig.test.js`
Expected: FAIL (`splitLocale is not a function`).

- [ ] **Step 5: Sửa `lib/localization/locale.config.js`**

Thêm `splitLocale`, `withLocale`; `isSupportedLocale` so khớp chính xác. Xóa `LOCALE_COOKIE_NAME`, `CONTENT_LOCALE_COOKIE_NAME`, `LOCALE_HEADER_NAME`, `CONTENT_LOCALE_HEADER_NAME`, `normalizeLocale`.

Sửa `i18n/routing.js`: thêm `localeDetection: false`, `alternateLinks: false`, `localeCookie: false`, kèm một dòng comment: detection và cookie (`maxAge: 31536000`) cùng bật ở cuối bước 2 của spec.

- [ ] **Step 6: Chạy test, xác nhận qua**

Run: `npx vitest run __tests__/localization`
Expected: PASS (localeConfig + hashUtils).

- [ ] **Step 7: Commit**

```bash
git add i18n messages lib/localization __tests__/localization next.config.js package.json package-lock.json
git commit -m "feat: next-intl routing config and locale path helpers"
```

---

### Task 2: `proxy.js` giao request cho next-intl

**Files:**
- Modify: `proxy.js`
- Test: `__tests__/auth/proxyLocale.test.js` (lấy cách mock của `__tests__/auth/verifyLock.test.js`)

**Interfaces:**
- Consumes: `splitLocale`, `withLocale`, `DEFAULT_LOCALE` (Task 1); `routing` từ `@/i18n/routing`; `createMiddleware` từ `next-intl/middleware`
- Produces: hành vi HTTP liệt kê trong test dưới đây; export `config.matcher` không đổi

- [ ] **Step 1: Viết test hỏng**

Mock `next-auth/jwt` (`getToken`), `@/lib/pageExistence` (`pageExists`, mặc định `true`), `@/lib/adminMode` (`adminEnabled` → `true`, giữ `isAdminPath` thật), `@/lib/adminCsp` (`adminCsp` → `{ value: "csp" }`, giữ `isAdminPage` thật). `routeConfig` dùng bản thật. Gọi `proxy(new NextRequest("http://localhost" + path, { headers }))`.

| Test | Request | Kỳ vọng |
|------|---------|---------|
| `rewrites unprefixed paths to the default locale` | `/course/x` | `x-middleware-rewrite` kết thúc bằng `/en/course/x`; không có `location` |
| `serves prefixed vi paths` | `/vi/course/x` | không có `location`; status khác 404 |
| `redirects the default-locale prefix away` | `/en/course/x` | status 307 hoặc 308, `location` có pathname `/course/x` |
| `answers 404 for localized admin and studio` | `/vi/admin`, `/vi/admin/users`, `/vi/studio/x` | status 404 |
| `leaves admin outside the locale` | `/admin`, không token | `location` pathname `/auth` (không `/en`, không `/vi`), `next` = `/admin`; không có `x-middleware-rewrite` |
| `leaves public files alone` | `/sitemap.xml`, `/robots.txt`, `/service-worker.js` | không có `x-middleware-rewrite`, không có `location` |
| `still localizes dotted ids` | `/profile/john.doe` | `x-middleware-rewrite` kết thúc bằng `/en/profile/john.doe` |
| `checks existence on the unprefixed path` | `/vi/course/missing`, `pageExists` → `false` | status 404; `pageExists` được gọi với `/course/missing` |
| `keeps the locale on sign-in redirects` | `/vi/settings`, không token | `location` pathname `/vi/auth`, `next` = `/vi/settings` |
| `keeps english sign-in redirects` | `/settings`, không token | `location` pathname `/auth`, `next` = `/settings` |
| `keeps the locale on guest redirects` | `/vi/auth`, có token | `location` pathname `/vi/home` |
| `ignores Accept-Language while detection is off` | `/course/x`, `Accept-Language: vi-VN,vi;q=0.9` | không có `location`; rewrite tới `/en/course/x` |
| `sends no hreflang Link header` | `/course/x` | `res.headers.get("link")` là `null` |

- [ ] **Step 2: Chạy test, xác nhận hỏng**

Run: `npx vitest run __tests__/auth/proxyLocale.test.js`
Expected: FAIL (không có rewrite `/en/...`).

- [ ] **Step 3: Sửa `proxy.js`**

- `const { locale, path, prefixed } = splitLocale(pathname)`; mọi kiểm tra hiện có (`isAdminPath`, `pageExists`, `findRoute`, `isAdminPage`, `canAccessRoute`) dùng `path`.
- Đường **không bản địa hóa**: `path` khớp `/^\/(admin|studio)(\/|$)/`, hoặc segment đầu của `path` chứa `.`. Nếu `prefixed` và đường không bản địa hóa: trả `new NextResponse(null, { status: 404 })` trước mọi kiểm tra khác.
- `const handleI18n = createMiddleware(routing)` ở cấp module. `next()` trả `handleI18n(req)` cho đường bản địa hóa, `NextResponse.next(...)` với CSP như cũ cho đường không bản địa hóa. `pass()`, `Cache-Control` và `clearSessionCookie` giữ nguyên, áp lên response đó.
- Mọi URL redirect do proxy tạo (`/home`, `/auth`, `/auth/error?...`, `/403`, `VERIFY_REQUIRED_PATH`) đi qua `withLocale(..., locale)`. Tham số `next` vẫn là `pathname + req.nextUrl.search` (có prefix).
- Bỏ import và mọi chỗ dùng `LOCALE_HEADER_NAME`.

- [ ] **Step 4: Chạy test, xác nhận qua**

Run: `npx vitest run __tests__/auth`
Expected: PASS, gồm cả `verifyLock.test.js` không sửa.

- [ ] **Step 5: Commit**

```bash
git add proxy.js __tests__/auth/proxyLocale.test.js
git commit -m "feat: proxy hands learner pages to the next-intl middleware"
```

---

### Task 3: Chuyển trang vào `app/[locale]`, ba root layout

**Files:**
- Move (`git mv`) vào `app/[locale]/`: `app/(shell)`, `app/403`, `app/auth`, `app/checkout`, `app/course`, `app/learning`, `app/onboarding`, `app/roadmap`, `app/not-found.jsx`, `app/error.jsx`
- Delete: `app/layout.jsx`
- Create: `components/layouts/appDocument.jsx`, `app/[locale]/layout.jsx`, `app/studio/layout.jsx`
- Modify: `app/admin/layout.jsx`, `i18n/request.js`
- Stay: `app/api`, `app/global-not-found.jsx`, `app/global-error.jsx`, `app/robots.js`, `app/sitemap.js`, `app/fonts.js`, `app/globals.css`
- Test (sửa đường import): `__tests__/chat/messagesLayout.test.jsx`, `__tests__/chat/newMessagePage.test.js`, `__tests__/social/contactTabs.test.jsx` → `@/app/[locale]/(shell)/...`

**Interfaces:**
- Consumes: `routing`, `SUPPORTED_LOCALES`, `DEFAULT_LOCALE`
- Produces:
  - `AppDocument({ locale: string, children }): Promise<JSX>` — server component; `<html lang={locale}>`, `<head>` y như `app/layout.jsx` hiện tại, `<body>` bọc `NextIntlClientProvider` (locale đó, từ điển của locale đó) ngoài `Provider`, `AuthSessionWatcher`, `ViewportReset`. Import `./globals.css` (qua `@/app/globals.css`) và `fontVariables` như cũ.
  - `app/[locale]/layout.jsx`: `generateStaticParams()` trả `SUPPORTED_LOCALES.map((locale) => ({ locale }))`; `generateMetadata({ params })` trả `metadataBase` (như cũ) và, khi locale khác `DEFAULT_LOCALE`, `robots: { index: false, follow: true }`; locale không hợp lệ (`hasLocale` từ `next-intl`) → `notFound()`.
  - Root layout `admin` và `studio` render `<AppDocument locale="en">`; `admin` giữ toàn bộ logic chặn hiện có, chuyển vào một async component `AdminGate` render bên trong `AppDocument`; `metadata` / `generateMetadata` và `instant = false` giữ nguyên.
  - `i18n/request.js`: locale = `locale` truyền tường minh nếu có, nếu không thì `await locale()` từ `next/root-params`; không hợp lệ hoặc `undefined` (admin, studio) → `routing.defaultLocale`.

- [ ] **Step 1: Chuyển file và tạo layout** theo Files và Interfaces ở trên. Trang con (`course`, `roadmap`, `blog/[slug]`) giữ `generateStaticParams` như cũ: Next gọi chúng một lần cho mỗi locale.

- [ ] **Step 2: Sửa đường import của ba test** rồi chạy:

Run: `npx vitest run __tests__/chat/messagesLayout.test.jsx __tests__/chat/newMessagePage.test.js __tests__/social/contactTabs.test.jsx __tests__/blog/sitemap.test.js`
Expected: PASS.

- [ ] **Step 3: Build**

Run: `npm run build`
Expected: build xong không lỗi; bảng route có `/[locale]/course/[id]`, `/[locale]/roadmap/[id]`, `/[locale]/blog/[slug]` với tham số `en` và `vi` được prerender; `/admin/*` và `/studio/[[...tool]]` vẫn có mặt.

- [ ] **Step 4: Kiểm tra bằng server build**

Run `npm run start`, rồi:

```bash
curl -s http://localhost:3000/ | grep -o '<html lang="en"'
curl -s http://localhost:3000/vi | grep -o '<html lang="vi"'
curl -s http://localhost:3000/vi | grep -o 'noindex'
curl -s -o /dev/null -w "%{http_code}\n" http://localhost:3000/course
curl -s -o /dev/null -w "%{http_code}\n" http://localhost:3000/vi/course
curl -s -o /dev/null -w "%{http_code}\n" http://localhost:3000/studio
```

Expected: ba dòng `grep` khớp; ba mã trạng thái `200`.

- [ ] **Step 5: Commit**

```bash
git add -A app components/layouts/appDocument.jsx i18n/request.js __tests__/chat __tests__/social
git commit -m "feat: learner pages under app/[locale] with per-tree root layouts"
```

---

### Task 4: Ba phép thử chưa kiểm chứng (spec mục 12)

**Files:**
- Modify: `components/ui/footer.jsx`, `app/[locale]/(shell)/layout.jsx`, `messages/en.json`, `messages/vi.json`, `docs/superpowers/specs/2026-11-19-multilingual-design.md` (mục 12)

**Interfaces:**
- Consumes: `getTranslations` từ `next-intl/server`; `Link` từ `@/i18n/navigation`
- Produces: `Footer({ locale: string })` — vẫn `"use cache"`; `ShellLayout({ children, params })` truyền `locale` xuống Footer

- [ ] **Step 1: Phép thử 1 — dịch trong `"use cache"`**

Thêm khóa `navigation.blog`, `navigation.about`, `navigation.help` vào hai file từ điển (vi: "Blog", "Giới thiệu", "Trợ giúp"). Footer lấy nhãn bằng `getTranslations({ locale, namespace: "navigation" })` (dùng khóa `courses`, `roadmaps`, `blog`, `about`, `help` sẵn có) và render `<Link href locale={locale}>` từ `@/i18n/navigation`. Locale truyền tường minh, không đọc ngầm.

Run: `npm run build && npm run start`, rồi
```bash
curl -s http://localhost:3000/vi | grep -o 'Khóa học'
curl -s http://localhost:3000/ | grep -o '>Courses<'
curl -s http://localhost:3000/vi | grep -o 'href="/vi/roadmap"'
```
Expected: build không báo lỗi dữ liệu động trong vùng cache; ba dòng `grep` khớp.

Nếu hỏng: chuyển `getTranslations` lên `ShellLayout` (ngoài vùng cache), truyền mảng nhãn đã dịch vào Footer qua prop, chạy lại cùng lệnh kiểm tra. Ghi lại phương án nào chạy.

- [ ] **Step 2: Phép thử 2 — vỏ giữ nguyên khi điều hướng**

Trên `npm run start`, mở `/course` trong trình duyệt preview; chạy `window.__shell = document.querySelector("header")`; bấm link Roadmap trên sidebar; chạy `document.querySelector("header") === window.__shell`.
Expected: `true`. Sau đó vào `/admin` rồi quay lại `/course`: cả hai trang tải được (tải lại cả trang là đúng thiết kế).

- [ ] **Step 3: Phép thử 3 — 404 khi có prefix**

Run: `curl -s -o /dev/null -w "%{http_code}\n" http://localhost:3000/vi/course/does-not-exist` và cùng lệnh không có `/vi`.
Expected: cả hai `404`; mở trong trình duyệt thấy trang "Page not found".

- [ ] **Step 4: Ghi kết quả** vào spec mục 12, dưới tiêu đề `Kết quả phép thử (ngày chạy)`: mỗi phép thử một dòng, qua hay hỏng, phương án đã dùng.

- [ ] **Step 5: Commit**

```bash
git add components/ui/footer.jsx "app/[locale]/(shell)/layout.jsx" messages docs/superpowers/specs/2026-11-19-multilingual-design.md
git commit -m "feat: translated footer labels; record step 1 spike results"
```

---

### Task 5: Điều hướng giữ locale

**Files:**
- Modify: mọi file trong `app/[locale]/**`, `components/**` (trừ `components/admin/**`), `contexts/**`, `hooks/**` đang import `Link` từ `next/link` hoặc `useRouter` / `usePathname` / `redirect` từ `next/navigation` (khoảng 60 + 35 file); `lib/authNavigation.js`; `lib/verifyLock.js`
- Test: Create `__tests__/localization/navigationGuard.test.js`, `__tests__/auth/authNavigation.test.js`; Modify `__tests__/auth/verifyLock.test.js`

**Interfaces:**
- Consumes: `Link`, `useRouter`, `usePathname`, `redirect` từ `@/i18n/navigation`; `splitLocale`, `withLocale`
- Produces: `safeNextPath(value): string` và `goToVerifyRequired(): void` giữ chữ ký; `leaveSignedOut`, `enterSignedIn` giữ chữ ký

Quy tắc đổi import:
- `import Link from "next/link"` → `import { Link } from "@/i18n/navigation"`. `import Link, { useLinkStatus } from "next/link"` → tách: `useLinkStatus` vẫn từ `next/link`.
- Từ `next/navigation`: `useRouter`, `usePathname`, `redirect` chuyển sang `@/i18n/navigation`; `useSearchParams`, `useParams`, `notFound`, `useSelectedLayoutSegment` ở lại.
- `redirect("/x")` phía server (5 trang: `blog/edit/[id]`, `blog/me`, `blog/new`, `home`, `messages/new`) → `redirect({ href: "/x", locale })`, `locale` lấy từ `params` của trang.
- `app/admin/**`, `components/admin/**`, `app/studio/**` giữ `next/link` và `next/navigation`. Component dùng chung mà admin import vẫn chạy vì root layout admin có `NextIntlClientProvider` với `en`.

- [ ] **Step 1: Viết test hỏng**

`navigationGuard.test.js` (cùng kiểu `__tests__/admin/adminAccess.test.js`): đọc mọi `.js`/`.jsx` trong `app/[locale]`, `components` (trừ `components/admin`), `contexts`, `hooks`; với mỗi file:
```js
expect(source).not.toMatch(/import\s+Link\b[^;]*from\s+["']next\/link["']/);
expect(source).not.toMatch(/import\s*\{[^}]*\b(useRouter|usePathname|redirect)\b[^}]*\}\s*from\s+["']next\/navigation["']/);
```
và một ca `finds the learner files` khẳng định số file quét được > 100.

Thêm vào `verifyLock.test.js`:
```js
expect(safeNextPath("/vi/auth/verify-email")).toBe("/home");
expect(safeNextPath("/vi/auth?x=1")).toBe("/home");
expect(safeNextPath("/vi/course/x?tab=1")).toBe("/vi/course/x?tab=1");
// goToVerifyRequired, stubbed window.location as the existing test does:
// pathname "/vi/auth/verify-email" -> assign not called
// pathname "/vi/course/x", search "?a=1" -> assign("/vi/auth/verify-required?next=%2Fvi%2Fcourse%2Fx%3Fa%3D1")
```

`authNavigation.test.js` (stub `window` bằng `vi.stubGlobal` như `verifyLock.test.js`):
```js
// on /vi/course/x: enterSignedIn(null) -> replace("/vi/home")
// on /vi/course/x: enterSignedIn(null, "/vi/learning/y") -> replace("/vi/learning/y")
// on /course/x:    enterSignedIn(null) -> replace("/home")
// on /vi/settings: leaveSignedOut(null) -> replace("/vi") (after the web-push wait resolves)
```

- [ ] **Step 2: Chạy test, xác nhận hỏng**

Run: `npx vitest run __tests__/localization/navigationGuard.test.js __tests__/auth/verifyLock.test.js __tests__/auth/authNavigation.test.js`
Expected: FAIL.

- [ ] **Step 3: Đổi import theo quy tắc trên.** Nếu dùng script codemod thì để nó trong scratchpad, không commit.

- [ ] **Step 4: Sửa `lib/verifyLock.js` và `lib/authNavigation.js`**

- `safeNextPath`: kiểm tra `/auth` trên `splitLocale(<phần path của value>).path`; mọi kiểm tra chống open redirect hiện có giữ nguyên.
- `goToVerifyRequired`: kiểm tra `/auth` trên `splitLocale(window.location.pathname).path`; đích là `withLocale(VERIFY_REQUIRED_PATH, locale hiện tại)`.
- `authNavigation`: target chưa có prefix (`splitLocale(target).prefixed === false`) được gắn locale của `window.location.pathname` bằng `withLocale`; target đã có prefix giữ nguyên.

- [ ] **Step 5: Chạy test và lint**

Run: `npx vitest run __tests__/localization __tests__/auth __tests__/chat __tests__/social __tests__/ui` rồi `npm run lint`
Expected: test PASS; lint không có lỗi mới ngoài 42 lỗi sẵn có.

- [ ] **Step 6: Commit**

```bash
git add -A app components contexts hooks lib/authNavigation.js lib/verifyLock.js __tests__
git commit -m "feat: locale-aware navigation for learner pages"
```

---

### Task 6: Nút đổi ngôn ngữ

**Files:**
- Create: `components/ui/localeSwitcher.jsx`
- Modify: `components/ui/navbar.jsx` (import + `<LocaleSwitcher variant="ghost" size="sm" />` trước `<ThemeToggle />`, như bản dở), `messages/en.json`, `messages/vi.json` (khóa `common.language`: "Language" / "Ngôn ngữ")
- Test: `__tests__/ui/localeSwitcher.test.jsx` (`// @vitest-environment jsdom`)

**Interfaces:**
- Consumes: `useLocale`, `useTranslations` từ `next-intl`; `useRouter`, `usePathname` từ `@/i18n/navigation`; `SUPPORTED_LOCALES`, `LOCALE_LABELS`
- Produces: `LocaleSwitcher({ variant?: string, size?: string, className?: string })` — default export

- [ ] **Step 1: Viết test hỏng**

Mock `next-intl` (`useLocale` → `"en"`, `useTranslations` → `() => (key) => key`) và `@/i18n/navigation` (`usePathname` → `"/course"`, `useRouter` → `{ replace }`). Đặt `window.history.replaceState({}, "", "/course?level=beginner")`. Mở menu như các test jsdom hiện có mở menu Radix (`fireEvent.pointerDown(trigger, { button: 0 })`, xem `__tests__/chat/composerEdit.test.jsx`).

```js
// trigger has aria-label "language" and shows "English"
// choosing "Tiếng Việt" -> replace("/course?level=beginner", { locale: "vi" })
// choosing "English" (current) -> replace not called
```

- [ ] **Step 2: Chạy test, xác nhận hỏng**

Run: `npx vitest run __tests__/ui/localeSwitcher.test.jsx`
Expected: FAIL.

- [ ] **Step 3: Viết `LocaleSwitcher`**

Dùng `DropdownMenu` và `Button` của `components/shadcn` như bản dở. Query đọc từ `window.location.search` lúc bấm (không dùng `useSearchParams`: nó bắt navbar phải có Suspense dưới Cache Components). Gọi `router.replace(pathname + search, { locale })` trong `startTransition`. Không tự đọc hay ghi cookie.

- [ ] **Step 4: Chạy test, xác nhận qua**

Run: `npx vitest run __tests__/ui/localeSwitcher.test.jsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add components/ui/localeSwitcher.jsx components/ui/navbar.jsx messages __tests__/ui/localeSwitcher.test.jsx
git commit -m "feat: language switcher in the navbar"
```

---

### Task 7: Kiểm tra toàn nhánh

**Files:** không sửa code, trừ khi một kiểm tra hỏng.

- [ ] **Step 1: Lint và toàn bộ test**

Run: `npm run lint`, rồi `npm test` (chạy nền; 5–10 phút trên Postgres local).
Expected: lint không có lỗi mới; mọi test PASS. Test hỏng thì sửa ở task gây ra nó, không sửa test cho qua.

- [ ] **Step 2: Build và kiểm tra HTTP**

Run: `npm run build && npm run start`; lấy một course id đã xuất bản (`<id>`) từ trang `/course`.

```bash
curl -s -o /dev/null -w "%{http_code}\n" http://localhost:3000/course/<id>          # 200
curl -s http://localhost:3000/vi/course/<id> | grep -c '<html lang="vi"'            # 1
curl -s -o /dev/null -w "%{http_code} %{redirect_url}\n" http://localhost:3000/en/course/<id>   # 307|308 .../course/<id>
curl -s -o /dev/null -w "%{http_code}\n" http://localhost:3000/vi/course/does-not-exist        # 404
curl -s -o /dev/null -w "%{http_code}\n" http://localhost:3000/vi/admin             # 404
curl -s -o /dev/null -w "%{http_code}\n" http://localhost:3000/sitemap.xml          # 200
curl -s -o /dev/null -w "%{http_code}\n" http://localhost:3000/robots.txt           # 200
curl -s -o /dev/null -w "%{http_code}\n" http://localhost:3000/service-worker.js    # 200
curl -s -o /dev/null -w "%{http_code} %{redirect_url}\n" -H "Accept-Language: vi" http://localhost:3000/course/<id>  # 200, no redirect
curl -sI http://localhost:3000/course/<id> | grep -ci '^link:'                      # 0
curl -s http://localhost:3000/sitemap.xml | grep -c '/vi/'                          # 0
```

Expected: đúng như comment cuối mỗi dòng.

- [ ] **Step 3: Kiểm tra trên trình duyệt**

Trên `npm run start`, trong trình duyệt preview:
1. `/course?level=beginner` → chọn Tiếng Việt → URL `/vi/course?level=beginner`, `<html lang="vi">`.
2. Bấm vài link ở sidebar và trong trang course → URL vẫn bắt đầu bằng `/vi`.
3. Chọn English → về `/course?...`.
4. Chưa đăng nhập, mở `/vi/settings` → tới `/vi/auth?next=%2Fvi%2Fsettings`; đăng nhập → về `/vi/settings`.
5. Đăng xuất từ một trang `/vi` → về `/vi`.
6. Console không có lỗi hydration.

Chụp màn hình trang `/vi/course/<id>` làm bằng chứng.

- [ ] **Step 4: Commit** (chỉ khi Step 1–3 phải sửa gì)

```bash
git commit -am "fix: <what the final check found>"
```
