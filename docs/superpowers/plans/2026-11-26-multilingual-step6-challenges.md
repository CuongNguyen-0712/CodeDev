# Đa ngôn ngữ — Bước 6: dịch challenge Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Trên `/vi`, tiêu đề, mô tả, câu hỏi, lựa chọn, lời giải thích, gợi ý và tên ca kiểm thử của cả 666 challenge hiện tiếng Việt (DB local).

**Architecture:** Hai bảng dịch mới (`challenge.challenge_translations`, `challenge.question_translations`) với mảng theo vị trí cho gợi ý / tên test / lựa chọn; nguồn là `challenges.<locale>.json` cạnh `challenges.json`, vào DB qua seed của khóa. Mọi đường đọc challenge nhận `locale`, JOIN bản dịch qua cổng "bản dịch khóa đã published", COALESCE từng trường về tiếng Anh.

**Tech Stack:** PostgreSQL, Next.js 16 route handlers + server actions, next-intl, Redis cache, Node ESM content tools, Vitest.

**Spec:** `docs/superpowers/specs/2026-11-26-multilingual-challenges-design.md` (đọc cả mục "Quyết định sau builder check").

## Global Constraints

- Nhánh `feat/i18n-complete` (tiếp bước 5). Commit theo pathspec, không `git add -A`, không stash; không đụng file chưa commit của chủ dự án (`app/`, `components/`, `lib/db.js`, `messages/`, `package*.json`, `__tests__/i18n/*`, các spec/plan search-input, analytics…). Nếu một task phải sửa file đang có thay đổi chưa commit của chủ dự án → dừng, báo BLOCKED.
- Không dịch: code khởi đầu, harness, pieces, thông báo lỗi server/runner. Không đổi đáp án, id, thứ tự, điểm.
- Bản dịch chỉ hiện khi `catalog.course_translations.status='published'` cho khóa chứa challenge; challenge không có `course_id` luôn tiếng Anh.
- Chấm điểm, lỗi, kết quả lưu dùng `name` tiếng Anh của test; tên dịch là `displayName`, chỉ để hiển thị.
- Seed chỉ ghi `question_translations` khi câu hỏi tiếng Anh trong DB và mảng lựa chọn (`ORDER BY id`) trùng từng phần tử với `challenges.json`.
- Locale: API `?locale=`, server action tham số `locale`; server luôn `localeOrDefault(...)`. Khóa cache có locale.
- Chỉ DB local (`.env.local`, localhost), không Sanity, không staging/production. Một tiến trình vitest một lúc; lint ≤ 42 (hiện 38). Commit kết thúc bằng dòng attribution của phiên.
- Dịch theo `messages/GLOSSARY.md` + CONTROLLER RULING trong `.superpowers/sdd/2026-11-21-multilingual-step5-course-completion/task-3-terms.md`.

## Review Focus

1. **Lựa chọn dịch gắn sai đáp án** (DB có thứ tự lựa chọn khác file, hoặc câu hỏi tiếng Anh cũ chưa cập nhật) → phải bỏ qua bản dịch, không bao giờ hiện lựa chọn dịch lệch. Test ở Task 2.
2. **Cache lẫn ngôn ngữ**: mở quiz ở `/vi` rồi `/` (hoặc ngược lại) trong TTL vẫn đúng ngôn ngữ. Test ở Task 3.
3. **Mảng dịch ngắn hơn / có phần tử rỗng**: gợi ý 3 nhưng bản dịch chỉ có 2, hoặc `""` → phần tử thiếu dùng tiếng Anh. Test ở Task 1 (helper) và Task 3.
4. **Kết quả chạy code cũ** (lưu tên test tiếng Anh) xem ở `/vi` → hiện `displayName` theo vị trí, chấm điểm không đổi. Test ở Task 3.
5. **Locale lạ / thiếu** (`?locale=xx`, action không truyền) → tiếng Anh, không lỗi. Test ở Task 3.

---

### Task 1: Bảng dịch + helper SQL

**Files:** Create `db/migrations/20261126_037_challenge_translations.sql`; Modify `db/schema.sql` (thêm 2 bảng như cách dự án đang ghi schema), `db/localization.db.js`; Test `__tests__/localization/challengeTranslationSql.test.js`.

**Interfaces — Produces:**
- Bảng `challenge.challenge_translations (challenge_id bigint FK→challenge.challenges ON DELETE CASCADE, locale varchar(10), title text, description text, hints jsonb, test_names jsonb, source_hash varchar(64) NOT NULL, created_at, updated_at, PRIMARY KEY (challenge_id, locale))`.
- Bảng `challenge.question_translations (question_id bigint FK→challenge.questions ON DELETE CASCADE, locale, question text, explanation text, options jsonb, source_hash, created_at, updated_at, PRIMARY KEY (question_id, locale))`.
- `translatedChallenge({ alias, localeParam })` → `{ translationAlias, join, field(column), arrayItem(column, indexSql, sourceSql) }`; join cổng published qua `alias.course_id`.
- `translatedQuestion({ alias, challengeTranslationAlias, localeParam })` → `{ join, field(column), arrayItem(column, indexSql, sourceSql) }`.
- `arrayItem` = `COALESCE(NULLIF(<t>.<column>->>(<indexSql>), ''), <sourceSql>)` (index 0-based).

- [ ] Test (SQL string): join có `status = 'published'` và `course_id`; `field("title")` = `COALESCE(NULLIF(cht.title, ''), ch.title)`; `arrayItem("hints", "h.level - 1", "h.body")` đúng dạng.
- [ ] Viết migration (`IF NOT EXISTS`, như `20261119_032_multilingual_foundation.sql`), áp local: `node db/tools/migrate.mjs` (local). Helpers. `npx vitest run __tests__/localization` PASS. Commit `feat(i18n): challenge translation tables`.

### Task 2: File dịch → seed

**Files:** Modify `content/tools/translations.mjs`, `content/tools/build-seed.mjs`, `content/README.md` (mục "Bản dịch": định dạng `challenges.<locale>.json`); Test `__tests__/content/challengeTranslationsSeed.test.js`.

**Interfaces — Consumes:** bảng Task 1. **Produces:**
- `loadChallengeTranslations(lessonDir): Array<{ locale, data }>` (đọc `challenges.<locale>.json`, bỏ qua `challenges.json`).
- `challengeTranslationSql(challenges, translations): string[]` — throw khi: publicId không có trong `challenges.json`; số `questions` / `options` của từng câu / `hints` / `tests` khác bản gốc (thiếu cả trường thì được); tên test dịch > 100 ký tự; mục không phải chuỗi.
- Câu `INSERT INTO challenge.challenge_translations … SELECT id, … FROM challenge.challenges WHERE public_id = … ON CONFLICT (challenge_id, locale) DO UPDATE …`; `source_hash` = `sourceHashSql(title, description)` trên hàng tiếng Anh.
- Câu `INSERT INTO challenge.question_translations … SELECT q.id, … FROM challenge.questions q WHERE q.challenge_id = (…) AND q.order_index = <n> AND q.question = <english> AND (SELECT array_agg(option_text ORDER BY id) FROM challenge.question_options WHERE question_id = q.id) = ARRAY[<english options>]::text[] ON CONFLICT … DO UPDATE …`.
- `build-seed.mjs` nối các câu này sau phần challenge tiếng Anh của mỗi bài; khóa không có file dịch → seed không đổi byte.

- [ ] Test: một file đủ → 1 câu challenge + n câu question, chuỗi thoát `'`; lệch số lựa chọn → throw có publicId; câu question có điều kiện `q.question =` và `array_agg(option_text ORDER BY id) = ARRAY[…]`; thiếu file → `[]`; tên test 101 ký tự → throw.
- [ ] Test DB (local, như `__tests__/localization/*` đang làm): seed mẫu với lựa chọn DB khác thứ tự file → 0 hàng `question_translations`.
- [ ] Implement; `npx vitest run __tests__/content __tests__/localization` PASS; `build-seed` một khóa chưa có file dịch → `git diff db/seeds` rỗng. Commit `feat(i18n): challenge translations in course seeds`.

### Task 3: Đọc theo locale (quiz, coding, gợi ý, kết quả)

**Files:** Modify `db/challenge.db.js` (truy vấn câu hỏi ~120–135, `openHint` ~254–270, test case ~330–345, `getCodingWorkspace`, `getLessonChallenges`/`getChallengeContext` chỉ khi trả tiêu đề cho UI), `services/challenge.service.js` (`cachedQuizKey`, `loadQuizKey`, `loadCodingDefinition`, `getQuizState`, `submitQuiz`, `getCodingWorkspace`, `openHint`, `codeRunView`), `lib/cacheKeys.js` (`challengeDefinition(challengeId, kind, locale)`), `app/api/challenges/[id]/quiz/route.js`, `app/api/challenges/[id]/workspace/route.js`, `app/api/code-runs/[runId]/route.js`, `actions/challenge.actions.js`, các client gọi chúng (component quiz / workspace / hint / code-run: truyền `useLocale()`); Test `__tests__/localization/challengeRead.test.js`.

**Interfaces — Consumes:** helpers Task 1. **Produces:** mọi hàm service trên nhận `locale = DEFAULT_LOCALE`; định nghĩa coding trả test case `{ name, displayName, … }` (chấm điểm dùng `name`); `codeRunView(run, locale)` gán `displayName` theo `sort_order`.

- [ ] Test: (a) bản dịch published → quiz `/vi` trả câu hỏi/lựa chọn/giải thích tiếng Việt, id lựa chọn giữ nguyên; (b) bản dịch khóa `draft` → tiếng Anh; (c) gợi ý level 3 thiếu trong mảng → body tiếng Anh; (d) gọi `en` rồi `vi` liên tiếp → đúng ngôn ngữ mỗi lần (khóa cache có locale); (e) `?locale=xx` → tiếng Anh; (f) kết quả chạy lưu `name` tiếng Anh → view `vi` có `displayName` tiếng Việt, `name` không đổi, điểm không đổi.
- [ ] Implement; nếu một file client cần sửa đang có thay đổi chưa commit của chủ dự án → BLOCKED. `npx vitest run __tests__/localization __tests__/challenge*` PASS; `npx eslint <file đã sửa>`. Commit `feat(i18n): challenges read in the learner's locale`.

### Task 4: Trang học (learning progress)

**Files:** Modify `db/user.db.js` (nhánh không phải tiếng Anh của truy vấn learning progress ~455–500: dựng lại mảng challenge trong mỗi lesson với `title`, `description` và chữ gợi ý đã mở dịch); Test `__tests__/localization/learningProgressChallenges.test.js`.

**Interfaces — Consumes:** `translatedChallenge`. Đọc `db/functions/public.learning_progress_content.sql` để lấy đúng khóa JSON của challenge và gợi ý; không sửa hàm SQL. Khóa cache `userLearningProgress(..., locale)` đã có locale.

- [ ] Test: khóa published + bản dịch → JSON `vi` có tiêu đề/mô tả/gợi ý đã mở tiếng Việt, các trường khác (id, trạng thái, `hints_total`, điểm) bằng hệt bản `en`; draft → giống `en`.
- [ ] Implement; test PASS. Commit `feat(i18n): translated challenges on the learning page`.

### Task 5: Dịch 666 challenge

**Files:** Create `content/courses/<course>/<lesson>/challenges.vi.json` cho mọi bài có `challenges.json`.

- [ ] Controller: tạo `.superpowers/sdd/2026-11-26-multilingual-step6-challenges/` với `batches.txt` (≤ ~100 KB nguồn/lô, không tách một khóa qua quá nhiều lô), `batch-instructions.md` (dựa trên `task-3-batch-instructions.md` bước 5 + quy tắc: "True"/"False" → "Đúng"/"Sai"; chuỗi code/log/evidence lặp lại từ code giữ tiếng Anh + chú giải; câu hỏi giữ nguyên mọi inline code và chữ số; tên test ≤ 100 ký tự), script kiểm cấu trúc (số phần tử, chữ số, inline code, `challengeTranslationSql` không throw).
- [ ] Mỗi lô: dịch, script kiểm OK, `npx vitest run __tests__/content` PASS, commit theo pathspec `content(i18n): vi challenges for <course> (Bnn)`.
- [ ] Sau mỗi khóa: review dịch (như course review bước 5) → sửa → commit `content(i18n): vi challenge wording fixes for <course>`.

### Task 6: Seed + local + kiểm toàn nhánh

- [ ] Sinh lại seed 36 khóa; `git diff db/seeds` chỉ thêm câu `challenge_translations` / `question_translations`. Commit `content(i18n): seeds with translated challenges`.
- [ ] Áp phần dịch lên DB local (kiểm localhost; chỉ các câu `*_translations`, như bước 5). Kiểm: `SELECT count(*) FROM challenge.challenge_translations WHERE locale='vi'` = 666; `question_translations` = số câu hỏi khớp (báo số bị bỏ qua do lệch DB, kèm danh sách). Xóa cache Redis local `cache:challenge:*` và learning progress.
- [ ] `npm run lint` (≤ 38), `npm test` (một tiến trình; ghi lại lỗi `rankUpWatcher` có sẵn), `npm run build`.
- [ ] Chrome chỉ đọc trên khóa admindev đã đăng ký (vd `javascript-async-architecture_2026100901`, `terraform-infra-as-code`): quiz, gợi ý đã mở, bài code (tiêu đề, mô tả, tên test) tiếng Việt ở `/vi`, tiếng Anh ở `/`. Không bấm nộp, không mở gợi ý mới (tốn điểm).
- [ ] Review toàn nhánh (bước 6) + một đợt sửa; ghi `content/README.md` thứ tự production (migration 037 → seed → bản dịch khóa đã published là đủ).
