# Đa ngôn ngữ — Bước 5: hoàn tất nội dung khóa học Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Trên `/vi`, mọi khóa học hiện hoàn toàn bằng tiếng Việt: tên danh mục, thân bài của cả 388 bài, và bản dịch của 36 khóa đều được xuất bản (ở local).

**Architecture:** Không thêm cơ chế mới. (1) Tên danh mục đi từ một file nội dung dùng chung `content/categories.<locale>.json` vào `catalog.category_translations` qua seed của từng khóa (mỗi khóa ghi bản dịch của danh mục nó dùng). (2) Bài `"existing": true` được dựng tài liệu dịch như bài thường (chỉ tài liệu dịch; tài liệu tiếng Anh vẫn không đụng). (3) Thân bài của 34 khóa còn lại theo đúng cách của bước 4 (`lesson.vi.mjs`). (4) Xuất bản 33 bản dịch còn lại trên DB local.

**Tech Stack:** Node ESM content tools, PostgreSQL, Payload (local), Vitest.

**Spec:** `docs/superpowers/specs/2026-11-19-multilingual-design.md` — 6.3 (danh mục: "Bản dịch danh mục không có trạng thái", thân bài học), 8. Bước 1–4 đã xong và nằm trên `develop` (`5a6d47f9`).

## Global Constraints

- Nhánh `feat/i18n-complete` cắt từ `develop`.
- Danh mục: `content/categories.vi.json` = `{ "<tên tiếng Anh của danh mục>": { "name": "...", "description": "..." } }`; khóa là `catalog.category.name` tiếng Anh (như `course.json` `category`). Seed khóa học ghi upsert `catalog.category_translations (category_id, locale, name, description)` cho đúng danh mục của khóa đó, giá trị lấy từ file dùng chung (nhiều khóa cùng danh mục ghi cùng giá trị). Danh mục của khóa không có trong file → không ghi gì, không lỗi.
- Bài `existing`: cho phép `build-lesson --locale` + đẩy tài liệu dịch + seed `content_source` dịch; KHÔNG dựng/đẩy lại tài liệu tiếng Anh của bài `existing` và KHÔNG đổi hàng `course.lesson` của nó.
- Thân bài: cùng quy tắc bước 4 — `lesson.vi.mjs`, không `_id`, cùng số/thứ tự khối, code/lệnh/id giữ nguyên, `title` = tiêu đề bài trong `course.vi.json`, theo `messages/GLOSSARY.md` và các quyết định thuật ngữ của bước 4 (các file `lesson.vi.mjs` của redis-patterns và docker-nginx-ship-a-service là mẫu).
- Chỉ DB local (`.env.local`, localhost) và Payload local. Không đẩy Sanity; không xuất bản ở staging/production (chủ dự án tự làm).
- Không đụng các thay đổi chưa commit không thuộc plan (`lib/db.js`, `.env.example`, `docs/environments.md`, các spec/plan motion-layer và blog, `.impeccable/`).
- Một tiến trình vitest một lúc; lint 42; commit kết thúc bằng dòng attribution của phiên.

## Review Focus

1. **Danh mục dùng chung bị ghi đè khác nhau** giữa các khóa → mọi khóa phải lấy cùng một giá trị từ file chung. Test ở Task 1.
2. **Bài `existing` bị dựng lại / đẩy lại bản tiếng Anh** → có thể ghi đè tài liệu CMS đang chạy. Test ở Task 2 (chỉ tài liệu dịch được dựng/đẩy).
3. **Thân bài dịch lệch cấu trúc** (khối, code, challenge id) → mỗi lô chạy kiểm tra cấu trúc như bước 4.
4. **Xuất bản khóa trước khi tài liệu dịch có trong CMS local** → route đã có fallback tiếng Anh (bước 4), nhưng Task 5 kiểm tra đủ 388 tài liệu đã đẩy trước khi xuất bản.
5. **Hàng rác "Category tr…"** trong `catalog.category` (dư lại từ test) không được nhận bản dịch và không hiện ở bộ lọc — chỉ báo cáo, không xóa.

---

### Task 1: Tên danh mục theo locale

**Files:** Create `content/categories.vi.json` (20 danh mục đang được khóa học dùng); Modify `content/tools/translations.mjs` (+ `build-seed.mjs` nếu cần truyền file), `content/README.md` (mục "Bản dịch"); Test `__tests__/content/translationsSeed.test.js`.

**Interfaces — Produces:** `loadCategoryTranslations(contentRoot): Array<{ locale, data }>`; `translationSql` (hoặc hàm mới `categoryTranslationSql(course, categoryTranslations)`) phát `INSERT INTO catalog.category_translations (category_id, locale, name, description) SELECT id, '<l>', <name>, <description> FROM catalog.category WHERE name = <course.category> ON CONFLICT (category_id, locale) DO UPDATE SET name = EXCLUDED.name, description = EXCLUDED.description, updated_at = now();`.

- [ ] Test: khóa có danh mục trong file → đúng một upsert với giá trị của file; hai khóa cùng danh mục → hai câu giống hệt nhau; danh mục không có trong file → không câu nào; `lit()` thoát chuỗi.
- [ ] Dịch 20 tên + mô tả ngắn theo GLOSSARY (tên công nghệ giữ tiếng Anh, ví dụ "DevOps", "React"; "Backend Development" → "Phát triển backend").
- [ ] Chạy `npx vitest run __tests__/content` → PASS. Commit `feat(i18n): category names from a shared content file`.

### Task 2: Bài `existing` nhận thân bài dịch

**Files:** Modify `content/tools/translations.mjs` (bỏ điều kiện loại bài `existing` khỏi việc ghi `content_source` dịch khi có `folder` + `lesson.<l>.mjs`), `content/tools/build-course.mjs`, `content/tools/payload-sync.mjs` (bài `existing`: chỉ chạy `build-lesson --locale <l>` cho mỗi `lesson.<l>.mjs`, không dựng bản gốc), `content/tools/push-lesson-payload.mjs` / `push-lesson.mjs` hoặc `lessonDocFiles` (với bài `existing` chỉ đẩy `lesson.<target>.<l>.json`); Test `__tests__/content/translationsSeed.test.js` + test cho danh sách file đẩy.

- [ ] Kiểm tra trước: thư mục bài `existing` (vd `content/courses/javascript-async-architecture_2026100901/01-event-loop-execution-order/`) có `lesson.source.mjs` dựng được bằng `build-lesson.mjs` không (bản dịch cần `_id`, `slug`, `environmentSetup` từ đó). Không dựng được → báo BLOCKED kèm lý do.
- [ ] Test: bài `existing` có `lesson.vi.mjs` → seed có `content_source = '<sanityId>-vi'`, không có câu nào đụng `course.lesson` của bài đó; danh sách đẩy chỉ gồm tài liệu dịch.
- [ ] Chạy `npx vitest run __tests__/content` → PASS; `build-seed` cho một khóa không có bài `existing` → seed không đổi byte. Commit `feat(i18n): translated bodies for existing lessons`.

### Task 3: Thân bài của 34 khóa còn lại (368 bài)

**Files:** Create `content/courses/<course>/<lesson>/lesson.vi.mjs` cho mọi bài chưa có (danh sách lấy từ `course.json` của 34 khóa, gồm cả 18 bài `existing` của `javascript-async-architecture_2026100901`).

Khối lượng: khoảng 5,2 MB nguồn. Chia lô theo kích thước (≤ ~100 KB nguồn / lô, không tách một khóa qua quá nhiều lô), mỗi lô một commit `content(i18n): vi lesson bodies for <course> (<n>/<m>)`.

- [ ] Mỗi lô: dịch theo Global Constraints; `node content/tools/build-lesson.mjs <bài> --locale vi` và `--target payload --locale vi` cho mọi bài không lỗi; script kiểm tra cấu trúc (như bước 4: số khối, thứ tự `_type`, code, inline code, challenge id, `starterAssetKey`) so với bản tiếng Anh đều khớp; `npx vitest run __tests__/content` PASS.
- [ ] Sau mỗi khóa xong: một lượt review dịch (fable) như Task 4 của bước 4 — nghĩa, số liệu, thuật ngữ thống nhất giữa các khóa.

### Task 4: Seed + Payload local

- [ ] Sinh lại seed cho 36 khóa; `git diff db/seeds` chỉ có upsert `category_translations` và `content_source = '<id>-vi'` mới. Commit `content(i18n): seeds with category names and all lesson bodies`.
- [ ] Áp phần bản dịch lên DB local (kiểm localhost, bỏ UPDATE ảnh bìa local như bước 3–4). Kiểm: `SELECT count(*) FROM course.lesson_translations WHERE content_source LIKE '%-vi'` = 388; `SELECT count(*) FROM catalog.category_translations WHERE locale='vi'` = 20.
- [ ] Dựng + đẩy 388 tài liệu dịch lên Payload local (`payload-sync` hoặc `build-lesson` + `push-lesson-payload`, host localhost). Kiểm đủ 388 `sourceId` kết thúc bằng `-vi` trong Payload local.

### Task 5: Xuất bản 33 bản dịch (local) + kiểm toàn nhánh

- [ ] Chỉ sau khi Task 4 đủ 388 tài liệu: `UPDATE catalog.course_translations SET status='published', updated_at=now() WHERE locale='vi' AND status='draft'` trên DB local (in lệnh vào report trước khi chạy); xóa cache Redis local theo `dropCatalogCaches` cho 33 khóa (script nhỏ dùng helper của dự án). Kiểm: 36 published.
- [ ] `npm run lint` (42), `npm test` (một tiến trình), `npm run build` (`/[locale]/course/[id]` vẫn `◐`).
- [ ] Trình duyệt (Claude in Chrome, chỉ đọc): `/vi/course` — mọi thẻ khóa và bộ lọc danh mục tiếng Việt, không còn dòng "chưa có bản tiếng Việt"; 3 khóa ngẫu nhiên: trang khóa, trang học, thân bài tiếng Việt; một bài của `javascript-async-architecture` có thân tiếng Việt; `/sitemap.xml` có `/vi/course/<id>` cho cả 36 khóa.
- [ ] Ghi vào `content/README.md` thứ tự làm ở production cho chủ dự án: đẩy tài liệu dịch Sanity (`push-lesson.mjs --publish`) → áp seed → xuất bản bản dịch trong admin.
