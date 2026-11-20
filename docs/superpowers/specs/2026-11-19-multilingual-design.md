# Hệ thống đa ngôn ngữ (en + vi) — thiết kế

Date: 2026-11-19. Status: chờ duyệt. Thay cho bản "Multilingual Architecture Specification for CodeDev" (bản gốc viết như cho dự án trống; bản này viết theo code đang có).

## 1. Mục đích

Chủ dự án muốn CodeDev có **hệ thống đa ngôn ngữ**: hiện chạy tiếng Anh (bản gốc) và tiếng Việt, thêm ngôn ngữ sau không phải đổi schema hay cấu trúc route. Lý do kinh doanh cụ thể chủ dự án chưa nêu.

Hệ thống gồm hai phần độc lập về dữ liệu nhưng chung một locale:

- **Chữ giao diện** (nút, nhãn, thông báo trong trang): nằm trong file từ điển, đi theo bản build.
- **Nội dung học** (tên khóa học, mô tả, tên chương, tên bài, thân bài): nằm trong DB và CMS, dịch theo từng bản ghi, thiếu thì rơi về tiếng Anh.

## 2. Hiện trạng (đọc từ working tree ngày 2026-11-19)

Bản spec gốc đã được code dở, **chưa commit**: 16 file sửa, 20 file mới (~1.500 dòng). Migration `20261119_032_multilingual_foundation.sql` **đã chạy trên DB local**; mọi bảng dịch đang 0 hàng (`localization.languages` có 2 hàng seed).

Phần đã có và dùng được: `next-intl@4.15.1` đã cài và gắn plugin trong `next.config.js`; `i18n/routing.js` (`localePrefix: "as-needed"`), `i18n/request.js`, `i18n/navigation.js`; `messages/en.json` + `messages/vi.json` (11 namespace, ~100 khóa); đường đọc course (`db/course.db.js`, `services/course.service.js`) đã LEFT JOIN bảng dịch.

Lỗi trong phần đang dở, phải sửa trong đợt này:

| # | Lỗi | Chỗ |
|---|-----|-----|
| 1 | **Trang course tiếng Anh không còn được làm mới.** `getPublicCourse` gắn tag `course:<id>:en`; bốn service cũ gọi `revalidateCoursePage(courseId)` làm mới tag `course:<id>`. Hai tag không trùng. | `lib/cachedData.js:35`, `lib/pageCache.js:19`; caller: `services/admin.service.js:59`, `adminRating.service.js:57`, `course.service.js:21`, `courseRating.service.js:103` |
| 2 | **Redis bản `vi` không bị xóa khi sửa khóa học.** Các caller cũ `redis.del(cacheKeys.courseDetailsPublic(courseId))` giờ chỉ xóa key `en`. Tương tự `courseFilterOptions()`. | cùng bốn service + `adminCatalog.service.js:12` |
| 3 | **`/vi/...` trả 404.** `proxy.js` bỏ prefix để kiểm tra quyền nhưng trả `NextResponse.next()` trên URL gốc; không có `app/[locale]`. | `proxy.js` |
| 4 | **Sitemap và hreflang quảng bá URL 404** (`/vi/course/...`, `/vi/blog/...`). | `app/sitemap.js`, `app/course/[id]/page.jsx` |
| 5 | **Khóa cache không giới hạn.** `?locale=` đi thẳng vào khóa Redis (`cache:course:<id>:<locale>:details`) mà không kiểm tra; mỗi giá trị lạ tạo một khóa mới. | `app/api/course/course-details/route.js`, `courses/route.js` |
| 6 | **Phân trang sai khi sort theo title ở `vi`.** Giá trị cursor lấy `ct.title` của hàng ngoài thay vì bản dịch của hàng cursor. | `db/course.db.js` (nhánh `lastId` + `order`) |
| 7 | **next-intl chưa nối.** Không có provider, 0 lần gọi `useTranslations`, `<html lang='en'>` cứng; `messages/*.json` chưa ai đọc. 274 file `.jsx` còn chữ cứng. | `app/layout.jsx` |
| 8 | **`generateMetadata` đọc `searchParams.locale`**, kéo metadata trang course ra khỏi phần prerender tĩnh; thân trang lại gọi `loadCourse(id)` không locale. | `app/course/[id]/page.jsx` |
| 9 | `LocaleSwitcher` đọc cookie lúc render (lệch hydration), dùng `next/navigation` thay `i18n/navigation`, nhãn `aria-label` cứng. | `components/ui/localeSwitcher.jsx` |
| 10 | `loadList` trả cả `data` lẫn `items` (cùng một mảng); khóa list của user nối `:locale` trong khi hash đã chứa locale. | `services/course.service.js` |

Chỗ spec gốc lệch dự án: đường dẫn `.ts`, `src/`, `shared/localization/` (repo là JS, không có `src/`); file `.down.sql` (repo không có migration lùi); cột `challenge_translations.instructions` (bảng `challenge.challenges` không có cột đó); test đặt ở `__tests__/i18n/*.ts` (thực tế `__tests__/localization/*.js`).

## 3. Mục tiêu, ngoài phạm vi, phản mục tiêu

**Mục tiêu**

1. `/vi/...` chạy cho mọi trang người học; URL tiếng Anh hiện có không đổi.
2. Giao diện người học hiển thị đúng ngôn ngữ của URL.
3. Tên/mô tả khóa học, tên chương, tên bài, tên danh mục có bản dịch; thiếu trường nào thì trường đó hiện tiếng Anh.
4. Thân bài học có bản dịch qua CMS; thiếu thì hiện bản tiếng Anh.
5. Thêm ngôn ngữ thứ ba = thêm mã vào một file cấu hình + một file từ điển + các hàng dịch. Không migration, không sửa route.
6. Sửa cả mười lỗi ở mục 2.

**Ngoài phạm vi đợt này** (thiết kế không chặn, làm khi có nội dung dịch)

- Dịch challenge, quiz, hint, tên test case, roadmap.
- Ngôn ngữ của email, push, thông báo trong app; lưu ngôn ngữ ưa thích vào tài khoản.
- Dịch thông báo lỗi từ API (`message` trong envelope lỗi vẫn tiếng Anh).
- Giao diện admin và `/studio` (giữ tiếng Anh).
- Nội dung do người dùng viết: blog, bình luận, chat, hồ sơ.
- Starter code, test assertion, output của runner, tên ngôn ngữ lập trình (`catalog.language`): không bao giờ dịch.

**Phản mục tiêu** (làm được về kỹ thuật nhưng tính là hỏng)

- URL tiếng Anh đang sống bị đổi, hoặc bị redirect với bất kỳ ai không có trình duyệt tiếng Việt (ngoại lệ duy nhất là tự chuyển ngôn ngữ ở 6.1).
- Trang course mất prerender tĩnh / Cache Components.
- Sửa nội dung tiếng Anh mà một bản ngôn ngữ nào đó còn cache cũ quá TTL thông thường.
- Sitemap hoặc hreflang trỏ tới URL 404 hoặc tới trang `vi` có nội dung y hệt trang `en`.

## 4. Ràng buộc

- Next.js 16.4.6, `cacheComponents: true`, `partialPrefetching: true` (`docs/rendering-strategy-plan.md`). Trong phạm vi `"use cache"` không đọc được `headers()` / `cookies()`.
- `proxy.js` đang làm bốn việc phải giữ nguyên hành vi: chặn admin khi tắt, 404 thật cho id không tồn tại (`lib/pageExistence.js`), kiểm tra quyền theo `auth/route.config.js`, CSP cho admin.
- Ghi phía admin vẫn là route handler bọc `apiRoute` (theo `2026-11-10-api-vs-action-boundary-design.md`); quyền qua `requirePermission`.
- Migration chạy bằng `db/tools/migrate.mjs`, một file một transaction, không có file lùi.
- Thân bài học: Sanity (production, staging), Payload (local) — `lib/lessonContent.js`, `docs/payload-cms.md`.
- `catalog.language` là ngôn ngữ **lập trình**. Mọi tên mới cho ngôn ngữ tự nhiên dùng chữ `locale`.

## 5. Các hướng đã xét

| Hướng | URL | Được | Mất |
|-------|-----|------|-----|
| **A. Prefix chỉ cho ngôn ngữ phụ** *(chủ dự án chọn)* | `/course/x` = en, `/vi/course/x` = vi | URL cũ, link trong email, callback auth, SEO hiện có giữ nguyên. Locale là route param nên prerender tĩnh theo từng ngôn ngữ. `i18n/routing.js` đã đặt sẵn. | Chuyển toàn bộ trang người học vào `app/[locale]/`; đổi `Link`/`redirect` sang bản của `i18n/navigation`. |
| B. Prefix cho mọi ngôn ngữ (spec gốc khuyên) | `/en/course/x`, `/vi/course/x` | Đối xứng. | Cùng chi phí với A, cộng redirect mọi URL đang sống. Không được gì hơn A. |
| C. Không prefix, locale theo cookie | một URL hai ngôn ngữ | Ít sửa nhất. | Công cụ tìm kiếm chỉ thấy `en`. Đọc cookie làm trang course hết prerender tĩnh. |

Chọn A.

## 6. Thiết kế

### 6.1 Locale và route

**Một locale, lấy từ URL.** Locale điều khiển cả chữ giao diện lẫn nội dung học. Không tách `ui_locale` / `content_locale`: tách thì nội dung phụ thuộc người xem chứ không phụ thuộc URL, cache theo URL hết đúng.

**Nguồn sự thật duy nhất:** `lib/localization/locale.config.js` giữ `SUPPORTED_LOCALES`, `DEFAULT_LOCALE`, `LOCALE_LABELS`, `isSupportedLocale`. `i18n/routing.js` đọc từ đó. Bỏ bảng `localization.languages` (trùng với file này).

**Cấu trúc `app/`**

```
app/
├── [locale]/            mọi trang người học
│   ├── layout.jsx       root layout: <html lang={locale}>, provider, từ điển
│   ├── (shell)/…        22 trang hiện có
│   ├── auth/ checkout/ course/ learning/ onboarding/ roadmap/ 403/
│   ├── error.jsx  not-found.jsx
├── admin/               root layout riêng, tiếng Anh
├── studio/              root layout riêng
├── api/                 không đổi
├── global-not-found.jsx  robots.js  sitemap.js
```

`app/layout.jsx` hiện tại tách thành một component vỏ dùng chung (theme script, font, `Provider`, `AuthSessionWatcher`, `ViewportReset`) cho ba root layout. Đi từ trang người học sang admin là tải lại cả trang; chấp nhận.

**`proxy.js`**

1. Tách prefix locale ra `normalizedPath` (đã code).
2. Chạy bốn việc hiện có trên `normalizedPath` (đã code).
3. Đường admin / studio: trả như cũ, không qua next-intl.
4. Đường còn lại: trả response của middleware next-intl (`createMiddleware(routing)`) thay cho `NextResponse.next()`. Middleware này rewrite ngầm `/course/x` thành `/en/course/x` và redirect `/en/course/x` về `/course/x`.
5. Mọi redirect do proxy tự phát (`/403`, `/auth`, trang xác minh email) giữ prefix locale của request.
6. Bỏ header tự chế `x-codedev-locale` và hai cookie tự chế `cd_locale`, `cd_content_locale`.

Thứ tự trong proxy: mọi nhánh trả sớm của bốn việc hiện có (404, redirect, 403) chạy **trước** middleware next-intl; chỉ nhánh "cho qua" mới gọi nó. Tên file, export và runtime của `proxy.js` không đổi; import vẫn là `next-intl/middleware`.

**Đọc locale phía server:** `i18n/request.js` lấy locale từ `next/root-params` (`rootParams.locale()`), kiểm bằng `hasLocale`, sai thì `notFound()`. Ở cây không có `[locale]` (admin, studio) hàm này trả `undefined`: dùng `DEFAULT_LOCALE`. Không dùng `setRequestLocale` (API cũ, không chạy với Cache Components). `app/[locale]/layout.jsx` phải có `generateStaticParams`; `dynamicParams = false` không dùng được với Cache Components nên locale lạ bị chặn bằng `notFound()` lúc chạy. Route handler và server action không đọc được root-params: nhận locale qua tham số.

**Tự chuyển ngôn ngữ** *(chủ dự án chốt)*: người dùng có trình duyệt tiếng Việt mở link không prefix (kể cả link trong email) được chuyển sang `/vi/...`; ai chọn lại English thì được nhớ. Dùng cơ chế có sẵn của next-intl: cookie `NEXT_LOCALE` + `Accept-Language`. `localeCookie` (`maxAge` một năm; mặc định của v4 là cookie phiên) và `localeDetection` cùng bật ở cuối bước 2; trước đó `localeCookie: false`, để next-intl không ghi sẵn `NEXT_LOCALE` (cookie này đè `Accept-Language` khi detection bật). Không viết resolver riêng. Xóa `lib/localization/locale.resolver.js` và test của nó.

Chỉ bật khi chữ giao diện đã dịch xong (hết bước 2). Trước đó `localeDetection: false` để không ai bị đẩy vào trang `/vi` toàn chữ Anh. Bot tìm kiếm không gửi `Accept-Language` nên vẫn thấy URL tiếng Anh.

*Đã bật (2026-11-20, cuối bước 2):* `i18n/routing.js` có `localeDetection: true`, `localeCookie: { maxAge: 31536000 }`. Test: `__tests__/auth/proxyLocale.test.js` (Accept-Language `vi` không cookie chuyển sang `/vi/...`; cookie `NEXT_LOCALE=en` thắng; trang `/vi` ghi cookie một năm).

**Điều hướng:** trong `app/[locale]/` và component người học, `Link`, `redirect`, `useRouter`, `usePathname` lấy từ `@/i18n/navigation` (76 file import `next/link`, 48 file import `next/navigation`, 12 lời gọi `redirect(`). Component admin giữ `next/link`. `auth/route.config.js` và `lib/pageExistence.js` không đổi vì chúng nhận đường đã bỏ prefix.

**`LocaleSwitcher`:** `useLocale()` cho giá trị hiện tại; đổi bằng `router.replace(pathname, { locale })` của `i18n/navigation`. Không tự đọc/ghi cookie.

### 6.2 Chữ giao diện

- Từ điển: `messages/<locale>.json`, một namespace một vùng giao diện (`common`, `navigation`, `auth`, `course`, `lesson`, `challenge`, `workspace`, `notification`, `settings`, thêm khi cần). Tiếng Anh là bản đủ; khóa thiếu ở `vi` hiện tiếng Anh.
- Server component: `getTranslations`. Client component: `useTranslations`, qua `NextIntlClientProvider` đặt trong `app/[locale]/layout.jsx`.
- Trong phạm vi `"use cache"` (`lib/cachedData.js`, `lib/hydrate.js`, `components/ui/footer.jsx`): locale truyền vào như tham số và gọi `getTranslations({ locale, namespace })`. Không dựa vào việc đọc ngầm (xem mục 12).
- `NextIntlClientProvider` của v4 tự nhận từ điển từ server; mặc định gửi cả file cho client. Cắt theo namespace khi file lớn là việc của người build.
- Chữ tiếng Anh trong từ điển lấy nguyên văn từ JSX hiện tại; đợt này không viết lại câu chữ.
- Ngày giờ và số: chỗ nào đang format thì chuyển sang formatter theo locale khi chạm tới file đó; không rà riêng.

Thứ tự bóc chữ, mỗi bước ship được riêng: (1) vỏ — navbar, sidebar, footer, 404, 403; (2) trang công khai — index, danh mục course, trang course, roadmap, about, help; (3) auth, onboarding, checkout; (4) trang học và workspace; (5) phần còn lại của `(shell)` — home, profile, settings, ranking, khung blog, messages, notifications, orders.

### 6.3 Nội dung dịch

**Schema** (thay nội dung migration 032; xem 6.7)

```sql
-- Trạng thái nằm ở cấp khóa học: bật/tắt bản dịch của cả khóa bằng một hàng.
CREATE TABLE catalog.course_translations (
    course_id    bigint      NOT NULL REFERENCES catalog.course(id) ON DELETE CASCADE,
    locale       varchar(10) NOT NULL CHECK (locale ~ '^[a-z]{2,3}(-[A-Z]{2})?$' AND locale <> 'en'),
    title        text,
    concept      text,
    description  text,
    status       varchar(20) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
    source_hash  varchar(64) NOT NULL,
    translated_by bigint REFERENCES identity.users(id) ON DELETE SET NULL,
    updated_at   timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (course_id, locale)
);

CREATE TABLE course.module_translations (
    module_id   bigint      NOT NULL REFERENCES course.module(id) ON DELETE CASCADE,
    locale      varchar(10) NOT NULL CHECK (locale <> 'en'),
    title       text,
    source_hash varchar(64) NOT NULL,
    updated_at  timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (module_id, locale)
);

CREATE TABLE course.lesson_translations (
    lesson_id      bigint      NOT NULL REFERENCES course.lesson(id) ON DELETE CASCADE,
    locale         varchar(10) NOT NULL CHECK (locale <> 'en'),
    title          text,
    content_source text,          -- id tài liệu CMS của bản dịch; NULL = dùng thân bài tiếng Anh
    source_hash    varchar(64) NOT NULL,
    updated_at     timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (lesson_id, locale)
);

CREATE TABLE catalog.category_translations (
    category_id integer     NOT NULL REFERENCES catalog.category(id) ON DELETE CASCADE,
    locale      varchar(10) NOT NULL CHECK (locale <> 'en'),
    name        text,
    description text,
    updated_at  timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (category_id, locale)
);

CREATE EXTENSION IF NOT EXISTS unaccent;
```

So với migration đang có: khóa chính ghép thay `bigserial id` + `UNIQUE` + index riêng (khóa chính đã phủ đúng phép tra); bỏ enum bốn trạng thái, trigger, `localization.languages`, `profile.user_preferences`, năm bảng challenge/quiz, cột `reviewed_by` / `published_at`; cột chữ cho phép NULL để rơi về tiếng Anh từng trường.

**Nguồn của bản dịch: file nội dung, không phải form admin.** Tên khóa, chương, bài hiện được seed từ `content/courses/<course>/course.json` (`content/tools/build-seed.mjs` ghi đè title mỗi lần chạy; `content/README.md` gọi thư mục này là nguồn sự thật). Bản dịch đi cùng đường:

- Mỗi khóa thêm một file dịch theo locale cạnh `course.json` (title, concept, description của khóa; title của từng chương và bài, khớp theo `orderIndex` / `sanityId`).
- Seed upsert các hàng `*_translations` kèm `source_hash` tính từ bản tiếng Anh cùng lần chạy. Hàng `course_translations` mới được tạo với `status = 'draft'`; seed **không bao giờ** đổi `status` của hàng đã có (giống cách `publish_status` của khóa do admin giữ).
- Khóa không có file dịch: seed không đụng tới bảng dịch của khóa đó.
- Seed chạy theo từng môi trường như hiện nay, nên local / staging / production có bản dịch khi chạy seed ở đó.

**Quy tắc phục vụ**

- Bản dịch của một khóa (hàng course + mọi hàng module/lesson của khóa đó) chỉ được đọc khi `course_translations.status = 'published'`.
- Từng trường: `COALESCE(NULLIF(bản_dịch, ''), bản_gốc)`.
- Bản dịch danh mục không có trạng thái: lưu là hiện.
- **Bản dịch cũ vẫn được phục vụ.** Khi bản tiếng Anh đổi, bản dịch đã xuất bản tiếp tục hiện; admin thấy nhãn "outdated". "Outdated" = `source_hash` lưu lúc dịch khác hash hiện tại của các trường gốc (`lib/localization/hash.utils.js`), tính lúc đọc ở admin. Không có trigger, không có trạng thái thứ ba.
- Response chi tiết khóa học thêm một cờ `is_translated` (boolean). Giao diện `vi` hiện một dòng báo "khóa học này chưa có bản tiếng Việt" khi cờ sai. Bỏ object `localization` của spec gốc và `lib/localization/fallback.service.js` cùng test của nó.

**Đường đọc phải nhận locale** (đều là câu SQL người học thấy tên khóa/chương/bài/danh mục):

- `courseDb.getCourseDetails`, `getCourseList` (đã dở; sửa theo mô hình trạng thái mới và lỗi 6), `getCourseFilterOptions` (tên danh mục).
- `userDb.getCourseProgress`, `userDb.getOverview` (trang chủ: thẻ "học tiếp" và danh sách khóa; view `learning.user_progress` chỉ có tiếng Anh nên nhánh khác `en` JOIN lại `catalog.course` và `catalog.category`), `onboardingDb.getRecommendationCandidates`.
- Đường trang học (tên chương, tên bài, và `content_source` của bài): `COALESCE(lt.content_source, lesson.content_source)`.
- `lib/cachedData.js`: `getShelfCourses`, `getPublicCourse` nhận `locale`.

`locale = 'en'` không JOIN gì thêm: câu SQL tiếng Anh giữ nguyên như trước đợt này.

Đoạn JOIN + biểu thức `COALESCE` cho course / module / lesson viết **một lần** thành hàm dựng SQL dùng chung (đặt trong `db/localization.db.js`), các câu query gọi lại. Lý do: danh sách trên chưa phải mọi chỗ hiện tên khóa/bài.

**Chỗ cố ý chưa dịch ở bước 3** (trang `/vi` sẽ hiện tên tiếng Anh ở đây; dùng hàm chung để dịch ở lượt sau): đơn hàng và quyền truy cập (`db/commerce.db.js`), danh sách khóa trong roadmap (`db/roadmap.js`), lịch sử XP (`db/experience.db.js`), hồ sơ, social, team. Thông báo lưu sẵn chữ lúc tạo nên thuộc phần "ngoài phạm vi".

**Để sang bước 4:** locale của route thân bài học (`/api/course/learning`, `/api/course/lesson-starter` chưa truyền locale; nhánh locale của `courseDb.getLearning` có sẵn nhưng chưa ai gọi tới bước 4) và tiêu đề H1 của bài lấy từ tài liệu CMS. **Giữ tiếng Anh:** tên khóa tiên quyết trong gợi ý khóa học (`db/onboarding.db.js`) và câu lý do gợi ý.

**API:** client truyền `?locale=` lấy từ `useLocale()`. Route kiểm tra bằng `isSupportedLocale`, giá trị lạ coi như `en`. Route không đoán locale từ cookie hay `Accept-Language`: cùng URL thì cùng kết quả. Khóa query phía client luôn chứa locale (`[...courseKeys.details(id), locale]`, kể cả `en`) để dữ liệu prefetch trên server khớp với lần đọc trên client; các `invalidateQueries` hiện có theo tiền tố vẫn trúng.

**Tìm kiếm:** nhánh `en` giữ nguyên. Nhánh khác `en` tìm trên `COALESCE(ct.title, c.title)` và `c.instructor`, bọc `unaccent()` hai vế để gõ không dấu vẫn ra. Không index: danh mục vài chục khóa, quét tuần tự đủ nhanh. Ghi chú `shortcut:` trong code, nâng cấp khi danh mục lên hàng nghìn.

**Thân bài học:** bản dịch là một tài liệu CMS riêng, id của nó nằm ở `lesson_translations.content_source`. `lib/lessonContent.js` vốn cache theo id tài liệu nên không cần đổi khóa cache: hoàn lại chữ ký `cacheKeys.lessonContent(sourceId)` một tham số, webhook Sanity hiện có vẫn xóa đúng.

Nguồn của thân bài dịch là một file narrative theo locale cạnh `lesson.source.mjs` trong thư mục bài. `build-lesson.mjs` dựng thêm tài liệu CMS cho locale đó với id suy ra từ `sanityId` của bài gốc + locale; các công cụ đẩy (`push-lesson.mjs`, `push-lesson-payload.mjs`, `payload-sync.mjs`) đẩy cả tài liệu này; seed ghi id đó vào `lesson_translations.content_source`. Bài không có file narrative dịch thì cột này NULL. Khối `challengeEmbed` trong bài dịch trỏ cùng challenge với bài gốc (challenge chưa dịch ở đợt này).

### 6.4 Cache

**Tag của Next.js:** mọi bản ngôn ngữ của một khóa mang chung tag `course:<id>`. Hoàn lại `cacheTags.course(courseId)` và `revalidateCoursePage(courseId)` về một tham số. Bốn caller cũ không phải sửa, và sửa xong là hết lỗi 1. Xuất bản/sửa bản dịch cũng gọi `revalidateCoursePage(courseId)`.

**Redis:** khóa chứa locale (`cache:course:<id>:<locale>:details`, `cache:course:filters:<locale>`). Thêm vào `lib/cacheKeys.js` hai hàm trả **mảng khóa của mọi locale** cho một khóa học và cho filter options; năm chỗ `redis.del(...)` ở lỗi 2 chuyển sang dùng mảng đó. Khóa list: locale chỉ nằm trong hash, bỏ tham số `locale` thừa và đuôi `:locale` thừa.

**Prerender:** `app/[locale]/layout.jsx` có `generateStaticParams` trả mọi locale; ba trang đang có `generateStaticParams` (course, roadmap, blog) sinh thêm theo locale.

### 6.5 SEO

- `<html lang>` theo locale.
- Trang tĩnh có giao diện đã dịch (`/`, `/course`, `/roadmap`, `/about`, `/help`): canonical là chính nó; `alternates.languages` liệt kê mọi locale + `x-default` trỏ bản tiếng Anh.
- Trang course: bản `vi` chỉ được coi là trang riêng khi khóa có bản dịch đã xuất bản. Có: canonical là chính nó, có hreflang hai chiều, có trong sitemap. Không: canonical trỏ URL tiếng Anh, không hreflang, không vào sitemap.
- Blog và hồ sơ: nội dung giống nhau ở mọi locale nên bản `vi` canonical về URL tiếng Anh, không hreflang. Bỏ `alternates` của blog trong `app/sitemap.js`.
- `generateMetadata` lấy locale từ `params`, không đọc `searchParams`.
- *Lệch khi làm bước 2 (2026-11-20):* năm trang tĩnh trên dùng `localeAlternates(path, locale)` (`lib/localization/alternates.js`) và `robots: { index: true }`, có `alternates.languages` trong sitemap. Các trang `/vi` khác (course, blog, hồ sơ…) chưa có nội dung dịch nên giữ `noindex` của `app/[locale]/layout.jsx` thay cho canonical trỏ URL tiếng Anh: cùng mục đích (Google không coi bản `/vi` là trang riêng), ít sửa hơn. Course nay theo đúng spec (bước 3, 2026-11-20): `generateMetadata` của `/[locale]/course/[id]` chỉ đặt `robots: { index: true }` + canonical + hreflang khi `is_translated`, trang tiếng Anh của khóa đó cũng liệt kê bản `vi`; khóa chưa dịch giữ `noindex` của layout, không `alternates` (canonical về URL tiếng Anh vẫn chưa làm). Sitemap thêm `/vi/course/<id>` cho khóa đã dịch (`getTranslatedCourseIds`, tag `catalog`).
- *Cache dùng chung (2026-11-20):* phản hồi thay đổi theo cookie `NEXT_LOCALE` / header `Accept-Language` (proxy chọn locale khi URL không có tiền tố), nên một cache HTML dùng chung đặt phía trước (CDN, reverse proxy) phải thêm `Vary: Cookie, Accept-Language` hoặc bỏ qua cache cho các phản hồi đó. Hiện chưa có cache dùng chung nên chưa làm.

### 6.6 Admin

Admin **không sửa chữ** của bản dịch khóa học (chữ đến từ file nội dung, form admin sẽ bị seed ghi đè). Trang chi tiết khóa học trong admin (`components/admin/courses/courseDetail.jsx`) thêm một vùng **Translations** chỉ gồm: mỗi locale một dòng với trạng thái (`draft` / `published`), số chương/bài đã có bản dịch trên tổng số, nhãn "outdated" khi có hàng lệch hash, và nút xuất bản / gỡ xuất bản.

Tên danh mục (`catalog.category`) không đi qua file nội dung mà do admin quản lý: trang catalog của admin thêm ô nhập tên và mô tả theo locale.

API: giữ `app/api/admin/translations/route.js`, quyền `["admin.read", "catalog.update"]`, `csrf: true`. `GET` trả trạng thái bản dịch của một khóa; `POST` đổi `status`. Nhận khóa học bằng `public_id` (bỏ kiểu `id::text = $1 OR public_id = $1`). Sau khi đổi trạng thái: xóa mảng khóa Redis của khóa học và gọi `revalidateCoursePage`. Seed ghi bản dịch xong cũng phải làm hai việc này như nó đang làm với nội dung tiếng Anh; nếu hiện seed không xóa cache thì giữ nguyên hành vi đó và ghi rõ trong plan.

Vùng này là giao diện mới: trước khi viết, chạy bước tìm mẫu giao diện của dự án (ui-consistency) trên các trang admin hiện có.

### 6.7 Migration

Migration 032 chưa commit và chỉ chạy ở local *(chủ dự án xác nhận)*, bảng dịch 0 hàng. Viết lại nội dung file 032 theo 6.3, rồi đưa DB local về trạng thái trước 032 bằng một lệnh SQL chạy tay (drop các bảng dịch, `profile.user_preferences`, trigger + function, schema `localization`; xóa hàng `20261119_032` trong `public.schema_migrations`) và chạy lại `npm run db:migrate`.

Lệnh reset là thao tác xóa trên DB local: người build đưa nguyên văn lệnh cho chủ dự án xem và chờ đồng ý trước khi chạy.

## 7. Số phận code đang dở

| File | Xử lý |
|------|-------|
| `i18n/routing.js`, `i18n/navigation.js`, `i18n/request.js`, `messages/*.json`, plugin trong `next.config.js`, `lib/localization/hash.utils.js` + test | Giữ |
| `lib/localization/locale.config.js` | Giữ danh sách locale, nhãn, `isSupportedLocale`; bỏ tên cookie/header tự chế |
| `proxy.js` | Giữ phần tách prefix; thêm bước 3–6 của 6.1 |
| `components/ui/localeSwitcher.jsx` | Viết lại theo 6.1 |
| `db/course.db.js`, `services/course.service.js`, `queries/course.query.js`, `clients/course.client.js`, hai route `app/api/course/*` | Sửa theo 6.3, 6.4 |
| `lib/cacheKeys.js`, `lib/pageCache.js`, `lib/cachedData.js` | Sửa theo 6.4 |
| `app/sitemap.js`, `app/course/[id]/page.jsx` | Sửa theo 6.5; trang chuyển vào `app/[locale]/` |
| `db/localization.db.js`, `services/localization.service.js`, `app/api/admin/translations/route.js` | Thu gọn theo 6.3, 6.6; bỏ phần languages và user preferences |
| `db/migrations/20261119_032_multilingual_foundation.sql` | Viết lại theo 6.7 |
| `__tests__/localization/translations.integration.test.js` | Viết lại theo schema mới (bỏ ca trigger) |
| `lib/localization/locale.resolver.js`, `lib/localization/fallback.service.js`, `lib/localization/index.js`, hai file test tương ứng, `app/api/user/preferences/route.js` | Xóa |

## 8. Thứ tự làm

Mỗi bước kết thúc ở trạng thái ship được; bước sau không bắt buộc phải làm ngay.

1. **Route.** Dọn code dở theo mục 7 (phần không thuộc nội dung dịch), chuyển trang vào `app/[locale]/`, ba root layout, proxy, điều hướng, switcher, `<html lang>`. Kết quả: `/vi/...` chạy với chữ tiếng Anh; URL cũ không đổi; lỗi 1, 3, 4, 5, 7, 8, 9 hết.
2. **Chữ giao diện**, theo năm lượt ở 6.2. Xong lượt cuối thì bật `localeDetection` (6.1). *Xong (2026-11-20, nhánh `feat/i18n-ui`).*
3. **Nội dung dịch trong DB.** Migration, file dịch + seed, đường đọc, cache, API, vùng Translations của admin (trạng thái + nút xuất bản), tên danh mục, SEO có điều kiện. Lỗi 2, 6, 10 hết.
4. **Thân bài học**: file narrative theo locale, dựng và đẩy tài liệu CMS, seed ghi `content_source`.

## 9. Test

- `proxy`: khi tự chuyển ngôn ngữ bật, request không prefix có `Accept-Language: vi` và không cookie được chuyển sang `/vi/...`; có cookie `NEXT_LOCALE=en` thì không; không có `Accept-Language` thì không. Khi tắt, không request nào bị chuyển. `/vi/admin` không lọt qua kiểm tra admin; `/vi/course/<id không tồn tại>` trả 404; redirect `/403` và `/auth` giữ prefix; `/en/x` redirect về `/x`.
- Route API: `?locale=` lạ được coi là `en` và không tạo khóa Redis mới.
- Tích hợp DB (theo mẫu file tích hợp hiện có): thiếu bản dịch thì ra tiếng Anh; bản nháp không được phục vụ; một trường NULL chỉ rơi riêng trường đó; chương/bài chỉ dịch khi khóa đã xuất bản; xóa khóa học kéo theo bản dịch; phân trang sort theo title ở `vi` không lặp, không sót qua ranh trang.
- Seed: khóa có file dịch sinh đúng các câu upsert; chạy lại không đổi `status` của hàng đã xuất bản; khóa không có file dịch không sinh câu nào cho bảng dịch.
- Cache: sửa khóa học xóa khóa Redis của **mọi** locale; `revalidateCoursePage` trúng tag mà `getPublicCourse` gắn, ở cả hai locale.
- Từ điển: mọi khóa của `vi.json` có trong `en.json` và ngược lại (một test đọc hai file).
- Sitemap: không URL `vi` nào cho khóa chưa có bản dịch xuất bản.
- Kiểm tra bằng trình duyệt sau bước 1: `/course/<id>` và `/vi/course/<id>` đều 200, `<html lang>` đúng, đổi ngôn ngữ giữ nguyên trang đang xem, trang course vẫn prerender (kiểm trong output của `next build`).

## 10. Quyết định của người viết spec

Chủ dự án chốt: mục tiêu (hệ thống đa ngôn ngữ, en + vi); hướng A; tự chuyển sang `/vi` theo trình duyệt, chỉ bật sau khi dịch xong giao diện; migration 032 chỉ chạy ở local nên viết lại file 032. Các điểm dưới đây người viết spec tự quyết, đã nêu với chủ dự án ở bước chọn hướng trừ khi ghi "mới":

1. Một locale cho cả giao diện và nội dung.
2. Admin và `/studio` giữ tiếng Anh, nằm ngoài `[locale]`.
3. Đợt đầu chỉ có bảng dịch cho course, module, lesson, category.
4. Hai trạng thái `draft` / `published`; "outdated" tính từ hash; bản dịch cũ vẫn phục vụ; không trigger.
5. *(mới)* Trạng thái đặt ở cấp khóa học, chương và bài đi theo khóa.
6. *(mới)* Bỏ bảng `localization.languages`; danh sách locale nằm trong code.
7. *(mới)* Bỏ `profile.user_preferences` và `/api/user/preferences`; ghi nhớ ngôn ngữ bằng cookie của next-intl. Lưu vào tài khoản để dành cho đợt làm email/thông báo theo ngôn ngữ.
8. *(mới)* Bỏ object `localization` trong response, thay bằng một cờ `is_translated`.
10. *(mới)* Blog và hồ sơ ở `/vi` canonical về URL tiếng Anh.
11. *(mới, từ vòng reviewer)* Chữ của bản dịch đến từ file nội dung + seed, theo đúng đường của nội dung tiếng Anh; admin chỉ xuất bản / gỡ. Bỏ form dịch song song trong admin của spec gốc.
12. *(mới, từ vòng reviewer)* Bước 3 dịch các đường đọc liệt kê ở 6.3; đơn hàng, roadmap, lịch sử XP, hồ sơ, social, team hiện tên tiếng Anh cho tới lượt sau.

## 11. Để người build quyết

- Câu `SELECT` của `getCourseDetails`: liệt kê cột tường minh (như đang dở) hay cách khác, miễn không trả hai cột `title`.
- Cách chia component vỏ dùng chung cho ba root layout.
- Tên namespace và khóa trong từ điển ngoài những cái đã có.
- Hình dạng payload của `app/api/admin/translations`.
- Tên và hình dạng file dịch của khóa và file narrative dịch của bài; cách suy ra id tài liệu CMS của bản dịch; tham số dòng lệnh của `content/tools/*`.
- Khóa cũ có `"existing": true` trong `course.json` nhận bản dịch theo cùng cơ chế hay cần nhánh riêng.
- Gửi cả từ điển cho client hay cắt theo namespace.

## 12. Đã kiểm chứng và chưa kiểm chứng

Đọc từ tài liệu và mã nguồn next-intl 4.15.1 ngày 2026-11-19, **chưa chạy thử trong repo**:

- Cache Components được hỗ trợ qua `next/root-params` (cần Next ≥ 16.3; repo đang 16.4.6). Nguồn: next-intl.dev/blog/nextjs-root-params, issue amannn/next-intl#1493.
- `as-needed`: `/en/x` redirect về `/x`; đường không prefix được rewrite ngầm sang locale mặc định. Nguồn: next-intl.dev/docs/routing/configuration và mã nguồn middleware.
- Cách ghép vào proxy có sẵn: next-intl.dev/docs/routing/middleware.

Chưa kiểm chứng, phải thử ngay đầu bước 1 trước khi chuyển hàng loạt trang:

1. **`getTranslations` trong phạm vi `"use cache"`.** Tài liệu next-intl không nói. Thử: chuyển riêng `components/ui/footer.jsx` (đang `"use cache"`) sang `getTranslations({ locale, namespace })`, chạy `next build`, xác nhận footer vẫn nằm trong phần tĩnh ở cả hai locale. Nếu hỏng: component cached nhận chuỗi đã dịch qua props từ component cha.
2. **Ba root layout cùng `partialPrefetching`.** Thử: sau khi tách layout, đi qua lại giữa trang người học và admin, xác nhận vỏ `(shell)` vẫn giữ nguyên khi đi giữa các trang người học.
3. **Rewrite 404 của `lib/pageExistence`** (`/_not-found`) có còn trả đúng trang 404 khi request mang prefix `/vi`.

Ghi thêm khi xong bước 2: Server Action và Route Handler không đọc locale, vì thông báo lỗi API giữ tiếng Anh (mục 3); khi cần chữ theo locale thì nhận `locale` qua tham số.

### Kết quả phép thử (2026-11-19)

Chạy trên `npm run build` + `npm run start` (Next 16.4.6, next-intl 4.15.1).

1. **`getTranslations` trong `"use cache"`: QUA, phương án chính.** `Footer({ locale })` giữ `"use cache"` và gọi `getTranslations({ locale, namespace: "navigation" })` bên trong; build không báo lỗi dữ liệu động, `/en` và `/vi` vẫn `○` (tĩnh) và footer đã dịch nằm sẵn trong `en.html`/`vi.html`. Không cần phương án dự phòng (dịch ở `ShellLayout`). Lệch so với kế hoạch: link footer dùng `next/link` + `getPathname({ href, locale })` thay cho `Link` của next-intl, vì `Link` có prop `locale` luôn ép prefix (`/en/course`, proxy lại redirect về `/course`); `getPathname` theo đúng luật `as-needed` (`/course` cho en, `/vi/course` cho vi).
2. **Ba root layout cùng `partialPrefetching`: giữ vỏ qua, chuyển cây chưa kiểm.** Giữ vỏ `(shell)`: qua. Ở `/course` lưu `window.__shell = document.querySelector("header")`, bấm link Roadmap trên sidebar, sau đó `document.querySelector("header") === window.__shell` là `true`. Chuyển giữa cây người học và cây admin: chưa kiểm, vì chưa đăng nhập nên `/admin` chuyển về `/auth` (thuộc cây `[locale]`), root layout admin chưa được render. Sẽ kiểm ở Task 7 nếu có tài khoản admin thử nghiệm.
3. **Rewrite 404 khi có prefix `/vi`: QUA.** `/vi/course/does-not-exist` và `/course/does-not-exist` đều trả `404`, trình duyệt hiện trang "Page not found".
