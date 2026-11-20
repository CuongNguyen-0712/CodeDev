# Blog redesign: layout và UI/UX (design)

Ngày: 2026-11-20. Thay cho phần trình bày (UI) của `2026-11-09-community-blog-design.md`; dữ liệu, kiểm duyệt,
tương tác và thưởng của spec đó giữ nguyên.

## Ý định

Blog học viên đã chạy đủ tính năng (viết, duyệt, tym, comment, report, thưởng), nhưng **trang chưa ra một blog,
trông chưa chuyên nghiệp** (lời người dùng). Feed đang là dòng thời gian kiểu mạng xã hội; trang đọc và trang
viết là các khối xếp chồng. Mục tiêu: người vào /blog thấy ngay một blog biên tập (đọc lướt, chọn bài), trang
đọc bài giống một bài báo, trang viết giống một trình soạn bài thật.

Tham khảo người dùng đưa: trình soạn toàn màn hình có thanh trên riêng, thanh công cụ ngang và panel điểm bên phải
(ảnh mẫu "Duolingo Exams", thay hướng "hai cột trong khung app" chọn trước đó); trang bài có đầu bài căn trái, cột
trái dính (tác giả, ngày, mục lục, chia sẻ) và ảnh bìa đầu cột nội dung (ảnh mẫu Runpod, thay hướng "căn giữa +
hero" chọn trước đó); trang đọc có mục lục kèm tiến độ đọc; trang danh sách kiểu Slothui: tiêu đề giữa, cột lọc
trái (tìm kiếm, sắp xếp, topic), bài nổi bật lớn rồi lưới thẻ 2 cột (thay hướng "danh sách biên tập" chọn trước đó).

## Mục tiêu

1. `/blog`: tiêu đề giữa; cột lọc trái (tìm theo tiêu đề, sắp xếp Mới nhất / Nhiều tym, topic); bài nổi bật tuần
   rồi lưới thẻ 2 cột; bài không ảnh có ô màu theo topic.
2. `/blog/[slug]`: đầu bài căn trái; cột trái dính (tác giả, ngày, mục lục có tiến độ đọc và mục đang đọc, chia
   sẻ, tag); cột phải là ảnh bìa rồi thân bài.
3. `/blog/new`, `/blog/edit/[id]`: trang viết toàn màn hình (thanh trên riêng, thanh công cụ ngang, trang soạn như
   tài liệu) với panel Điểm sẵn sàng đăng / Tag / Ảnh bìa; người viết chọn được ảnh bìa.
4. `/blog/me`: danh sách dòng gọn để quản lý bài (không dùng lưới thẻ), cùng chip, ô ảnh và chữ với `/blog`.
5. Mọi trang đúng ở 375px, desktop, sáng và tối; đủ chuỗi en và vi.

## Không làm (non-goals)

- Trình soạn WYSIWYG: vẫn soạn bằng Markdown (giữ các nút chèn cú pháp vừa làm), chỉ trình bày như trang tài liệu.
- Nút Undo/Redo trên thanh công cụ: dùng Ctrl+Z / Ctrl+Y sẵn có của ô soạn.
- Điểm sẵn sàng tính ở server, lưu điểm, hay chặn đăng bài theo điểm.
- Tìm kiếm full-text (tsvector, xếp hạng, tìm trong thân bài): chỉ làm tìm `ILIKE` theo tiêu đề và đoạn trích.
- Newsletter, nút cảm xúc nhiều mức (ảnh tham khảo có, CodeDev không cần); chỉ giữ tym.
- Đổi dữ liệu kiểm duyệt, thưởng, purge, quyền.
- Đổi trang admin `/admin/blog`.

## Phản mục tiêu (hỏng dù chạy được)

- Bài **không có ảnh** trông như bị lỗi (ô xám, khung trống, hero rỗng).
- Vẫn có cảm giác "mạng xã hội": avatar to đầu thẻ, thanh hành động to dưới mỗi bài trong danh sách.
- Ảnh hero lặp lại đúng ảnh đó ngay dưới trong thân bài.
- Trang đọc bị cache sai (số tym/sắp xếp cũ hàng giờ) hoặc mất prerender.

## Ràng buộc

- Next.js 16 Cache Components: `/blog` và `/blog/[slug]` giữ `'use cache'` + `cacheTag(cacheTags.blog / post)`;
  dữ liệu theo người xem (đã tym, đăng nhập) vẫn là island client như hiện tại.
- i18n: chuỗi trong `messages/en/blog.json` và `messages/vi/blog.json` (next-intl, đang dùng trong `components/blog/*`).
- Theme token sẵn có (`app/globals.css`), shadcn trong `components/shadcn`, icon `react-icons/lu`. Không font mới.
- Ghi dữ liệu qua server action (`actions/blog.actions.js`, `runAction`), đọc qua cached getter (`lib/cachedData.js`).
- Keyset pagination (`lib/keysetCursor.js`); không dùng OFFSET.
- Ảnh chỉ từ `mediaOrigins()`; ảnh bìa phải là asset `purpose='blog'` của chính tác giả (như ảnh trong thân bài).

## Cách làm (approaches)

- **Chọn: làm lại tại chỗ** các component trong `components/blog/` và trang trong `app/(shell)/blog/`, dùng lại
  data layer, server action, React Query. Thay đổi dữ liệu chỉ là: lưu ảnh bìa, sắp xếp theo tym, bài nổi bật
  tuần, tìm theo tiêu đề.
- Bỏ: trình soạn WYSIWYG (thêm dependency lớn, bỏ Markdown vừa làm, người dùng muốn giữ trang viết).
- Bỏ: route "v2" song song sau feature flag (blog chưa lên production, không cần chạy song song).
- Bỏ: giữ dòng thời gian kiểu mạng xã hội; và (sau ảnh mẫu Slothui) danh sách biên tập một cột. Người dùng chọn
  lưới thẻ có bài nổi bật; vấn đề "bài học viên thường không có ảnh" giải bằng ô màu theo topic.

## Thiết kế theo trang (người dùng đã chọn từ mockup)

### 1. `/blog`: tiêu đề giữa, cột lọc trái, bài nổi bật và lưới thẻ

Theo ảnh mẫu người dùng đưa (Slothui blog list), màu và chữ theo theme CodeDev. Mockup:
`.superpowers/brainstorm/…/content/blog-index-v2.html`.

```
                     [Blog CodeDev]
                Kiến thức từ người học
        Kinh nghiệm học lập trình, viết bởi học viên
                [✎ Viết bài] (đã đăng nhập)

Tìm kiếm            ┌──── ảnh ────┐  [Nổi bật tuần này]
[🔍 Tìm bài…]       │             │  Tiêu đề lớn
Sắp xếp             └─────────────┘  Đoạn trích · (av) tác giả · 6 phút · ♥ 12
[Mới nhất ▾]        ┌── ảnh ──┐  ┌─ ô màu ─┐
Theo topic          │         │  │javascript│ (bài không ảnh)
▌Tất cả             └─────────┘  └─────────┘
 sql      4         [react]       [javascript]
 react    3         Tiêu đề       Tiêu đề
 …                  Trích 2 dòng  Trích 2 dòng
                    (av) tên · 5 phút · ♥ 3 · 💬 1   ↗
                              [Xem thêm]
```

- **Đầu trang** căn giữa: chip nhãn nhỏ, h1, mô tả một dòng; nút "Viết bài" (`SignedIn`, chỉ khi đăng nhập) thay
  card Viết bài ở sidebar cũ. Mobile vẫn có link My posts như hiện tại.
- **Cột lọc trái** (từ `lg`, khoảng 11rem, dính khi cuộn):
  - Tìm kiếm: ô bo tròn, submit bằng Enter (form GET `?q=`), có nút xoá khi có chữ.
  - Sắp xếp: `Select` Mới nhất / Nhiều tym (`?sort=top`), đổi là điều hướng.
  - Theo topic: danh sách dọc, vạch trái, mục đang chọn đậm + vạch primary, `aria-current`, kèm số bài.
  - Mọi bộ lọc giữ nhau trong URL (`q`, `tag`, `sort`).
- **Dưới `lg`**: ô tìm kiếm và sắp xếp trên một hàng; topic thành hàng pill cuộn ngang (như hiện tại).
- **Bài nổi bật** (chỉ trang 1, khi không có `q` và `tag`): bài published nhận nhiều tym nhất trong 7 ngày (đếm
  `post_like.created_at`), ưu tiên bài có ảnh; không có tym tuần thì lấy bài mới nhất có ảnh; không có thì không
  hiện. Ảnh trái (16:9) và chữ phải từ `md`: chip "Nổi bật tuần này", tiêu đề lớn, đoạn trích, tác giả, thời gian
  đọc, số tym. Dưới `md` ảnh trên chữ dưới. Bài nổi bật không lặp lại trong lưới (lọc theo `id`).
- **Thẻ trong lưới** (1 cột, 2 cột từ `md`): ảnh 16:9 bo góc lớn; chip topic đầu tiên (link lọc); tiêu đề clamp 2
  dòng (link trải cả thẻ); đoạn trích clamp 2 dòng; hàng cuối: avatar nhỏ, tên tác giả, thời gian đọc · ♥ · 💬 (số
  sống từ feed-state như hiện tại), icon ↗ bên phải (trang trí, `aria-hidden`). Không khung thẻ, không thanh hành
  động.
- **Bài không ảnh**: ô 16:9 cùng kích thước, nền `primary-soft`, tên topic đầu tiên chữ lớn đậm màu `primary-ink`
  ở giữa (không topic thì "CodeDev"). Là `aria-hidden`, không có `alt`.
- **Kết quả tìm**: dòng "N kết quả cho “q”" kèm link xoá; rỗng thì Empty "Không tìm thấy bài nào" + nút xoá tìm.
- Load more ("Xem thêm"), skeleton (`BlogSkeleton`) và trạng thái rỗng đổi theo hình lưới mới.

### 2. `/blog/[slug]`: trang đọc

Theo ảnh mẫu người dùng đưa (Runpod blog detail), dùng màu và chữ theo theme CodeDev. Mockup:
`.superpowers/brainstorm/…/content/post-page-v2.html`.

```
[postgres]
Tiêu đề lớn căn trái, tối đa ~3 dòng
Đoạn trích căn trái

┌ cột trái, dính ┐   ┌──────── ảnh bìa (16:9, rộng bằng cột chữ) ────────┐
│ Tác giả        │   └───────────────────────────────────────────────────┘
│ (av) tên       │   thân bài 40rem
│ 4 bài viết     │   ## Mục 1 …
│ Ngày đăng      │   ...
│ 12/11 · 6 phút │   ♥ 3  💬 1                                   Report
│ Mục lục   34%  │   Comments …
│ ▬▬▬▭▭▭         │   Bài liên quan (thẻ lưới như /blog)
│ ▌mục đang đọc  │
│ Chia sẻ 🔗 𝕏 f in│
│ Tag  [sql] …   │
└────────────────┘
```

- **Đầu bài** căn trái, thẳng mép với cột trái: topic đầu tiên dạng chip (link lọc), tiêu đề lớn (giữ thang chữ
  h1 hiện tại, rộng tối đa ~48rem), đoạn trích `text-muted-foreground`.
- **Bố cục từ `lg`**: lưới hai cột, cột trái khoảng 15rem, cột phải tối đa 40rem (cột chữ hiện tại), cả khối căn
  giữa trang. Cột trái `sticky` dưới header, cuộn riêng nếu cao hơn màn hình.
- **Cột trái**, từng nhóm có nhãn nhỏ đậm:
  - Tác giả: avatar, tên (link hồ sơ), số bài đã đăng. Thay thẻ tác giả cuối bài (bỏ thẻ đó).
  - Ngày đăng: icon lịch, ngày, thời gian đọc.
  - Mục lục: phần trăm và thanh tiến độ đọc theo vị trí cuộn trong thân bài; mục đang đọc đánh dấu (primary-ink,
    nền primary-soft, vạch trái) và có `aria-current`. Ẩn cả nhóm khi dưới 2 heading.
  - Chia sẻ: nút copy link (giữ `navigator.share` khi có) và link chia sẻ X, Facebook, LinkedIn (URL share công khai,
    mở tab mới, không SDK).
  - Tag: pill các tag còn lại, link lọc `/blog?tag=`.
- **Cột phải**: ảnh bìa rồi thân bài. Ảnh bìa theo thứ tự: (1) ảnh tác giả đã chọn; (2) chưa chọn thì ảnh đầu tiên
  trong thân bài, và ảnh đó **không render lại** trong thân bài; (3) không có ảnh thì thân bài bắt đầu ngay, không
  ô trống. Rộng bằng cột chữ, tỉ lệ 16:9 `object-cover`, bo góc lớn, ưu tiên tải (không lazy).
- **Cuối bài** (trong cột phải): thanh tym/comment bên trái, Report bên phải (Share đã lên cột trái); comment (đang
  có); bài liên quan: tối đa 2 thẻ cùng kiểu lưới `/blog` (2 cột từ `md`).
- **Dưới `lg`** (gồm 375px): một cột. Sau đoạn trích là một dòng meta (avatar nhỏ, tên, ngày, thời gian đọc); ảnh
  bìa; mục lục thu gọn thành một ô "Mục lục · 34%" bấm mở (`<details>`, ẩn khi dưới 2 heading); thân bài; Chia sẻ và
  tag chuyển xuống thanh cuối bài.
- Ảnh trong thân bài giữ kiểu vừa sửa (không khung, chú thích chỉ khi có tên thật).

### 3. `/blog/new`, `/blog/edit/[id]`: trang viết toàn màn hình

Theo ảnh mẫu người dùng đưa ("Duolingo Exams" editor), màu và chữ theo theme CodeDev. Mockup:
`.superpowers/brainstorm/…/content/editor-v2.html`.

```
┌ ✕  Tiêu đề bài (hoặc "Bài viết mới")  [Nháp · đã lưu 12:04]        [Lưu nháp] [Gửi duyệt] ┐
├ [Đoạn văn ▾] | B I `c` 🔗 • 1. ❝ ``` 🖼              [Soạn|Xem trước] | ▣ Ẩn panel     ┤
│                                                                                          │
│        Tiêu đề lớn, không viền                         ┌ Điểm sẵn sàng đăng ┐            │
│        ô soạn Markdown không viền,                     │   ◠ 72             │            │
│        rộng như cột chữ trang đọc (40rem)              │ ✓/○ từng mục       │            │
│        …                                               ├ Tag ───────────────┤            │
│        Markdown · Ctrl+B, Ctrl+K · 412 từ · 3 phút     ├ Ảnh bìa ───────────┤            │
└──────────────────────────────────────────────────────────────────────────────────────────┘
```

- **Toàn màn hình**: hai route chuyển ra khỏi `(shell)` sang một route group riêng (ví dụ `app/[locale]/(focus)/blog/
  new` và `…/edit/[id]`), theo mẫu `app/[locale]/learning/[id]` đang chạy không có shell. Group này bọc
  `PageMessages namespaces={["blog"]}` như `blog/layout.jsx`. URL giữ nguyên.
- **Thanh trên** (dính): nút ✕ (về `/blog/me`; có thay đổi chưa lưu thì `ConfirmDialog` hỏi trước khi rời); tiêu đề
  bài cắt một dòng (rỗng thì "Bài viết mới"); badge trạng thái (Nháp / Chờ duyệt / Đã đăng / Bị từ chối / Bị ẩn) kèm
  "đã lưu HH:mm" sau lần lưu gần nhất; bên phải Lưu nháp (outline) và nút chính (Đăng / Gửi duyệt / Lưu thay đổi /
  Gửi kháng nghị). Thay thanh nút dính đáy. Dưới `sm` chỉ còn ✕, badge và nút chính; Lưu nháp vào menu `⋯`.
- **Thanh công cụ** (dính dưới thanh trên, cuộn ngang dưới `md`):
  - Ô chọn khối: Đoạn văn / Heading 2 / 3 / 4 (thay ba nút H2 H3 H4; Đoạn văn bỏ dấu `#` của dòng).
  - Nút: Đậm, Nghiêng, Code, Link, Danh sách, Danh sách số, Trích dẫn, Khối code có tên file, Ảnh. Thêm vào
    `lib/blog/markdownInsert.mjs` các action `italic`, `olist`, `quote`, `paragraph`.
  - Bên phải: tab Soạn / Xem trước; nút "Ẩn panel" bật tắt cột phải (nhớ bằng `localStorage`, bọc try/catch).
- **Trang soạn**: nền trang `muted` rất nhẹ, cột giữa rộng 40rem như trang đọc; tiêu đề ô lớn không viền (giữ 150 ký
  tự, bộ đếm, lỗi tại ô); ô soạn Markdown không viền, tự cao theo nội dung; dòng cuối: gợi ý phím tắt, số từ, thời
  gian đọc. Xem trước dùng đúng cỡ chữ trang đọc trong cùng cột.
- **Cột phải** (từ `lg`, khoảng 16rem, dính; dưới `lg` mở bằng nút "Kiểm tra (72)" trên thanh công cụ thành `Sheet`):
  - Thông báo kháng nghị / bị từ chối / bị ẩn (khi có) ở trên cùng.
  - **Điểm sẵn sàng đăng**: vòng bán nguyệt 0–100 (SVG, màu primary; `aria-label` nêu điểm) và danh sách mục ✓/○.
    Tính trên trình duyệt từ form, không gọi server, **không chặn đăng**. Mục và trọng số trong
    `lib/blog/readiness.mjs` (hàm thuần, có test): tiêu đề 20–100 ký tự (20), có ít nhất 1 tag (15), có ảnh bìa hoặc
    ảnh trong bài (15), ít nhất 2 heading (20), từ 300 từ (20), mọi khối code ghi ngôn ngữ (10; không có khối code
    thì đạt). Mục chưa đạt là gợi ý chữ thường; bấm vào thì focus đúng ô (tiêu đề, tag, ảnh bìa).
  - **Tag**: ô tag hiện có.
  - **Ảnh bìa**: xem trước; chọn ảnh có trong bài hoặc tải ảnh mới (upload hiện có); bỏ chọn. Ghi chú "Hiện ở đầu
    bài và trên trang Blog". Không chọn thì dùng ảnh đầu tiên của bài.
- Skeleton của editor đổi theo bố cục toàn màn hình (thanh trên, thanh công cụ, trang, cột phải).

### 4. `/blog/me`

- Danh sách dòng để quản lý (không lưới thẻ; nhiều bài nháp không ảnh): ô ảnh nhỏ bên trái (khoảng 6rem 16:9, ảnh
  bìa hoặc ô màu theo topic như `/blog`), tiêu đề, dòng meta (badge trạng thái, cập nhật, tym, comment); lý do từ
  chối / ngày xoá / kháng nghị dưới tiêu đề; thao tác Sửa (hoặc Kháng nghị) và Xoá ở cuối dòng.
- Giữ Empty, ErrorReload, ConfirmDialog đang có.

## Thay đổi dữ liệu và server

- **Ảnh bìa**: `community.post.cover_asset_id` đã có (migration 021) nhưng chưa ai ghi.
  - `postInputSchema` / `postPatchSchema` thêm `coverUrl` (URL hoặc null, tuỳ chọn).
  - Khi lưu: `coverUrl` phải khớp một asset `purpose='blog'` còn sống của tác giả (như kiểm ảnh thân bài hiện
    tại); ghi `cover_asset_id` và đưa asset đó vào `post_asset` để purge xoá đúng.
  - Đọc: `cover` của bài = URL asset bìa nếu có, nếu không thì `coverImage(body)` như hiện tại; thêm cờ cho trang
    đọc biết hero đến từ thân bài (để bỏ ảnh đó khỏi thân bài).
- **Sắp xếp Nhiều tym**: `listPublished` nhận `sort: "new" | "top"`; `top` theo `(like_count DESC, published_at
  DESC, id DESC)`, cursor 3 phần. Cached getter theo `(tag, sort)`.
- **Bài nổi bật tuần**: query mới trả 1 bài published: nhiều `post_like` có `created_at >= now() - 7 ngày` nhất,
  ưu tiên bài có ảnh (bìa hoặc ảnh thân bài); không có thì bài mới nhất có ảnh; không có thì null. Cached với
  `cacheTag(cacheTags.blog)`.
- **Tìm theo tiêu đề**: `listPublished` nhận thêm `q` (trim, 2–100 ký tự, escape `%` `_` `\`); lọc
  `title ILIKE '%q%' OR excerpt ILIKE '%q%'` trên bài published, kết hợp `tag` và `sort`, cùng keyset cursor. Khi
  có `q` thì gọi thẳng query (không qua cached getter, không có bài nổi bật); không có `q` thì giữ cached getter
  theo `(tag, sort)`. Không thêm index: quét tuần tự trên vài trăm bài là đủ nhanh
  (`shortcut: seq scan, thêm pg_trgm GIN khi bài published vượt vài nghìn`). Schema query param `q` qua zod ở page.
- **Tác giả ở cột trái**: số bài đã đăng của tác giả, kèm trong dữ liệu bài (cached cùng bài).

## Quyết định chi tiết (người viết spec tự chốt, sau khi đọc thử)

- **Độ tươi của Nhiều tym và bài nổi bật tuần:** tym không làm mới cache blog (đúng như hiện tại). Hai getter này
  dùng `cacheLife` ngắn (khoảng stale 60s / revalidate 120s); số tym hiển thị vẫn sống từ feed-state. Thứ tự trễ
  vài phút là chấp nhận được; không revalidate tag blog trên mỗi tym.
- **Cursor `top` khi số tym đổi giữa các trang:** trang 1 cache, trang sau sống, nên có thể trùng hoặc sót bài.
  Client bỏ trùng theo `id` khi nối trang; sót một bài hiếm khi xảy ra là chấp nhận được.
- **Ảnh bìa được chọn gì:** một ảnh đang có trong thân bài, hoặc ảnh tải mới không nằm trong thân bài. Vì thế
  `replaceAssets` (đang dựng lại `post_asset` chỉ từ URL thân bài) phải tính cả URL ảnh bìa.
  - Asset bìa bị xoá (`cover_asset_id` ON DELETE SET NULL) thì quay về ảnh đầu tiên của thân bài.
  - Tác giả xoá khỏi thân bài đúng ảnh đã chọn làm bìa: ảnh bìa vẫn giữ (asset vẫn của họ và vẫn được liên kết).
- **Đổi ảnh bìa trên bài đã đăng:** như sửa tiêu đề hay thân bài hiện nay (`lib/blog/status.mjs`: bài đã đăng sửa
  vẫn ở trạng thái đã đăng), không duyệt lại; lưu và revalidate như mọi lần sửa.
- **Hero không lặp:** URL của ảnh hero (dù là ảnh bìa đã chọn hay ảnh đầu tiên lấy làm mặc định) bị bỏ ở **lần
  xuất hiện đầu tiên** trong thân bài; các lần sau vẫn hiện. `BlogMarkdown` nhận thêm URL cần bỏ.
- **Số bài của tác giả (cột trái):** bài đã đăng, chưa xoá (không tính bị ẩn, nháp, chờ duyệt). Cache cùng bài; có thể
  cũ đến khi bài đó được làm mới, chấp nhận được.

## Để người làm quyết định

- Chi tiết khoảng cách, cỡ ảnh nhỏ, cỡ hero trong khung đã nêu; tuân token và thang chữ sẵn có.
- Cách tính tiến độ đọc (IntersectionObserver hay scroll) miễn mượt và tôn trọng `prefers-reduced-motion`.
- Tên component, cách tách file; có tách `PostGridCard` / `FeaturedPost` mới hay đổi `PostCard`.
- Ô màu bài không ảnh dùng chung cho lưới, bài nổi bật (khi rơi vào trường hợp không ảnh) và `/blog/me`.

## Kiểm tra

- Test: lưu/đọc ảnh bìa (asset của người khác bị từ chối, bỏ chọn, purge giữ/xoá đúng), sắp xếp `top` và cursor,
  bài nổi bật tuần (ưu tiên có ảnh, fallback, không lặp trong lưới), tìm `q` (escape ký tự đặc biệt, kết hợp
  tag/sort, cursor), hero không lặp trong thân bài, trang đọc không ảnh không có ô trống, thẻ lưới không ảnh có ô
  màu topic, mục lục đánh dấu mục đang đọc, cột trái dính từ `lg` và gộp thành dòng meta + mục lục thu gọn dưới `lg`,
  `readiness.mjs` (từng mục và tổng điểm), action Markdown mới (`italic`, `olist`, `quote`, `paragraph`), trang viết
  không có header/sidebar app và hỏi trước khi rời khi chưa lưu.
- Trình duyệt: `/blog` (có/không ảnh, sort, tag), bài có/không ảnh bìa, editor chọn/bỏ ảnh bìa, `/blog/me`; ở
  375px, desktop, sáng/tối. `ui-consistency:verifying` trước khi xong.
- `npm test`, `npm run build`.
