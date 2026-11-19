# Đa ngôn ngữ — Bước 2: chữ giao diện Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Mọi chữ giao diện phía người học hiện đúng ngôn ngữ của URL (`/` tiếng Anh, `/vi` tiếng Việt); xong thì bật tự chuyển ngôn ngữ theo trình duyệt.

**Architecture:** Từ điển tách theo namespace (`messages/<locale>/<namespace>.json`, mỗi task sở hữu file của mình nên các task không đụng nhau), `i18n/request.js` gộp lại. Client component dùng `useTranslations`, server component dùng `getTranslations`; trong vùng `"use cache"` truyền locale tường minh. Thông báo kiểm tra form (zod) mang khóa thay cho chữ và được dịch lúc hiển thị. Một script quét chữ cứng là thước đo "xong" cho từng vùng.

**Tech Stack:** Next.js 16.4.6 (`cacheComponents`), next-intl 4.15.1 (ICU message format), zod, Vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-11-19-multilingual-design.md` — mục 6.2 (chữ giao diện), 6.1 (tự chuyển ngôn ngữ), 6.5 (SEO), 8 bước 2. Bước 1 đã xong trên nhánh `feat/i18n-routing` (plan `2026-11-19-multilingual-step1-routing.md`).

## Global Constraints

- Làm trên nhánh `feat/i18n-ui` cắt từ đầu `feat/i18n-routing`.
- Tiếng Anh là bản đủ: chuỗi tiếng Anh lấy **nguyên văn** từ JSX hiện tại; không viết lại câu chữ tiếng Anh (spec 6.2).
- Mọi khóa có trong `en` phải có trong `vi` và ngược lại; cùng tập tham số ICU (`{count}`, `{name}`…).
- Số nhiều dùng ICU: en `{count, plural, one {# lesson} other {# lessons}}`; vi không chia số nhiều: `{count} bài học`.
- Không dịch: tên ngôn ngữ lập trình, tên khóa học / bài / chương (nội dung DB — bước 3), mã, output trình chạy, nội dung người dùng viết, tên hạng (Rookie, Learner, Practitioner, Elite, Master, Legend), "CodeDev", "EXP", "Premium".
- Admin (`app/admin`, `components/admin`) và `/studio` giữ tiếng Anh, không đụng.
- Thông báo lỗi trả về từ API (`message` trong envelope lỗi) giữ tiếng Anh; chỉ chữ do giao diện tự viết mới dịch.
- Trong `"use cache"`: `getTranslations({ locale, namespace })`, không đọc ngầm. Không dùng `useSearchParams` mới chỉ để lấy locale.
- Ngày giờ / số: file nào bị chạm mà đang format với locale cứng (`"en-US"`, `undefined`) thì đổi sang locale đang hiển thị (`useLocale()` / `useFormatter()` / `getFormatter()`); không rà riêng file khác.
- Thuật ngữ tiếng Việt theo `messages/GLOSSARY.md` (Task 1).
- Comment code tiếng Anh, chỉ ghi "vì sao". Commit kết thúc bằng `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- `npm run lint` có 42 lỗi sẵn; không thêm lỗi mới. Test chạy foreground, một lần một tiến trình (DB dùng chung).

## Review Focus

1. **Chuỗi có biến hoặc số nhiều** ("1 of 8 lessons passed", "3 courses"): ghép chuỗi bằng `+` hay template literal quanh `t()` sẽ sai trật tự từ tiếng Việt. Mọi chuỗi có biến phải là một khóa ICU. Test ở Task 1 (parity tham số) và test vi của từng task chọn một chuỗi có biến.
2. **Lỗi form trên `/vi`**: zod trả khóa; form nào quên dịch sẽ hiện nguyên khóa (`validation.emailRequired`). Test ở Task 5.
3. **Tiêu đề tab / meta description** trên `/vi` vẫn tiếng Anh vì `metadata` tĩnh. Mỗi task đổi `metadata` của trang mình sang `generateMetadata` có dịch. Test ở Task 3.
4. **Chữ trong module không phải component** (nhãn level, trạng thái, tab) bị dịch một lần lúc import thành tiếng Anh cố định. Module giữ khóa, component dịch lúc render. Test ở Task 1.
5. **Chữ dài làm vỡ layout** (tiếng Việt dài hơn ~20–30%): nút, tab, badge. Kiểm bằng trình duyệt ở bề rộng 375 px trong Task 12.

---

## Quy trình chung cho một task vùng (Task 2–11)

Mỗi task vùng sở hữu các thư mục / file và namespace ghi trong task; không sửa file của vùng khác. Các bước:

- [ ] **A. Quét:** `node scripts/i18n-scan.mjs <các đường dẫn của task>` → danh sách chuỗi cứng (đầu ra của Task 1).
- [ ] **B. Viết test hỏng:** `__tests__/i18n/<namespace>.test.jsx` (`// @vitest-environment jsdom`): `setTestLocale("vi")`, render component chính của vùng (mock dữ liệu như test hiện có của vùng đó làm), khẳng định thấy ít nhất hai chuỗi tiếng Việt cố định ghi trong task, trong đó một chuỗi có biến ICU. Chạy → FAIL.
- [ ] **C. Thêm khóa** vào `messages/en/<namespace>.json` (nguyên văn từ JSX) và `messages/vi/<namespace>.json` (dịch theo GLOSSARY); đăng ký namespace mới trong `messages/en/index.js` và `messages/vi/index.js`.
- [ ] **D. Thay chữ cứng** bằng `t("…")`: client `useTranslations("<namespace>")`; server `getTranslations("<namespace>")`; `metadata` tĩnh của trang trong vùng → `generateMetadata({ params })` dùng `getTranslations({ locale, namespace })`. Chữ trong module dữ liệu (mảng tab, nhãn) → module giữ khóa, component gọi `t(key)`. Lỗi form → `translateIssue(t, message)` (Task 1). Ngày giờ / số theo Global Constraints.
- [ ] **E. Chạy:** test mới → PASS; `npx vitest run __tests__/i18n` (parity) → PASS; test hiện có của vùng → PASS (chúng render tiếng Anh qua mock của Task 1, không sửa assertion trừ khi chữ tiếng Anh đổi vì lý do được ghi trong report); `node scripts/i18n-scan.mjs <đường dẫn>` → không còn dòng nào (dòng cố ý giữ có comment `i18n-ignore` kèm lý do); `npx eslint <file đã sửa>` sạch.
- [ ] **F. Commit:** `feat(i18n): <vùng> strings`.

---

### Task 1: Nền tảng — từ điển tách file, helper test, máy quét, thuật ngữ

**Files:**
- Create: `messages/en/index.js`, `messages/vi/index.js`; tách `messages/en.json`, `messages/vi.json` thành `messages/<locale>/<namespace>.json` (mỗi namespace hiện có một file), rồi xóa hai file cũ
- Create: `messages/en/catalog.json`, `messages/vi/catalog.json`, `messages/en/validation.json`, `messages/vi/validation.json`, `messages/en/errors.json`, `messages/vi/errors.json`
- Create: `messages/GLOSSARY.md`, `scripts/i18n-scan.mjs`, `lib/localization/translateIssue.js`
- Create: `__tests__/helpers/intl.js`, `__tests__/setup/intl.js`; Modify: `vitest.config.mjs` (thêm setup file)
- Modify: `i18n/request.js`, `components/layouts/appDocument.jsx` (nếu import đổi), mọi chỗ import `messages/*.json` (`git grep "messages/"`)
- Test: `__tests__/i18n/messages.test.js`, `__tests__/i18n/translateIssue.test.js`, `__tests__/i18n/scan.test.js`

**Interfaces:**
- Produces:
  - `messages/<locale>/index.js`: `export default { common, navigation, … }` — object theo namespace; mỗi task thêm một dòng import.
  - `i18n/request.js` trả `messages: (await import(\`../messages/${locale}/index.js\`)).default`.
  - `__tests__/helpers/intl.js`: `setTestLocale(locale: "en"|"vi"): void`, `getTestLocale(): string`, `messagesFor(locale): object`.
  - `__tests__/setup/intl.js` (setup toàn cục): `vi.mock("next-intl")` giữ export thật, thay `useTranslations(ns)` / `useLocale()` / `useFormatter()` / `useMessages()` bằng bản đọc `getTestLocale()` và từ điển thật (`createTranslator`, `createFormatter` của `next-intl`); `NextIntlClientProvider` render `children`. `vi.mock("next-intl/server")` tương tự cho `getTranslations(nsOrOptions)`, `getLocale()`, `getFormatter()`, `getMessages()`. Mặc định `"en"`; `afterEach` đặt lại `"en"`.
  - `translateIssue(t: (key) => string, message: string): string` — `message` bắt đầu bằng `validation.` và có trong từ điển → bản dịch; ngược lại trả nguyên `message`. `t` là translator gốc (không namespace) từ `useTranslations()`.
  - `scripts/i18n-scan.mjs <path…> [--exclude <path>]…`: in `file:line: text` cho mỗi chuỗi cứng trong `.jsx`/`.js` (text node JSX bắt đầu bằng chữ cái; giá trị chuỗi của `placeholder`, `aria-label`, `title`, `alt`, `label`; đối số chuỗi của `toast.*`), bỏ qua dòng có `i18n-ignore` và các token trong danh sách cho phép (`CodeDev`, `EXP`, `Premium`, tên hạng ở Global Constraints); exit 1 nếu có dòng.
  - Namespace `catalog`: nhãn dùng chung của danh mục (level `beginner|intermediate|advanced`, access `free|premium`, trạng thái khóa `inProgress|completed|notStarted|enrolled`, loại nội dung `article|video|code|quiz`). Namespace `validation`: rỗng lúc đầu (Task 5 và các task có form điền). Namespace `errors`: chữ của `app/[locale]/not-found.jsx`, `error.jsx`, `403`.

- [ ] **Step 1: Cắt nhánh** `git switch -c feat/i18n-ui` từ `feat/i18n-routing`.
- [ ] **Step 2: Viết test hỏng**
  - `messages.test.js`: với mỗi namespace trong `messages/en/index.js`: tập khóa (đệ quy) của en bằng của vi; mỗi khóa có cùng tập tên tham số ICU (dùng `@formatjs/icu-messageformat-parser` có sẵn trong cây phụ thuộc của next-intl, hoặc regex `\{(\w+)` nếu không import được); không giá trị rỗng; `vi` không có giá trị trùng hệt `en` dài quá 3 từ (bắt chỗ quên dịch) trừ khóa liệt kê trong `messages/untranslated.json` (mảng đường dẫn khóa, mặc định `[]`).
  - `translateIssue.test.js`: `"validation.emailRequired"` có trong từ điển → bản dịch; `"Something"` → `"Something"`; `"validation.unknownKey"` → nguyên khóa.
  - `scan.test.js`: file tạm có `<p>Hello world</p>` → 1 dòng; `<p>{t("x")}</p>` → 0; `<p>Hello</p> {/* i18n-ignore: brand */}` cùng dòng → 0; `placeholder="Search..."` → 1.
- [ ] **Step 3: Chạy** `npx vitest run __tests__/i18n` → FAIL.
- [ ] **Step 4: Làm theo Interfaces.** Ghi `GLOSSARY.md` (bảng en → vi): course → khóa học; lesson → bài học; chapter/module → chương; challenge → thử thách; quiz → bài trắc nghiệm; coding challenge → bài tập lập trình; hint → gợi ý; test case → ca kiểm thử; roadmap → lộ trình; step (roadmap) → bước; leaderboard → bảng xếp hạng; points → điểm; level → cấp; enroll → đăng ký học; sign in → đăng nhập; sign up → đăng ký tài khoản; sign out → đăng xuất; free → miễn phí; instructor → giảng viên; progress → tiến độ; settings → cài đặt; profile → hồ sơ; notifications → thông báo; messages → tin nhắn; contacts → danh bạ; feedback → góp ý; order → đơn hàng; checkout → thanh toán; giọng văn: "bạn", câu ngắn, không dùng "quý khách".
- [ ] **Step 5: Chạy** `npx vitest run __tests__/i18n` → PASS; `npx vitest run __tests__/ui __tests__/learning __tests__/chat` → PASS (setup toàn cục không làm hỏng test cũ; test nào đang tự `vi.mock("next-intl")` vẫn thắng); `npm run build` → exit 0.
- [ ] **Step 6: Commit** `feat(i18n): namespace message files, test intl setup, string scanner`.

---

### Task 2: Vỏ trang

**Sở hữu:** `components/ui/*` trừ `dashboard.jsx` và `notificationCenter.jsx`; `components/layouts/*`, `components/templates/*`, `components/realtime/*`, `components/shadcn/*` (chỉ `aria-label`, `sr-only`); `app/[locale]/not-found.jsx`, `app/[locale]/error.jsx`, `app/[locale]/403/*`, `app/[locale]/layout.jsx`. Namespace: `navigation` (đã có), `common` (đã có), `errors`, `shell`.
**Test vi (bước B):** render `Navbar` (mock session như `__tests__/ui` đang làm) → thấy "Trang chủ" trong breadcrumb và "Tài khoản" (aria-label nút menu); render `PageNotFound` → "Không tìm thấy trang" và "Lỗi 404. …".
**Ghi chú:** sidebar (`components/layouts/homeLayout.jsx`) dùng các khóa `navigation.*` sẵn có; nhãn nhóm sidebar (Workspace, Resources, Community) vào `shell`. `level.jsx` (hộp thoại lên cấp, thanh EXP) thuộc task này.

### Task 3: Trang công khai — landing, danh mục khóa học, trang khóa học

**Sở hữu:** `components/index.js`, `components/course/**`, `app/[locale]/(shell)/page.jsx`, `app/[locale]/(shell)/course/**`, `app/[locale]/course/**`. Namespace: `landing`, `courses`; dùng `catalog`.
**Test vi:** render danh mục với dữ liệu mock → "Danh mục khóa học" và "{count} khóa học" ra "36 khóa học"; render thẻ khóa → nhãn level "Nâng cao" qua `catalog`.
**Thêm (Review Focus 3):** `generateMetadata` của `/course` và `/course/[id]`: title "Danh mục khóa học | CodeDev" trên vi (giữ tên khóa học tiếng Anh); test gọi `generateMetadata({ params: Promise.resolve({ locale: "vi" }) })` của trang `/course` và khẳng định title.

### Task 4: Roadmap, giới thiệu, trợ giúp

**Sở hữu:** `components/roadmap/**`, `components/about/**`, `components/help/**`, `app/[locale]/roadmap/**`, `app/[locale]/(shell)/roadmap/**`, `app/[locale]/(shell)/about/**`, `app/[locale]/(shell)/help/**`. Namespace: `roadmap`, `about`, `help`.
**Test vi:** trang chi tiết roadmap → "Lộ trình học" và "Bước {n}"; trang trợ giúp → tiêu đề mục đầu tiên đã dịch.

### Task 5: Đăng nhập, đăng ký, onboarding, form chung

**Sở hữu:** `components/auth/**`, `components/onboarding/**`, `app/[locale]/auth/**`, `app/[locale]/onboarding/**`, `lib/definition.js`, `components/ui/feedback.jsx` (chỉ phần hiển thị lỗi form). Namespace: `auth` (đã có, mở rộng), `onboarding`, `validation`.
**Ghi chú:** mọi `message` trong `lib/definition.js` đổi thành khóa `validation.<tên>` (ví dụ `validation.usernameRequired`, `validation.passwordMin`, `validation.emailInvalid`); server (`app/api/user/signup/route.js`) vẫn nhận lỗi là khóa — trả nguyên cho client như hiện nay. Form hiển thị `translateIssue(t, error.message)`. `settings` và `feedback` dùng schema này: Task này đổi phần hiển thị lỗi trong `components/settings/settingsPage.jsx` và `components/ui/feedback.jsx` sang `translateIssue` (chỉ dòng hiển thị lỗi).
**Test vi (Review Focus 2):** render form đăng nhập, submit rỗng → thấy "Vui lòng nhập tên đăng nhập" (bản dịch của `validation.usernameRequired`), và không thấy chuỗi nào bắt đầu bằng `validation.`.

### Task 6: Mua khóa học, thanh toán, đơn hàng

**Sở hữu:** `components/commerce/**`, `app/[locale]/checkout/**`, `app/[locale]/(shell)/orders/**`, `lib/validation/premium.js`. Namespace: `commerce`.
**Test vi:** nút mua → "Mua với giá {price}"; trang đơn hàng → "Đơn hàng và điểm". Giá dùng formatter theo locale (`₫249.000` trên vi).

### Task 7: Góc học tập và trang học

**Sở hữu:** `components/learning/learningPage.jsx`, `components/learning/course.jsx`, `components/learning/[id]/*.jsx` (không gồm thư mục `challenges`), `app/[locale]/learning/**`, `app/[locale]/(shell)/learning/**`. Namespace: `learning`, `lesson` (đã có).
**Test vi:** danh sách → "Góc học tập của tôi"; thanh tiến độ → "{done}/{total} bài học" ra "1/8 bài học".

### Task 8: Thử thách, trắc nghiệm, workspace

**Sở hữu:** `components/learning/[id]/challenges/**`. Namespace: `challenge`, `workspace` (đã có, mở rộng).
**Test vi:** bài trắc nghiệm → "Nộp bài"; bài lập trình → "Chạy code" và "Ca kiểm thử".

### Task 9: Trang chủ đã đăng nhập, bảng xếp hạng, hồ sơ

**Sở hữu:** `components/home/**`, `components/ui/dashboard.jsx`, `components/ranking/**`, `components/profile/**`, `app/[locale]/(shell)/home/**`, `app/[locale]/(shell)/ranking/**`, `app/[locale]/(shell)/profile/**`. Namespace: `home`, `ranking`, `profile`; xóa namespace `dashboard` cũ nếu không còn dùng.
**Test vi:** dashboard → "Chào mừng trở lại" và "Cấp {level}"; bảng xếp hạng → "Bảng xếp hạng" và "30 ngày qua".

### Task 10: Cài đặt và thông báo

**Sở hữu:** `components/settings/**` (trừ dòng hiển thị lỗi form Task 5 đã đổi), `components/notifications/**`, `components/ui/notificationCenter.jsx`, `app/[locale]/(shell)/settings/**`, `app/[locale]/(shell)/notifications/**`. Namespace: `settings` (đã có, mở rộng), `notification` (đã có).
**Ghi chú:** chữ thông báo lưu sẵn trong DB lúc tạo giữ nguyên (spec 3, ngoài phạm vi); chỉ khung giao diện được dịch. Xóa các khóa `settings.contentLanguage*` (thiết kế cũ, không dùng).
**Test vi:** trang cài đặt → "Cài đặt" và tên tab đầu; chuông thông báo rỗng → "Không có thông báo".

### Task 11: Blog, tin nhắn, danh bạ

**Sở hữu:** `components/blog/**`, `components/chat/**`, `components/contact/**`, `app/[locale]/(shell)/blog/**`, `app/[locale]/(shell)/messages/**`, `app/[locale]/(shell)/contact/**`, `lib/validation/{blog,chat,social,team}.js`. Namespace: `blog`, `chat`, `contact`.
**Ghi chú:** chỉ khung giao diện; bài viết, bình luận, tin nhắn giữ nguyên.
**Test vi:** hộp thư rỗng → câu trống đã dịch; khung soạn tin → placeholder đã dịch; danh sách blog → "Bài viết mới".

---

### Task 12: Bật tự chuyển ngôn ngữ, SEO trang tĩnh, dọn việc còn treo

**Files:**
- Modify: `i18n/routing.js`, `__tests__/auth/proxyLocale.test.js`, `app/[locale]/layout.jsx`, các trang `/`, `/course`, `/roadmap`, `/about`, `/help`, `app/sitemap.js`, `__tests__/blog/sitemap.test.js`, `components/ui/localeSwitcher.jsx`, `__tests__/ui/localeSwitcher.test.jsx`, `components/layouts/appDocument.jsx`, `app/global-not-found.jsx`, `docs/superpowers/specs/2026-11-19-multilingual-design.md`, `docs/superpowers/plans/2026-11-19-multilingual-step1-routing.md` (dòng ~109)
- Create: `lib/localization/alternates.js`

**Interfaces:**
- Produces: `localeAlternates(path: string): { canonical: string, languages: Record<"en"|"vi"|"x-default", string> }` trong `lib/localization/alternates.js`; dùng `siteOrigin()` và `withLocale`.

- [ ] **Step 1: Viết test hỏng**
  - `proxyLocale.test.js`: thay ca "ignores Accept-Language while detection is off" và "no NEXT_LOCALE cookie" bằng: `/course/x` + `Accept-Language: vi-VN,vi;q=0.9`, không cookie → redirect `/vi/course/x`; cùng request + cookie `NEXT_LOCALE=en` → không redirect; không `Accept-Language` → không redirect; `/vi/course/x` → response có `set-cookie` chứa `NEXT_LOCALE=vi` với `Max-Age=31536000`.
  - `__tests__/i18n/alternates.test.js`: `localeAlternates("/course")` → canonical `https://codedev.example/course` khi `NEXTAUTH_URL=https://codedev.example`, languages `{ en: ".../course", vi: ".../vi/course", "x-default": ".../course" }`; `localeAlternates("/")` → vi `.../vi`.
  - `sitemap.test.js`: năm trang tĩnh có `alternates.languages.vi`; không URL `/vi/course/<id>` hay `/vi/blog/<slug>` nào.
  - `localeSwitcher.test.jsx`: các mục là `menuitemradio` với `aria-checked="true"` cho locale hiện tại; tên truy cập của nút chứa chữ hiển thị ("English").
- [ ] **Step 2: Chạy → FAIL.**
- [ ] **Step 3: Làm**
  - `i18n/routing.js`: `localeDetection: true`, `localeCookie: { maxAge: 31536000 }`, cập nhật comment.
  - Năm trang tĩnh: `generateMetadata` thêm `alternates: localeAlternates(path)` và `robots: { index: true, follow: true }` (ghi đè `noindex` của layout). Các trang khác trên `/vi` giữ `noindex` của layout. *(Lệch spec 6.5: trang `/vi` chưa có nội dung dịch dùng `noindex` thay cho canonical về URL tiếng Anh; cùng mục đích, ít sửa hơn. Ghi lại trong spec 6.5.)*
  - `app/sitemap.js`: năm trang tĩnh có `alternates.languages` (en, vi); khóa học và blog giữ nguyên.
  - `localeSwitcher.jsx`: `DropdownMenuRadioGroup` + `DropdownMenuRadioItem` (có sẵn trong `components/shadcn/dropdown-menu`); `aria-label` đổi thành `${t("language")}: ${nativeName}`; nhãn chữ `hidden sm:inline`.
  - `appDocument.jsx`, `global-not-found.jsx`: bỏ `<title>CodeDev</title>` cứng; `app/[locale]/layout.jsx`, `app/admin/layout.jsx` (giữ `generateMetadata` admin), `app/studio/layout.jsx` (nếu có): `title: { default: "CodeDev", template: "%s" }` hoặc tương đương sao cho mỗi trang chỉ có một `<title>`.
  - Spec: mục 6.1 ghi đã bật detection + cookie; 6.5 ghi lệch ở trên; 8 đánh dấu bước 2 xong; 12 thêm "Server Action và Route Handler không đọc locale vì lỗi API giữ tiếng Anh (spec 3); khi cần thì nhận `locale` qua tham số". Plan bước 1 dòng ~109: sửa cho khớp dòng 16.
- [ ] **Step 4: Chạy** test của bước 1 → PASS; `npx vitest run __tests__/auth __tests__/i18n __tests__/ui __tests__/blog` → PASS.
- [ ] **Step 5: Kiểm toàn nhánh:** `node scripts/i18n-scan.mjs app/[locale] components contexts hooks router --exclude components/admin` → không dòng nào; `npm run lint` (42); `npm test` (toàn bộ, foreground, một lần); `npm run build` exit 0, `/[locale]/course/[id]` vẫn `◐`.
- [ ] **Step 6: Kiểm trình duyệt** (dev server sẵn có trên :3000, tài khoản đã đăng nhập trong Chrome của chủ dự án; không đăng xuất, không nhập mật khẩu): duyệt `/vi`, `/vi/course`, một trang khóa học, `/vi/learning/<id>`, một bài trắc nghiệm, `/vi/settings`, `/vi/ranking`, `/vi/blog`, `/vi/messages` ở 1440 px và 375 px; ghi mọi chữ tiếng Anh còn sót và mọi chỗ vỡ layout; sửa trong cùng task; console không lỗi. Chụp màn hình `/vi/home` và `/vi/course` (375 px).
- [ ] **Step 7: Commit** `feat(i18n): enable locale detection, static-page hreflang, switcher a11y`.
