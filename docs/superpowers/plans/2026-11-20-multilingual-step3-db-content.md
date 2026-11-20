# Đa ngôn ngữ — Bước 3: nội dung dịch trong DB Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tên / khái niệm / mô tả khóa học, tên chương, tên bài và tên danh mục hiện tiếng Việt trên `/vi` khi khóa có bản dịch đã xuất bản; thiếu thì rơi về tiếng Anh từng trường.

**Architecture:** Bốn bảng `*_translations` (khóa chính ghép, trạng thái ở cấp khóa học). Bản dịch đi từ file nội dung `content/courses/<course>/course.<locale>.json` qua seed, giống nội dung tiếng Anh; admin chỉ xuất bản / gỡ. Đường đọc nhận `locale`, JOIN qua các hàm dựng SQL dùng chung trong `db/localization.db.js`; `locale = 'en'` giữ nguyên câu SQL cũ. Cache Redis theo locale, tag Next.js dùng chung theo khóa học.

**Tech Stack:** PostgreSQL (`db/tools/migrate.mjs`), Next.js 16.4.6 Cache Components, next-intl 4.15.1, Redis, Vitest (integration tests dùng Postgres local).

**Spec:** `docs/superpowers/specs/2026-11-19-multilingual-design.md` — mục 6.3, 6.4, 6.5, 6.6, 6.7, 8 bước 3, 9. Bước 1–2 đã xong trên nhánh `feat/i18n-ui`.

## Global Constraints

- Làm trên nhánh `feat/i18n-content` cắt từ đầu `feat/i18n-ui`.
- Schema đúng spec 6.3: `catalog.course_translations (course_id, locale, title, concept, description, status 'draft'|'published' default 'draft', source_hash, translated_by, updated_at, PK(course_id, locale))`, `course.module_translations (module_id, locale, title, source_hash, updated_at, PK)`, `course.lesson_translations (lesson_id, locale, title, content_source, source_hash, updated_at, PK)`, `catalog.category_translations (category_id, locale, name, description, updated_at, PK)`; `locale <> 'en'`; cột chữ cho phép NULL; `CREATE EXTENSION IF NOT EXISTS unaccent`.
- Reset DB local cho 032 đã được chủ dự án đồng ý (2026-11-20). Chỉ DB của `.env.local`; in nguyên văn lệnh SQL vào report trước khi chạy; không đụng dữ liệu khác.
- Bản dịch của khóa (hàng course + mọi hàng module/lesson của khóa) chỉ được đọc khi `course_translations.status = 'published'`. Từng trường: `COALESCE(NULLIF(bản_dịch, ''), bản_gốc)`. Bản dịch danh mục không có trạng thái.
- `locale = 'en'` không JOIN gì thêm; câu SQL tiếng Anh giống hệt trước bước này.
- Seed tạo hàng `course_translations` mới với `status = 'draft'` và **không bao giờ** đổi `status` hàng đã có. Khóa không có file dịch: seed không đụng bảng dịch của khóa đó.
- Route API nhận `?locale=`, kiểm bằng `isSupportedLocale`, giá trị lạ coi như `en`; không đoán từ cookie / header.
- Tag Next.js `course:<id>` dùng chung mọi locale (không đổi `cacheTags.course`, `revalidateCoursePage`). Khóa Redis chứa locale; xóa cache của một khóa học = xóa khóa của **mọi** locale.
- Ngoài phạm vi (giữ tiếng Anh): đơn hàng, quyền truy cập, roadmap, lịch sử XP, hồ sơ, social, team, thông báo, thân bài học (bước 4), challenge / quiz.
- Admin giữ tiếng Anh; admin không sửa chữ bản dịch khóa học.
- Test DB: chạy foreground, một tiến trình vitest một lúc. Lint 42 lỗi sẵn, không thêm. Commit kết thúc bằng dòng attribution của phiên.

## Review Focus

1. **Bản nháp lọt ra ngoài:** chương/bài có hàng dịch nhưng khóa ở `draft` → vẫn phải hiện tiếng Anh. Test ở Task 3.
2. **Trường rỗng:** bản dịch có `title = ''` hoặc `NULL` → rơi về tiếng Anh, không hiện chuỗi rỗng. Test ở Task 3.
3. **Cache chéo locale:** đọc `vi` rồi `en` cùng khóa học không được trả nhầm bản. Sửa khóa học / xuất bản bản dịch phải xóa cache cả hai locale. Test ở Task 4.
4. **Phân trang sort theo title ở `vi`:** không lặp, không sót qua ranh trang (lỗi 6 cũ). Test ở Task 3.
5. **Tìm kiếm không dấu:** gõ "lap trinh" trên `/vi` ra khóa có title dịch "Lập trình…". Test ở Task 3.

---

### Task 1: Chốt chặn namespace cho từng trang (việc treo từ bước 2)

**Files:** Create `__tests__/i18n/namespaceCoverage.test.js`; Modify (nếu cần) `i18n/clientMessages.js`.

- [ ] Viết test: duyệt đồ thị import (tĩnh + `import()` động) của mọi `page` / `layout` / `error` / `not-found` / `global-*` dưới `app/` (trừ `app/studio`), gom các lời gọi `useTranslations("<ns>…")` trong module client, so với namespace gốc (`ROOT_NAMESPACES`, hoặc `ADMIN_NAMESPACES` cho `app/admin`) cộng danh sách `PageMessages` của file và các layout cha; fail kèm tên trang + namespace thiếu. `useTranslations()` không namespace: chỉ chấp nhận khi mọi `t("…")` trong file đó thuộc namespace có sẵn (đọc chuỗi khóa đầu tiên).
- [ ] Chạy: PASS trên cây hiện tại (bước 2 đã đủ). Kiểm test thật sự bắt lỗi: tạm xóa một namespace khỏi một `PageMessages` → FAIL, rồi hoàn lại.
- [ ] Commit `test(i18n): every page ships the namespaces its client code uses`.

### Task 2: Migration 032 viết lại, reset DB local, test schema

**Files:** Modify `db/migrations/20261119_032_multilingual_foundation.sql` (chưa có trên nhánh này — tạo mới với đúng tên đó); Create `__tests__/localization/translations.integration.test.js`.

- [ ] Viết test tích hợp (DB local): bốn bảng tồn tại với PK ghép; `locale = 'en'` bị từ chối; `status` ngoài `draft|published` bị từ chối; xóa khóa học kéo theo hàng dịch (CASCADE) cho cả module/lesson; `unaccent('Lập trình') = 'Lap trinh'`.
- [ ] Viết file 032 theo spec 6.3 (BEGIN/COMMIT như các migration khác).
- [ ] Reset DB local (lệnh in vào report trước khi chạy):
  ```sql
  BEGIN;
  DROP TABLE IF EXISTS catalog.category_translations, challenge.question_option_translations, challenge.question_translations,
      challenge.challenge_hint_translations, challenge.challenge_test_case_translations, challenge.challenge_translations,
      course.lesson_translations, course.module_translations, catalog.course_translations, profile.user_preferences CASCADE;
  DROP TRIGGER IF EXISTS trg_course_source_content_changed ON catalog.course;
  DROP SCHEMA IF EXISTS localization CASCADE;
  DELETE FROM public.schema_migrations WHERE version = '20261119_032';
  COMMIT;
  ```
  rồi `npm run db:migrate`. Trước khi chạy, kiểm các bảng dịch đều 0 hàng; nếu có hàng thì dừng, báo BLOCKED.
- [ ] Chạy test → PASS. `node db/tools/migrate.mjs --dry-run` → "up to date".
- [ ] Commit `feat(i18n): translation tables migration`.

### Task 3: Đường đọc khóa học theo locale (tầng DB)

**Files:** Create `db/localization.db.js`; Modify `db/course.db.js` (`getCourseDetails`, `getCourseList`, `getCourseFilterOptions`, `getLearning` và truy vấn chương/bài của trang học), `db/user.db.js` (`getCourseProgress`), `db/onboarding.db.js` (`getRecommendationCandidates`); Test `__tests__/localization/courseReads.integration.test.js`.

**Interfaces — Produces** (`db/localization.db.js`):
- `translatedCourse({ alias, localeParam })` → `{ join: string, field(column): string, isTranslated: string }` — `join` là `LEFT JOIN catalog.course_translations <t> ON <t>.course_id = <alias>.id AND <t>.locale = $<localeParam> AND <t>.status = 'published'`; `field("title")` → `COALESCE(NULLIF(<t>.title, ''), <alias>.title)`; `isTranslated` → biểu thức boolean.
- `translatedModule({ alias, courseTranslationAlias, localeParam })`, `translatedLesson({ … })` → `{ join, field(column) }`, chỉ áp bản dịch khi khóa đã xuất bản (điều kiện qua alias bản dịch khóa hoặc `EXISTS`).
- `translatedCategory({ alias, localeParam })` → `{ join, field(column) }` (không trạng thái).
- Mỗi hàm đọc DB nhận thêm tham số `locale` (mặc định `"en"`); `en` → không gọi các hàm trên.
- `getCourseDetails` trả thêm cột `is_translated` (boolean; `false` khi `en`).
- Trang học: `content_source` của bài = `COALESCE(lt.content_source, lesson.content_source)` (NULL → bài tiếng Anh; bước 4 điền).

- [ ] Viết test tích hợp (fixture: 1 khóa xuất bản có bản dịch `published`, 1 khóa có bản dịch `draft`, 1 khóa không bản dịch, 1 danh mục có bản dịch): các ca Review Focus 1, 2, 4, 5; `en` trả nguyên văn tiếng Anh và (spy `sql`) không có chuỗi `_translations` trong câu SQL; `is_translated` đúng; tên danh mục trong filter options dịch; recommendation candidates và course progress trả title dịch.
- [ ] Chạy → FAIL. Làm. Chạy → PASS; `npx vitest run __tests__/learning __tests__/lists` vẫn PASS.
- [ ] Commit `feat(i18n): locale-aware course reads`.

### Task 4: Service, cache, API, client, trang khóa học

**Files:** Modify `services/course.service.js`, `services/onboarding*` (cache candidates theo locale), `services/admin.service.js`, `services/adminCatalog.service.js`, `services/adminRating.service.js`, `services/courseRating.service.js` (chỉ chỗ `redis.del`), `lib/cacheKeys.js`, `lib/cachedData.js`, `app/api/course/course-details/route.js`, `app/api/course/courses/route.js` (và route khác của trang học / filter nếu đọc tên), `clients/course.client.js`, `queries/course.query.js`, các component gọi query khóa học, `app/[locale]/course/[id]/page.jsx`, `app/[locale]/(shell)/page.jsx` (shelf), `components/course/**` (dòng báo chưa có bản dịch), `messages/{en,vi}/course.json`; Test `__tests__/localization/courseCache.test.js` + mở rộng test i18n khóa học.

**Interfaces — Produces:**
- `cacheKeys.courseDetailsPublic(courseId, locale)`, `cacheKeys.courseFilterOptions(locale)`, `cacheKeys.recommendationCandidates(locale)`; `cacheKeys.courseDetailsAllLocales(courseId): string[]`, `cacheKeys.courseFilterOptionsAllLocales(): string[]`, `cacheKeys.recommendationCandidatesAllLocales(): string[]`. Khóa list: locale chỉ trong hash.
- `getPublicCourse(courseId, locale)`, `getShelfCourses(limit, locale)` trong `lib/cachedData.js` (locale là tham số → nằm trong khóa cache; tag `course:<id>` như cũ).
- `courseClient.getDetails(courseId, { locale })`, `courseClient.getList(params, { locale })`; query keys luôn kèm locale.
- Thông báo `course.untranslatedNotice` (vi: "Khóa học này chưa có bản tiếng Việt.") hiện trên trang khóa học `/vi` khi `is_translated === false`.

- [ ] Test: Review Focus 3 (spy redis: đọc vi rồi en → hai khóa khác nhau; `invalidate` khóa học → `del` nhận mảng khóa mọi locale); route `?locale=xx` → coi như `en`; client gửi đúng `locale`.
- [ ] Làm; sửa năm chỗ `redis.del` dùng mảng mọi locale. Ghi rõ trong report: seed (`content/tools/*`) hiện không xóa cache → giữ nguyên.
- [ ] Chạy `npx vitest run __tests__/localization __tests__/i18n __tests__/lists __tests__/rating __tests__/premium` → PASS; `npm run build` → `/[locale]/course/[id]` vẫn `◐`.
- [ ] Commit `feat(i18n): course pages, APIs and caches per locale`.

### Task 5: SEO có điều kiện cho trang khóa học

**Files:** Modify `app/[locale]/course/[id]/page.jsx` (`generateMetadata`), `app/sitemap.js`, `lib/cachedData.js` hoặc `db/course.db.js` (`getTranslatedCourseIds(locale)`), `__tests__/blog/sitemap.test.js`.

- [ ] Test: khóa có bản dịch `vi` đã xuất bản → metadata `/vi/course/<id>` có `robots index`, canonical chính nó, `alternates.languages` en/vi/x-default; khóa chưa có → giữ `noindex` của layout, không alternates; sitemap chỉ thêm `/vi/course/<id>` cho khóa đã dịch.
- [ ] Làm; cập nhật dòng "lệch" ở spec 6.5 (course nay theo đúng spec). Chạy test → PASS. Commit `feat(i18n): course hreflang and sitemap for translated courses`.

### Task 6: File dịch + seed

**Files:** Modify `content/tools/build-seed.mjs`, `content/README.md`; Create `content/tools/translations.mjs` (đọc + kiểm file dịch), `__tests__/content/translationsSeed.test.js`.

**Interfaces — Produces:**
- File `content/courses/<course>/course.<locale>.json` (locale thuộc `SUPPORTED_LOCALES` trừ `en`; KHÔNG trùng `course.local.json`): `{ "title", "concept", "description", "modules": [{ "orderIndex", "title", "lessons": [{ "sanityId", "title" }] }] }`; trường nào thiếu → không dịch trường đó.
- `loadTranslations(courseDir): Array<{ locale, data }>` và `translationSql(course, translations): string[]` trong `content/tools/translations.mjs`; `build-seed.mjs` nối các câu này vào seed.
- `source_hash` = `computeSourceHash` (`lib/localization/hash.utils.js`) của trường tiếng Anh tương ứng (course: title+concept+description; module: title; lesson: title).

- [ ] Test (không DB, kiểm chuỗi SQL): khóa có `course.vi.json` → upsert course/module/lesson với `status 'draft'` chỉ trong nhánh INSERT, `ON CONFLICT … DO UPDATE` không chạm `status`; module khớp theo `order_index`, lesson theo `content_source = sanityId`; khóa không có file → không câu nào; `orderIndex` / `sanityId` không tồn tại trong `course.json` → `loadTranslations` ném lỗi rõ ràng; `course.local.json` bị bỏ qua.
- [ ] Làm; thêm mục "Bản dịch" vào `content/README.md`. Chạy test → PASS. Commit `feat(i18n): course translation files in the content seed`.

### Task 7: Admin — trạng thái bản dịch khóa học và tên danh mục

**Files:** Create `app/api/admin/translations/route.js`, `services/adminTranslation.service.js`, `db/adminTranslation.db.js`; Modify `components/admin/courses/courseDetail.jsx`, `components/admin/catalog/catalogPage.jsx`, `app/api/admin/catalog/[kind]/[id]/route.js` (hoặc route mới cho bản dịch danh mục), `services/adminCatalog.service.js`; Test `__tests__/admin/translations.test.js`.

**Interfaces — Produces:**
- `GET /api/admin/translations?courseId=<public_id>` → `{ success, data: [{ locale, status, modules: { translated, total }, lessons: { translated, total }, outdated: boolean, updatedAt }] }`; `POST` body `{ courseId, locale, status: "draft"|"published" }` → hàng đã cập nhật; quyền `["admin.read", "catalog.update"]`, `csrf: true`; sau POST: `redis.del(...cacheKeys.courseDetailsAllLocales(id), ...filter, ...candidates)` + `revalidateCoursePage(id)` + ghi audit như các action admin khác.
- `outdated` = có ít nhất một hàng (course/module/lesson) mà `source_hash` khác hash hiện tại của bản tiếng Anh.
- Danh mục: sửa tên / mô tả theo locale trong trang catalog admin (upsert `catalog.category_translations`), xóa cache filter options mọi locale.

- [ ] **Trước khi viết UI:** chạy skill `ui-consistency:finding-patterns` trên các trang admin hiện có (courseDetail, catalog) và làm theo checklist nó ra.
- [ ] Test: quyền (thiếu `catalog.update` → 403), POST đổi trạng thái + xóa cache + audit, GET tính `outdated` đúng khi tiếng Anh đổi, locale `en` hoặc lạ → 400.
- [ ] Làm. Chạy `npx vitest run __tests__/admin __tests__/localization` → PASS. Commit `feat(admin): course translation status and category names per locale`.

### Task 8: Dịch nội dung các khóa học

**Files:** Create `content/courses/<course>/course.vi.json` cho mọi khóa trong `content/courses/` (37 thư mục).

- [ ] Với mỗi khóa: dịch `title`, `concept`, `description`, mọi tên chương và tên bài sang tiếng Việt theo `messages/GLOSSARY.md` (giữ nguyên tên công nghệ, lệnh, tên file, mã; giọng "bạn"; ngắn gọn như bản gốc). Khóa chỉ có `outline` (chưa có `modules`): chỉ dịch cấp khóa.
- [ ] `node content/tools/build-seed.mjs content/courses/<course>` cho mọi khóa không lỗi (test Task 6 bắt khớp `orderIndex` / `sanityId`).
- [ ] Commit theo lô (≤10 khóa / commit) `content(i18n): vi translations for <n> courses`.

### Task 9: Áp seed local, xuất bản thử, kiểm toàn nhánh

- [ ] Áp seed lên DB local theo cách `content/README.md` mô tả (chỉ local). Kiểm `SELECT count(*) FROM catalog.course_translations` = số khóa, toàn bộ `draft`.
- [ ] Xuất bản bản dịch của 3 khóa qua API admin (nếu phiên trình duyệt có quyền admin) hoặc `UPDATE catalog.course_translations SET status = 'published' WHERE …` trên DB local; ghi lại cách đã dùng.
- [ ] `npm run lint` (42), `npm test` (toàn bộ, một tiến trình), `npm run build` (`◐` cho `/[locale]/course/[id]`).
- [ ] Trình duyệt (Claude in Chrome, localhost:3000, chỉ đọc ngoài các bước xuất bản ở trên): `/vi/course` (tên khóa dịch, tìm "lap trinh"), một khóa đã xuất bản và một khóa chưa (dòng báo chưa có bản tiếng Việt), trang học của khóa đã dịch (tên chương/bài), `/vi/home` shelf + gợi ý, tên danh mục trong bộ lọc, `/course` tiếng Anh không đổi, `/sitemap.xml`, metadata hreflang của khóa đã dịch; admin: vùng Translations hiện đúng trạng thái.
- [ ] Commit nếu có sửa.
