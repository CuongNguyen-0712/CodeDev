# Đa ngôn ngữ — Bước 4: thân bài học dịch Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Trên `/vi`, bài học của khóa có bản dịch đã xuất bản hiện thân bài, tiêu đề H1, mô tả và tình huống bằng tiếng Việt khi bài có file narrative dịch; thiếu thì hiện bản tiếng Anh.

**Architecture:** Mỗi bài có thể có thêm `lesson.<locale>.mjs` cạnh `lesson.source.mjs` (cùng chữ ký hàm). `build-lesson.mjs --locale vi` dựng một tài liệu CMS riêng có id `localizedLessonId(sanityId, locale)`; công cụ đẩy đẩy mọi tài liệu của bài; seed ghi id đó vào `course.lesson_translations.content_source`. Đường đọc đã có sẵn từ bước 3 (`courseDb.getLearning` nhánh locale, `COALESCE(NULLIF(lt.content_source,''), lesson.content_source)`, chỉ khi bản dịch khóa `published`); bước này nối locale từ trang học → route → DB. Cache thân bài vẫn theo id tài liệu (`cacheKeys.lessonContent(sourceId)`), không đổi.

**Tech Stack:** Node ESM content tools (`content/tools/*.mjs`), Sanity (production/staging), Payload (local, `cms/`), Next.js 16 route handlers, React Query, next-intl, Vitest.

**Spec:** `docs/superpowers/specs/2026-11-19-multilingual-design.md` — mục 6.3 đoạn "Thân bài học" (dòng ~222–230), mục 8 bước 4, mục 11. Bước 1–3 đã xong trên `feat/i18n-content` (nhánh này cắt từ `f55a4f1c`).

## Global Constraints

- Nhánh `feat/i18n-lessons` cắt từ đầu `feat/i18n-content`.
- Id tài liệu dịch: `localizedLessonId(sanityId, locale)` = `` `${sanityId}-${locale}` `` (ví dụ `lesson-rdp-1-1-vi`). Không dùng dấu chấm: id Sanity có dấu chấm là "path id", không đọc được công khai. Một hàm duy nhất, dùng chung cho build-lesson, seed và test.
- File narrative dịch: `<lesson>/lesson.<locale>.mjs`, `locale` thuộc `SUPPORTED_LOCALES` trừ `en`. Cùng chữ ký `(helpers, { images }) => doc` như `lesson.source.mjs`; KHÔNG khai báo `_id`. Trường thiếu (`estimatedTime`, `environmentSetup`, `slug`) lấy từ bài tiếng Anh khi build.
- Khối `challenge(...)` trong bài dịch trỏ cùng `challenges.json` (challenge chưa dịch). Ảnh/video dùng cùng tên, chỉ dịch `alt`/`caption`.
- Seed: `lesson_translations.content_source` = id dịch khi và chỉ khi bài có `lesson.<locale>.mjs`; ngược lại không ghi cột này (giữ NULL / giá trị cũ không bị ghi đè bằng chữ rỗng). Không đổi `status`.
- Route `/api/course/learning` và `/api/course/lesson-starter` nhận `?locale=` qua `localeOrDefault` (`lib/localization/locale.config.js`); không đọc cookie/header. Quyền truy cập vẫn kiểm theo bài tiếng Anh (`learning_lesson()`).
- Chỉ đẩy lên Payload **local** (host localhost/127.0.0.1). Không đẩy Sanity production/staging trong plan này: đó là thao tác ngoài repo, chủ dự án tự chạy.
- Test DB: một tiến trình vitest một lúc, foreground. Lint 42 lỗi sẵn, không thêm. Commit kết thúc bằng dòng attribution của phiên. Không đụng các thay đổi chưa commit không thuộc plan (`lib/db.js`, `.env.example`, `docs/environments.md`, các spec/plan motion-layer và blog, `.impeccable/`).

## Review Focus

1. **Id lệch giữa seed và tài liệu đẩy lên CMS** → bài dịch 404 / rơi về tiếng Anh âm thầm. Test ở Task 1 + Task 2 (cùng hàm `localizedLessonId`).
2. **Bản dịch khóa còn `draft`** mà bài có `content_source` dịch → vẫn phải phục vụ thân tiếng Anh. Test ở Task 3.
3. **Bài dịch thiếu `environmentSetup`** → nút tải starter 404 cho người học `/vi`. Test ở Task 1 (build lấy từ bài gốc) và Task 3 (route starter với locale).
4. **Đổi ngôn ngữ trong cùng phiên** → React Query trả thân bài của locale cũ. Test ở Task 3 (query key kèm locale).
5. **Bài không có file dịch** trong khóa đã xuất bản → thân tiếng Anh, H1 tiếng Anh, không lỗi. Test ở Task 2 (seed không ghi cột) + Task 3.

---

### Task 1: Id dịch + build-lesson theo locale

**Files:** Create `lib/localization/lessonId.js`; Modify `content/tools/build-lesson.mjs`, `.gitignore`; Test `__tests__/content/buildLessonLocale.test.js` (theo mẫu `__tests__/content/buildLessonTarget.test.js`: thư mục bài tạm + `execFileSync`).

**Interfaces — Produces:**
- `localizedLessonId(sanityId: string, locale: string): string` → `` `${sanityId}-${locale}` ``; ném lỗi khi `locale` là `en` hoặc không thuộc `SUPPORTED_LOCALES`.
- `node content/tools/build-lesson.mjs <lessonDir> [--target sanity|payload] [--locale <vi>]` → với `--locale`, đọc `lesson.<locale>.mjs`, ghi `lesson.<target>.<locale>.json` = `{ _type: "lesson", published: true, ...doc, _id: localizedLessonId(<_id của lesson.source.mjs>, locale) }`, trong đó `estimatedTime`, `environmentSetup`, `slug` lấy từ bài gốc khi file dịch không có. Không có file → thoát mã khác 0 với thông báo rõ.
- `.gitignore`: thêm `/content/courses/*/*/lesson.sanity.*.json` và `/content/courses/*/*/lesson.payload.*.json`.

- [ ] Test: `localizedLessonId("lesson-rdp-1-1","vi") === "lesson-rdp-1-1-vi"`; `en` / `xx` ném lỗi. Build `--locale vi` trên bài tạm (gốc có `environmentSetup.starterAssetKey`, file dịch không có) → file `lesson.sanity.vi.json` có `_id` đúng, `environmentSetup` của gốc, `title` của bản dịch, `challengeEmbed.challengePublicId` giống gốc; `challenge("không-có")` trong file dịch → lỗi; thiếu `lesson.vi.mjs` → exit ≠ 0; build không `--locale` vẫn ra đúng file cũ (không đổi hành vi).
- [ ] Chạy → FAIL. Làm. Chạy → PASS cùng `__tests__/content`.
- [ ] Commit `feat(i18n): build translated lesson documents`.

### Task 2: Seed ghi content_source + công cụ đẩy

**Files:** Modify `content/tools/translations.mjs`, `content/tools/push-lesson.mjs`, `content/tools/push-lesson-payload.mjs`, `content/tools/payload-sync.mjs`, `content/tools/build-course.mjs`, `content/README.md` (mục layout dòng ~14–34, "Bản dịch" ~64–80 — bỏ câu "Chưa dịch thân bài học", Pipeline ~108–122), `docs/payload-cms.md` (một đoạn về tài liệu dịch); Test `__tests__/content/translationsSeed.test.js` (sửa assertion dòng ~84), test mới cho danh sách file đẩy.

**Interfaces — Consumes:** `localizedLessonId` (Task 1). **Produces:**
- `translationSql` ghi `content_source = localizedLessonId(sanityId, locale)` cho lesson có `<courseDir>/<lesson.folder>/lesson.<locale>.mjs` (folder lấy từ `course.json` `modules[].lessons[].folder`); có cột trong cả INSERT và `DO UPDATE`. Bài không có file: câu SQL như hiện nay (không có cột `content_source`).
- Một hàm dùng chung `lessonDocFiles(lessonDir, target): string[]` (đặt trong `content/tools/translations.mjs` hoặc file tool nhỏ cạnh nó) trả `lesson.<target>.json` + mọi `lesson.<target>.<locale>.json` có mặt; `push-lesson.mjs` và `push-lesson-payload.mjs` đẩy từng file trong danh sách (khóa theo `_id` / `sourceId` riêng của từng file).
- `build-course.mjs` và `payload-sync.mjs`: với mỗi bài, build thêm `--locale <l>` cho mọi `lesson.<l>.mjs` có mặt; `payload-sync` coi `lesson.<l>.mjs` là input khi so mtime và khi `--rebuild`.

- [ ] Test (không DB): seed cho bài có `lesson.vi.mjs` → `content_source` = `'lesson-x-vi'` trong INSERT và UPDATE; bài không file → không có `content_source`; `status` vẫn không bị chạm. `lessonDocFiles` trên thư mục tạm trả đúng danh sách theo thứ tự (gốc trước).
- [ ] Chạy → FAIL. Làm. Chạy `npx vitest run __tests__/content` → PASS. `node content/tools/build-seed.mjs content/courses/ai-agents-mcp` → seed không đổi byte (chưa có file dịch nào).
- [ ] Commit `feat(i18n): seed and push translated lesson documents`.

### Task 3: Trang học đọc theo locale

**Files:** Modify `app/api/course/learning/route.js`, `app/api/course/lesson-starter/route.js`, `services/course.service.js` (chỉ nếu cần chuyển `locale`), `clients/course.client.js`, `queries/course.query.js`, `keys/course.keys.js` (nếu key nằm đó), `components/learning/[id]/lessons.jsx`, `components/learning/[id]/lessonBrief.jsx`, `__tests__/i18n/learning.test.jsx` (mock), spec 6.3 dòng ~222 (bỏ mục "Để sang bước 4" đã làm); Test `__tests__/localization/lessonLocale.test.js` + một ca tích hợp DB trong `__tests__/localization/courseReads.integration.test.js`.

**Interfaces — Consumes:** `courseDb.getLearning({ userId, lessonId, locale })` (đã có, `db/course.db.js` ~437–462), `localeOrDefault`. **Produces:**
- `GET /api/course/learning?lessonId=&locale=` → thân của tài liệu dịch khi bản dịch khóa `published` và bài có `content_source` dịch; ngược lại thân tiếng Anh.
- `GET /api/course/lesson-starter?lessonId=&locale=` → dùng `environmentSetup.starterAssetKey` của tài liệu được chọn.
- `courseClient.getLearning({ lessonId, locale })`; `courseQueries.learning(lessonId, locale)` với key `[...courseKeys.learning(lessonId), locale]`; `lessons.jsx` truyền `useLocale()`; link starter trong `lessonBrief.jsx` thêm `&locale=`.

- [ ] Test: route nhận `?locale=vi` gọi `getLearning` với `locale: "vi"` và `getLessonContent` với `source` trả về; `?locale=xx` → `en`; không đọc cookie. Client gửi `locale`; query key khác nhau giữa `en` và `vi`. DB tích hợp: khóa có bản dịch `published` + `content_source` dịch → `source` = id dịch; cùng dữ liệu nhưng khóa `draft` → id tiếng Anh; bài không có `content_source` dịch → id tiếng Anh.
- [ ] Chạy → FAIL. Làm. Chạy `npx vitest run __tests__/localization __tests__/learning __tests__/i18n` → PASS.
- [ ] Commit `feat(i18n): learning page reads the lesson body in the page locale`.

### Task 4: Dịch thân bài của hai khóa đã xuất bản

Phạm vi: `redis-patterns` và `docker-nginx-ship-a-service` (bản dịch khóa đã `published` ở local). `javascript-async-architecture_2026100901` để sau: bài của nó là `"existing": true`, pipeline (`build-course`, `payload-sync`) bỏ qua. 33 khóa còn lại dịch thân bài ở lượt sau theo cùng cách. Sanity Studio sẽ hiện tài liệu dịch như một "Lesson" riêng (không có trường ngôn ngữ) — chấp nhận ở đợt này.

**Files:** Create `content/courses/redis-patterns/*/lesson.vi.mjs` (12 bài) và `content/courses/docker-nginx-ship-a-service/*/lesson.vi.mjs` (8 bài).

- [ ] Mỗi bài: dịch `title` (trùng với tiêu đề bài trong `course.vi.json`), `description`, `scenario`, mọi khối `content` (h2/h3/p/bullets/numbered/callout/quote, `alt`/`caption` của ảnh) theo `messages/GLOSSARY.md`; giữ nguyên code block, lệnh, tên file, tên công nghệ; giọng "bạn"; cùng thứ tự và số khối như bản gốc; cùng id challenge/ảnh/video. Không khai báo `_id`.
- [ ] `node content/tools/build-lesson.mjs <bài> --locale vi` và `--target payload --locale vi` cho mọi bài không lỗi.
- [ ] Commit theo khóa: `content(i18n): vi lesson bodies for <course>`.

### Task 5: Áp seed + đẩy Payload local + kiểm toàn nhánh

- [ ] Sinh lại seed hai khóa, commit `db/seeds/*.sql` thay đổi; áp phần upsert bản dịch lên DB local như bước 3 (script kiểm localhost). Kiểm `SELECT count(*) FROM course.lesson_translations WHERE content_source LIKE '%-vi'` = 20.
- [ ] Đẩy tài liệu `lesson.payload.vi.json` của 20 bài lên Payload local (`push-lesson-payload.mjs`, host phải là localhost/127.0.0.1); nếu Payload local không chạy thì báo, không đẩy nơi khác.
- [ ] `npm run lint` (42), `npm test` (một tiến trình), `npm run build` (`/[locale]/course/[id]` vẫn `◐`).
- [ ] Trình duyệt (Claude in Chrome, chỉ đọc): `/vi/learning/redis-patterns` (hoặc trang học của khóa đó) → H1, mô tả, thân bài tiếng Việt, challenge nhúng vẫn chạy, nút tải starter (nếu có) trả file; `/learning/...` tiếng Anh không đổi; một khóa `draft` trên `/vi` vẫn thân tiếng Anh.
- [ ] Ghi vào `content/README.md` lệnh đẩy Sanity cho chủ dự án (`push-lesson.mjs <bài> --env .env.production --publish` đẩy cả tài liệu dịch) — không tự chạy.
