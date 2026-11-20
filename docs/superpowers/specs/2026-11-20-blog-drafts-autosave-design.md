# Blog: bản nháp đang sửa, tự lưu, lịch sử phiên bản, hẹn giờ, lưu trữ, undo (design)

Ngày: 2026-11-20. Bổ sung cho `2026-11-09-community-blog-design.md` và `2026-11-20-blog-redesign-design.md`; dữ liệu
kiểm duyệt, tương tác, thưởng, giao diện của hai spec đó giữ nguyên trừ chỗ ghi rõ dưới đây.

## Ý định

Học viên viết bài trong trình soạn Markdown của CodeDev. Hiện bài chỉ được lưu khi bấm "Lưu nháp/Đăng", nên mất chữ
khi tải lại trang, rớt mạng hay đóng tab; sửa bài đã đăng không có bản trung gian; không có lịch sử để quay lại; các
nút chèn Markdown làm mất Ctrl+Z. Người dùng yêu cầu "làm những phần còn thiếu" của một hệ quản lý bài viết (prompt
"Blog Post Management System"), **bỏ** mọi phần cho nhiều người cùng viết và CMS.

## Mục tiêu

1. Mọi chỉnh sửa được tự lưu lên server sau ~1,5 giây ngừng gõ, không tạo bản ghi mới mỗi lần, có trạng thái lưu
   hiển thị (`idle / dirty / saving / saved / error / conflict`).
2. Bài đã đăng không bao giờ lộ bản đang sửa dở: tự lưu ghi vào **bảng bản nháp riêng**; chỉ khi bấm
   Đăng / Lưu thay đổi / Gửi duyệt nội dung mới được chép sang bài công khai (người dùng chọn hướng A).
3. Không ghi đè im lặng: mọi lần ghi bản nháp kèm `version` mong đợi; lệch thì trả xung đột để trình duyệt xử lý.
4. Khôi phục sau khi tải lại / rớt mạng từ IndexedDB, chỉ khi bản cục bộ mới hơn bản server.
5. Lịch sử phiên bản: tạo có chọn lọc, xem, so sánh, khôi phục vào bản nháp (bài công khai không đổi cho tới khi đăng).
6. Hẹn giờ đăng, huỷ hẹn; lưu trữ (archive) bài đã đăng và lấy lại.
7. Undo/redo trong trình soạn, kể cả các thao tác từ nút chèn Markdown.
8. Dọn ảnh tải lên không còn ai dùng.

## Không làm (non-goals)

- Nhiều tác giả / cộng tác viên / phân quyền sửa chung, CMS, danh mục và bảng tag riêng (12 major cố định trong `tags`
  là đủ), sửa đổi comment.
- Đổi trình soạn sang Tiptap/Lexical/BlockNote hay lưu nội dung JSONB: giữ Markdown (`body_md`), không có lý do kỹ thuật
  để thay trình soạn đang chạy.
- REST endpoint mới theo prompt: dự án ghi dữ liệu qua server action (`actions/blog.actions.js`, `runAction`); giữ quy
  ước đó. Đọc theo các route GET sẵn có.
- Redis mới, hàng đợi mới: hẹn giờ dùng Inngest (đã có).
- Sửa cùng lúc theo thời gian thực.

## Phản mục tiêu

- Người đọc thấy nội dung đang sửa dở của bài đã đăng.
- Một lần tự lưu cũ (đến muộn) ghi đè nội dung mới hơn; hoặc bản cục bộ cũ ghi đè bản server mới hơn.
- Mất chữ khi tải lại / mất mạng / đóng tab.
- Tự lưu làm bài đổi trạng thái kiểm duyệt, tính thưởng, xoá cache public, hoặc tạo revision mỗi lần gõ.
- Xoá ảnh vẫn đang được một bản nháp hay revision dùng.

## Hiện trạng (đã đọc)

- `community.post` (migration 021): `public_id`, `slug` unique, `title ≤150`, `excerpt`, `body_md` (1–50000),
  `tags text[]` (1–5; app giới hạn 3 major từ migration 033), `cover_asset_id`, `status` ∈ draft/pending/published/
  rejected/hidden, kiểm duyệt (`approved_*`, `reject_reason`, `hidden_*`, `appeal*`), `published_at`, `deleted_at`,
  đếm tym/comment. `community.post_asset` liên kết ảnh; `storage.assets` (cloudinary/s3/payload) có `purpose='blog'`.
- Luồng ghi: `services/blog.service.js` `write()` (transaction, `nextStatus` trong `lib/blog/status.mjs`, `linkImages`,
  `setCover`, thưởng xuất bản, `revalidateBlog`). Kiểm duyệt ở `services/adminBlog.service.js`. Purge bài bị ẩn chạy qua
  outbox. Rate limit `blogCreate` 5/giờ, `blogWrite` 30/phút.
- Trình soạn: `components/blog/postEditor.jsx` (+ topbar, toolbar, panel), lưu thủ công; nút Markdown gán lại giá trị
  textarea qua state nên mất lịch sử undo của trình duyệt.
- Có Inngest (`app/api/inngest`), React Query, `mediaStore`, job dọn ảnh Cloudinary mồ côi (`lib/media/cloudinaryOrphans`).

## Cách làm (approaches)

- **Chọn (A): bảng bản nháp đang sửa riêng** `community.post_draft`, một dòng mỗi bài. Trình soạn luôn đọc/tự lưu vào
  đây; thao tác "commit" (Đăng, Lưu thay đổi, Gửi duyệt, Kháng nghị) chép sang `community.post` trong một transaction
  dùng lại `write()`. Bài công khai tách hẳn khỏi bản nháp; kiểm duyệt giữ nguyên.
- Bỏ (B) cột nháp trong `community.post`: phình bảng chính, mọi query public phải né các cột nháp, dễ lỡ tay đổi trạng
  thái/cache khi tự lưu.
- Bỏ (C) bài đã đăng chỉ lưu cục bộ: đổi máy là mất, hai luồng khác nhau.

## Dữ liệu (migration 034)

### `community.post` (sửa)

- Nới ràng buộc cho bài **chưa từng đăng**: `body_md` cho phép rỗng và `tags` cho phép 0 phần tử khi `status = 'draft'`
  (thay CHECK cũ bằng CHECK có điều kiện: ngoài `draft` vẫn 1–50000 ký tự và 1–5 tag). `title` cho phép rỗng khi draft.
- `status` thêm `'scheduled'` và `'archived'`.
- Thêm `scheduled_at timestamptz NULL`, `archived_at timestamptz NULL`.
- Index: `(scheduled_at) WHERE status = 'scheduled'`.
- Slug: bài tạo lúc chưa có tiêu đề dùng slug từ `public_id`; **lần đăng đầu tiên** (khi `published_at IS NULL`) sinh lại
  slug từ tiêu đề bằng `postSlug(title, publicId)`. Sau khi đã đăng, slug không đổi (giữ link).

### `community.post_draft` (mới)

| cột | kiểu | ghi chú |
|---|---|---|
| `post_id` | bigint PK, FK `community.post(id)` ON DELETE CASCADE | một bản nháp mỗi bài |
| `title` | varchar(150) NOT NULL DEFAULT '' | |
| `body_md` | text NOT NULL DEFAULT '' CHECK ≤ 50000 | |
| `tags` | text[] NOT NULL DEFAULT '{}' CHECK cardinality ≤ 3 | major slug, kiểm ở app |
| `cover_asset_id` | bigint NULL FK `storage.assets` ON DELETE SET NULL | |
| `version` | int NOT NULL DEFAULT 1 | tăng mỗi lần ghi bản nháp |
| `committed_version` | int NOT NULL DEFAULT 0 | `version` tại lần commit gần nhất; `version > committed_version` ⇒ "có thay đổi chưa đăng" |
| `saved_at` | timestamptz NOT NULL DEFAULT now() | `last_saved_at` của prompt |
| `last_revision_at` | timestamptz NULL | để tạo revision định kỳ |

- Bài cũ: migration tạo `post_draft` cho mọi bài chưa xoá bằng nội dung hiện tại, `version = committed_version = 1`.
- Bài mới: tạo `post` (status draft, nội dung rỗng) + `post_draft` cùng transaction.

### `community.post_revision` (mới)

| cột | kiểu | ghi chú |
|---|---|---|
| `id` | bigint identity PK | |
| `post_id` | bigint FK `community.post(id)` ON DELETE CASCADE | |
| `draft_version` | int NOT NULL | `post_draft.version` lúc chụp |
| `reason` | varchar(10) CHECK IN ('manual','commit','restore','periodic') | |
| `title`, `body_md`, `tags`, `cover_asset_id` | như post_draft | `cover_asset_id` FK SET NULL |
| `created_by` | bigint FK `identity.users` ON DELETE SET NULL | luôn là tác giả (chưa có cộng tác) |
| `created_at` | timestamptz NOT NULL DEFAULT now() | |

- Index `(post_id, created_at DESC)`.
- Không lưu revision trùng: bỏ qua nếu nội dung (title, body, tags, cover) giống hệt revision mới nhất của bài.
- **Giữ**: 50 revision mới nhất mỗi bài, và luôn giữ revision `commit` mới nhất (bản đang công khai). Xoá phần thừa
  ngay trong transaction tạo revision.

### Quan hệ version

`post_draft.version` là bộ đếm tối ưu (optimistic): mỗi lần tự lưu/ lưu tay/ khôi phục tăng 1. Revision ghi lại
`draft_version` mình chụp, không có bộ đếm riêng. `committed_version` cho biết bản công khai ứng với version nào.

## Trạng thái và chuyển trạng thái

Giữ `nextStatus` hiện có, thêm:

- **Hẹn giờ** (khi commit có `scheduleAt` ở tương lai, ≥ 5 phút, ≤ 1 năm):
  - tác giả tin cậy → `scheduled`, `scheduled_at` đặt;
  - chưa tin cậy → `pending` kèm `scheduled_at`; khi moderator duyệt: `scheduled_at` còn ở tương lai → `scheduled`,
    đã qua → `published` như hiện nay.
  - Chỉ hẹn được cho bài chưa từng đăng (`draft`/`rejected`). Bài đang `scheduled`: sửa nội dung bằng "Lưu thay đổi"
    (giữ lịch), đổi giờ, hoặc huỷ hẹn (→ `draft`, xoá `scheduled_at`).
- **Đăng theo lịch**: hàm Inngest chạy mỗi phút: khoá `FOR UPDATE SKIP LOCKED` các bài `scheduled` có
  `scheduled_at <= now()`, đặt `published`, `published_at = scheduled_at`, thưởng xuất bản như đăng thường (dùng chung
  hàm trong `blogDb`/`write`), `revalidateBlog`, thông báo cho tác giả. Lặp lại an toàn (idempotent).
- **Lưu trữ**: tác giả cất bài `published` → `archived` (`archived_at`): khỏi danh sách và trang bài trả 404, không
  vào purge, giữ tym/comment. Lấy lại → `published` (không duyệt lại, giữ `published_at`). Moderator ẩn bài vẫn theo
  luồng `hidden` cũ. Bài `archived` vẫn sửa được bản nháp; commit giữ `archived`.
- Bản nháp (`post_draft`) không có trạng thái; không ảnh hưởng kiểm duyệt.

## Server action (trong `actions/blog.actions.js`, qua `runAction`, chủ bài mới được gọi)

| action | vào | ra | ghi chú |
|---|---|---|---|
| `createDraftAction()` | — | `{ id, version: 1 }` | tạo post draft rỗng + post_draft; limiter `blogCreate` |
| `saveDraftAction({ id, expectedVersion, title, body, tags, coverUrl, checkpoint? })` | nội dung một phần hợp lệ | `{ version, savedAt }` | `UPDATE … WHERE post_id=$1 AND version=$2`; 0 dòng ⇒ `ApiError 409` kèm bản server (`{ version, savedAt, title, body, tags, coverUrl }`). `checkpoint: true` = lưu tay ⇒ tạo revision `manual`. Tạo revision `periodic` khi `last_revision_at` cách ≥ 10 phút và nội dung khác revision mới nhất. Limiter mới `blogAutosave` 60/phút. Không đụng `post`, không revalidate. |
| `commitPostAction({ id, expectedVersion, submit, appealReason?, scheduleAt? })` | | như `updatePostAction` hiện nay + `{ version }` | transaction: khoá post_draft theo version (409 nếu lệch) → validate đầy đủ như `postInputSchema` (tiêu đề ≥3, 1–3 major, thân ≥1) → chạy logic `write()` với nội dung bản nháp (ảnh, bìa, status, slug lần đầu, thưởng) → revision `commit` → `committed_version = version` → revalidate như hiện nay. Thay `createPostAction` / `updatePostAction` ở trình soạn. |
| `listRevisionsAction({ id })` | | `[{ id, reason, draftVersion, createdAt, title, words }]` | ≤ 50, không kèm body |
| `getRevisionAction({ id, revisionId })` | | revision đầy đủ | để xem / so sánh |
| `restoreRevisionAction({ id, revisionId, expectedVersion })` | | `{ version, savedAt, …nội dung }` | revision `restore` cho bản nháp hiện tại → chép revision vào post_draft (version+1); bài công khai không đổi |
| `cancelScheduleAction({ id })`, `archivePostAction({ id })`, `unarchivePostAction({ id })` | | `{ status }` | kiểm trạng thái hợp lệ, revalidate khi bài rời/vào danh sách công khai |

Đọc bản nháp: `GET /api/blog/posts/:id` (đã có, chủ bài) trả thêm `draft: { title, body, tags, coverUrl, version,
committedVersion, savedAt }` cùng `status`, `scheduledAt`. Trình soạn chỉ đọc từ `draft`.

Mã lỗi: 400 dữ liệu sai, 403 không phải chủ / trạng thái không cho phép, 404 không có, 409 xung đột version hoặc bài
đang chờ duyệt kháng nghị, 429 vượt giới hạn.

## Tự lưu trên trình duyệt

Một hook `useDraftAutosave` (trong `components/blog/` hoặc `hooks/`):

1. `/blog/new`: chưa tạo gì cho tới **lần gõ đầu tiên** (tiêu đề hoặc thân không rỗng) → `createDraftAction` →
   `router.replace('/blog/edit/<id>')` không mất nội dung đang gõ.
2. Mỗi thay đổi: trạng thái `dirty`; debounce 1,5 s, tối đa chờ 10 s khi gõ liên tục → `saveDraftAction` với
   `expectedVersion` hiện tại. Chỉ **một** request bay cùng lúc; thay đổi trong lúc đang lưu được gom cho lần sau.
3. Thành công → `version = result.version`, `saved`, hiển thị "Đã lưu HH:mm".
4. Lỗi mạng / 5xx → `error`, thử lại 2 s, 4 s, 8 s … tối đa 30 s; sự kiện `online` thử ngay. 429 → chờ rồi thử.
5. 409 → `conflict`: dừng tự lưu, hiện hộp thoại: "Bài đã được sửa ở nơi khác (HH:mm)" với **Dùng bản trên server**
   (nạp bản server, giữ bản của mình trong IndexedDB) hoặc **Giữ bản của tôi** (ghi đè với `expectedVersion` = version
   server — có chủ ý, không im lặng).
6. Nút "Lưu" (Ctrl/Cmd+S) = lưu ngay + `checkpoint: true`.
7. Commit (Đăng/Lưu thay đổi/Gửi duyệt) đợi request đang bay, lưu bản nháp nếu còn `dirty`, rồi `commitPostAction`.
8. `beforeunload` cảnh báo khi `dirty/saving/error/conflict`; khi `visibilitychange → hidden` gửi lưu ngay.
9. Thanh trên hiển thị trạng thái: Đã lưu / Đang lưu… / Chưa lưu / Lỗi lưu — thử lại / Xung đột; với bài đã đăng có
   bản nháp chưa đăng: badge "Có thay đổi chưa đăng".

## Khôi phục cục bộ (IndexedDB)

- DB `codedev-blog`, store `drafts`, khoá `post id` (hoặc `new` trước khi có id): `{ title, body, tags, coverUrl,
  baseVersion, updatedAt }`. Ghi sau mỗi thay đổi (throttle 500 ms). API IndexedDB gọi trực tiếp, bọc try/catch,
  không thêm thư viện, không dùng localStorage cho nội dung.
- Mở trình soạn: có bản cục bộ **khác** bản server và `baseVersion === draft.version` (server chưa đổi từ lúc đó) →
  banner "Có nội dung chưa lưu từ HH:mm — Khôi phục / Bỏ". `baseVersion < draft.version` (server mới hơn) → không tự
  khôi phục; banner nói có bản cũ hơn trên máy, cho xem/bỏ.
- Xoá bản cục bộ khi lần lưu thành công khớp đúng nội dung đã ghi cục bộ; bản `new` chuyển sang id thật khi tạo bài.

## Lịch sử phiên bản (giao diện)

- Nút "Lịch sử" trên thanh công cụ mở `Sheet` bên phải: danh sách (giờ, lý do: Lưu tay / Đã đăng / Trước khi khôi
  phục / Tự động, số từ). Bản đang công khai đánh dấu "Đang hiển thị".
- Chọn một bản: xem nội dung (render như Preview) và **So sánh với bản đang sửa**: diff theo dòng (tự viết, LCS trên
  dòng, giới hạn 3000 dòng mỗi bên; thêm xanh / xoá đỏ nhạt, có ký hiệu +/− cho trình đọc màn hình).
- **Khôi phục bản này** (xác nhận) → `restoreRevisionAction` → nạp vào trình soạn; nhắc "Bài công khai chưa đổi cho
  tới khi bạn đăng".

## Hẹn giờ và lưu trữ (giao diện)

- Nút chính có menu tách (split button): "Đăng ngay" / "Hẹn giờ…" (chọn ngày giờ theo giờ máy, hiển thị kèm múi giờ).
  Bài đang hẹn: badge "Hẹn đăng HH:mm dd/MM" + "Đổi giờ" / "Huỷ hẹn".
- Xác nhận trước khi đăng lần đầu (dialog tóm tắt tiêu đề, major, ảnh bìa, điểm sẵn sàng).
- `/blog/me`: trạng thái mới "Đã hẹn" (kèm giờ) và "Đã lưu trữ"; thao tác Lưu trữ / Lấy lại trên bài đã đăng;
  dòng hiển thị tiêu đề từ bản nháp và nhãn "Có thay đổi chưa đăng".

## Undo / redo

- Lịch sử trong trình soạn (reducer): mỗi mục `{ title, body, selStart, selEnd }`; gộp các lần gõ liên tiếp trong 500 ms
  hoặc tới khoảng trắng/xuống dòng; mỗi thao tác nút Markdown, dán, chèn ảnh, khôi phục revision là một mục riêng.
  Tối đa 200 mục, không lưu xuống server.
- Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z, Ctrl+Y trong ô tiêu đề và ô soạn (chặn undo gốc của trình duyệt); nút Undo/Redo trên
  thanh công cụ, có `disabled` khi hết.
- Đổi tag/ảnh bìa không vào lịch sử undo (đã có nút bỏ chọn).

## Ảnh và tài sản

- Giữ luồng tải ảnh hiện tại (Cloudinary/`mediaStore`, `purpose='blog'`, chủ sở hữu). Vì bản nháp được tạo ngay khi
  bắt đầu gõ, ảnh luôn tải lên khi đã có bài. Tệp đính kèm/ tài liệu (R2) **không** thêm — không có yêu cầu dùng.
- Tự lưu không kiểm ảnh thân bài (nhanh); commit kiểm như hiện nay (≤ 20 ảnh, ảnh của chính tác giả). Ảnh bìa trong
  bản nháp vẫn phải là asset của tác giả (kiểm khi lưu).
- **Dọn ảnh mồ côi**: hàm Inngest hằng ngày: asset `purpose='blog'` tạo > 7 ngày, `deleted_at IS NULL`, không nằm trong
  `post_asset`, không là bìa của post/post_draft/post_revision, và URL không xuất hiện trong `body_md` của bất kỳ
  post / post_draft / post_revision **cùng tác giả** → soft-delete và đưa vào outbox purge như `retireOrphanAssets`.
  Theo lô, giới hạn mỗi lần chạy.

## Bảo mật và toàn vẹn

- Mọi action lấy `userId` từ phiên và khoá dòng của chính tác giả; bản nháp và revision không có đường đọc công khai.
- Không ghi đè im lặng (version). Commit trong transaction; đăng theo lịch idempotent.
- Validate: bản nháp nhận nội dung một phần (tiêu đề 0–150, thân 0–50000, 0–3 major, coverUrl của mình); commit dùng
  luật đầy đủ hiện có.
- Xoá bài: giữ soft delete hiện tại; post_draft/revision bị xoá theo khi purge xoá cứng post (CASCADE).

## Hiệu năng

- Tự lưu = một `UPDATE` theo khoá chính (+ một `INSERT` revision thỉnh thoảng); không đụng bảng `post`, không revalidate,
  không đọc lại. Payload tối đa ~50 KB.
- Không cache bản nháp/revision (React Query `staleTime: 0` cho trình soạn); trang công khai giữ cache hiện có. Không
  thêm Redis.

## Kiểm tra

- Unit: reducer undo/redo (gộp, giới hạn, redo bị xoá khi có thay đổi mới); hàng đợi tự lưu (debounce, một request,
  bỏ phản hồi cũ, thử lại, 409); quyết định khôi phục IndexedDB; diff dòng; chuyển trạng thái hẹn giờ/lưu trữ.
- Integration (PostgreSQL): tạo bản nháp rỗng; lưu với version đúng/sai (409); nhiều lần lưu không tạo dòng mới;
  revision periodic/manual/commit/restore và giữ 50 bản; commit chép đúng và giữ bài công khai không đổi khi chỉ tự lưu;
  hẹn giờ (tin cậy / chưa tin cậy rồi duyệt) và hàm đăng theo lịch; lưu trữ/lấy lại; người khác không đọc/ghi được;
  dọn ảnh mồ côi không xoá ảnh còn trong bản nháp/revision; slug sinh lại ở lần đăng đầu.
- Trình duyệt: gõ → "Đang lưu…/Đã lưu"; ngắt mạng (DevTools offline) → lỗi rồi tự lưu khi có mạng; tải lại → banner
  khôi phục; hai tab cùng sửa → xung đột; lịch sử → so sánh → khôi phục; hẹn giờ; lưu trữ; undo/redo; 375px.
- `npm test`, `npm run build`; migration chạy trên DB local; production chạy sau khi duyệt.

## Quyết định chi tiết (người viết spec tự chốt sau khi đọc thử)

- `createDraftAction` và `saveDraftAction` yêu cầu email đã xác minh, như `write()` hiện nay.
- Slug sinh lại ở commit đầu tiên có `published_at IS NULL`, kể cả khi commit là gửi duyệt (`pending`) hay hẹn giờ.
- Revision trùng nội dung với bản mới nhất: không tạo dòng mới, nhưng commit **nâng** lý do của bản trùng đó lên
  `commit`, để dấu "Đang hiển thị" luôn trỏ đúng.
- Nút "Lưu nháp" cũ = lưu tay (`saveDraftAction` với `checkpoint: true`), không commit.
- Bài chưa từng đăng có tiêu đề và thân đều rỗng: không hiện ở `/blog/me`.
- Bài `archived` và `scheduled`: trang công khai trả 404, không có trong danh sách, sitemap, bài liên quan, bài nổi bật.
- Thứ tự khoá: mọi đường đi khoá `community.post` **trước**, rồi `community.post_draft` (commit, khôi phục, purge xoá
  cứng theo CASCADE đều theo thứ tự này) để không deadlock; tự lưu chỉ khoá `post_draft`; hàm đăng theo lịch chỉ khoá
  `post`.

## Để người làm quyết định

- Tên file/hook, cách tách component Lịch sử, thuật toán diff cụ thể (miễn LCS theo dòng, có giới hạn).
- Khoảng debounce trong 1–2 s, khoảng revision định kỳ 10–15 phút.
