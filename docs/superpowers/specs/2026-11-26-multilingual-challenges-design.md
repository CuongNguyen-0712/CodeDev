# Đa ngôn ngữ — Bước 6: dịch challenge (quiz, bài tập code, gợi ý)

Ngày: 2026-11-26. Nối tiếp `docs/superpowers/specs/2026-11-19-multilingual-design.md` (bước 1–5 xong trên `feat/i18n-complete`).

## Ý định

Trên `/vi`, thân bài đã là tiếng Việt nhưng mọi challenge nhúng trong bài vẫn tiếng Anh: câu hỏi quiz, đáp án,
lời giải thích, tiêu đề + mô tả bài tập code, 3 gợi ý, tên ca kiểm thử. Chủ dự án muốn phần này tiếng Việt trước
khi merge nhánh. Spec gốc (mục "Ngoài phạm vi") đã hoãn việc này và bỏ 5 bảng dịch challenge/quiz; bước này làm nó.

## Mục tiêu

- Học viên trên `/vi` thấy tiếng Việt ở: tiêu đề + mô tả challenge, câu hỏi, lựa chọn, lời giải thích (sau khi nộp),
  gợi ý (khi mở), tên ca kiểm thử (bảng kết quả).
- Thiếu bản dịch ở trường nào thì trường đó hiện tiếng Anh (như bản dịch khóa học).
- Bản dịch chỉ hiện khi bản dịch của khóa đã `published` (cùng cổng với thân bài dịch).
- Nguồn dịch là file nội dung trong repo, đi vào DB qua seed như bước 3–5. Chạy đủ trên DB local; production do chủ dự án.

## Không làm (theo quyết định của chủ dự án)

- Chú thích trong code khởi đầu (starter), harness, mảnh code (pieces) và thông báo lỗi do runner/test sinh ra: giữ tiếng Anh.
- Không đổi cách chấm điểm, id đáp án, thứ tự, điểm số. Bản dịch không bao giờ đổi đáp án đúng.
- Không làm màn hình admin sửa/kiểm tra "lỗi thời" cho bản dịch challenge (có `source_hash` để làm sau).

## Chống mục tiêu

- Bản dịch làm lệch đáp án: số lựa chọn hoặc thứ tự lựa chọn khác bản gốc, hoặc nội dung lựa chọn bị dịch sai nghĩa
  khiến đáp án đúng thành sai. Seed phải từ chối khi số câu hỏi / số lựa chọn / số gợi ý / số test không khớp.
- Cache trả bản tiếng Anh cho `/vi` hoặc ngược lại (khóa cache phải có locale).
- Đụng dữ liệu học viên (bài nộp, lượt mở gợi ý, điểm).

## Hiện trạng (đã đọc)

- Nguồn: `content/courses/<course>/<lesson>/challenges.json` → `build-seed.mjs` ghi `challenge.challenges`
  (upsert theo `public_id`), `challenge_hints` (xóa rồi chèn lại theo `level` 1–3; `hint_views` không có khóa ngoại),
  `questions` (chỉ chèn khi chưa có `(challenge_id, order_index)` — chữ tiếng Anh của câu hỏi cũ không được cập nhật),
  `question_options` (chèn cùng câu hỏi; thứ tự = `ORDER BY id`), `challenge_test_cases` (xóa rồi chèn lại, `sort_order`).
- Đọc: `db/challenge.db.js` (quiz ~dòng 120–135, hint ~269, test case ~334, định nghĩa challenge), cache
  `cacheKeys.challengeDefinition(id, "quiz-bank" | "coding")` trong `services/challenge.service.js`.
- API: `/api/challenges/:id/quiz`, `/api/challenges/:id/workspace`, action mở gợi ý trong `actions/challenge.actions.js`.
  API khác đọc locale từ `?locale=` bằng `localeOrDefault` (`lib/localization/locale.config.js`).
- Mẫu bản dịch có sẵn: bảng `<entity>_translations` khóa `(id, locale)`, `source_hash`, helper SQL
  `translatedCourse/Module/Lesson` trong `db/localization.db.js` (COALESCE về tiếng Anh, cổng `status='published'`).
- Khối lượng: 666 challenge, 869 câu hỏi, ~2 triệu ký tự (câu hỏi 573K, mô tả 528K, giải thích 492K, gợi ý 280K).

## Cách làm (các phương án)

1. **Hai bảng, mảng theo vị trí (chọn).** `challenge.challenge_translations (challenge_id, locale, title, description,
   hints jsonb, test_names jsonb, source_hash)` và `challenge.question_translations (question_id, locale, question,
   explanation, options jsonb, source_hash)`. `hints`/`test_names`/`options` là mảng chữ theo đúng thứ tự gốc
   (level, `sort_order`, `ORDER BY option.id`). Lý do: gợi ý và test case bị xóa-chèn lại mỗi lần seed nên khóa theo id
   hàng sẽ mất; mảng theo vị trí sống qua việc đó, ít bảng, đọc một lần JOIN.
2. Một bảng cho mỗi thực thể (5 bảng, khóa theo id hàng) như spec gốc từng phác: chuẩn hóa hơn nhưng phải xử lý id đổi
   khi seed xóa-chèn, nhiều JOIN; spec gốc đã bỏ hướng này.
3. Một cột jsonb toàn bộ challenge dịch: đơn giản nhất nhưng câu hỏi có id riêng (bank, chọn ngẫu nhiên), khó COALESCE từng trường.

Chủ dự án giao phần "làm thế nào"; phương án 1 là lựa chọn của người viết.

## Thiết kế

- **Migration** `db/migrations/20261126_037_challenge_translations.sql`: hai bảng trên, khóa chính `(…_id, locale)`,
  khóa ngoại `ON DELETE CASCADE`, cột chữ cho phép NULL, `source_hash varchar(64) NOT NULL`, `created_at/updated_at`.
  Cập nhật `db/schema.sql` theo cách dự án đang làm.
- **File nội dung** `<lesson>/challenges.<locale>.json`:
  `{ "challenges": [{ "publicId", "title", "description", "hints": [..], "tests": ["<tên>", ..],
  "questions": [{ "question", "explanation", "options": ["..", ..] }] }] }`. Thứ tự và số phần tử phải trùng
  `challenges.json`; thiếu trường = NULL (tiếng Anh). Không có file = không ghi gì.
- **Seed** (`content/tools/translations.mjs` + `build-seed.mjs`): sau phần challenge tiếng Anh, upsert
  `challenge_translations` theo `public_id`, và `question_translations` theo `(challenge_id, order_index)`.
  `source_hash` từ chữ tiếng Anh trong DB (dùng `sourceHashSql` như bước 3). Báo lỗi khi số lượng lệch, publicId lạ,
  tên test dịch > 100 ký tự.
- **Đọc**: các truy vấn quiz / hint / test case / định nghĩa challenge nhận `locale`; với locale khác nguồn, LEFT JOIN bảng
  dịch qua cổng `course_translations.status='published'` của khóa chứa challenge, `COALESCE(dịch, gốc)` từng trường,
  phần tử mảng NULL hoặc thiếu thì dùng gốc. Khóa cache `challengeDefinition` thêm locale. API thêm `?locale=`
  (`localeOrDefault`), client truyền locale hiện tại (`useLocale`). Kết quả nộp quiz (giải thích, review) cũng theo locale.
- **Dịch**: `challenges.vi.json` cho 666 challenge theo lô (≈100 KB nguồn/lô, ~20 lô), cùng quy tắc thuật ngữ của bước 5
  (`task-3-terms.md`, GLOSSARY): code, lệnh, chuỗi log/evidence lặp lại từ code giữ tiếng Anh + chú giải; "True"/"False"
  → "Đúng"/"Sai"; câu hỏi dạng "Statement: …" dịch cả câu nhưng giữ nguyên chuỗi trích từ code. Kiểm tra cấu trúc tự động
  (số phần tử, chữ số, inline code giữ nguyên) mỗi lô; review + sửa từng khóa như bước 5.
- **Kiểm**: test seed (số lượng lệch → lỗi; upsert đúng), test đọc (COALESCE, cổng published, khóa cache có locale);
  áp seed local; trình duyệt (chỉ đọc) một quiz và một bài code trên `/vi`.

## Quyết định sau builder check (lựa chọn của người viết, chủ dự án có thể sửa)

- **Đường đọc thứ ba:** hàm SQL `db/functions/public.learning_progress_content.sql` (qua `public.learning_progress`)
  trả tiêu đề, mô tả, chữ gợi ý đã mở cho `challengeSection.jsx` / `studyingPage.jsx`, cache theo user. Hàm nhận thêm
  tham số locale và khóa cache của nó thêm locale. Thông báo lỗi server (vd "Remaining: <titles>", "did not pass")
  giữ tiếng Anh như mọi lỗi server hiện nay.
- **Nguồn locale:** client truyền locale hiện tại (`useLocale`): API thêm `?locale=`, server action thêm tham số `locale`;
  server luôn chuẩn hóa bằng `localeOrDefault`. Mọi hàm service liên quan (`getQuizState`, `submitQuiz`,
  `getCodingWorkspace`, `openHint`, định nghĩa quiz/coding có cache) nhận `locale`; khóa cache thêm locale.
- **Tên test:** chấm điểm, lỗi và kết quả lưu (`code_run_test_results`, bản ghi chờ trong Redis) giữ `name` tiếng Anh.
  Tên dịch là trường riêng (`displayName`) chỉ dùng khi hiển thị, gán lúc đọc theo `sort_order`; kết quả cũ hiện tên dịch
  theo vị trí, thiếu thì tên gốc.
- **Khớp bản gốc trước khi ghi:** câu hỏi tiếng Anh trong DB không được seed cập nhật (chỉ chèn). Vì vậy seed chỉ ghi
  `question_translations` cho câu hỏi mà chữ tiếng Anh trong DB trùng `challenges.json` và mảng lựa chọn tiếng Anh
  (`ORDER BY id`) trùng từng phần tử với file; lệch thì bỏ qua (hiện tiếng Anh) — không bao giờ gắn đáp án dịch sai chỗ.
  `source_hash` tính từ chữ tiếng Anh trong DB như bước 3.
- **Cổng:** chỉ dịch khi challenge có `course_id` và bản dịch khóa đó `published`; challenge không thuộc khóa nào luôn
  tiếng Anh. Không phụ thuộc thân bài có dịch hay không.
- **Thứ tự seed:** phần upsert bản dịch challenge nằm trong cùng file seed của khóa, sau phần tiếng Anh (như các bản dịch khác).
- **Hoàn thành:** dịch đủ 666 challenge trước khi đề xuất merge; dự phòng tiếng Anh theo từng trường chỉ là lưới an toàn.

## Để người làm quyết định

Tên file migration, cách sinh `source_hash` cho mảng, vị trí helper SQL (mở rộng `db/localization.db.js`), chia lô dịch.
