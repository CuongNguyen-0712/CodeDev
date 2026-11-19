# Rà soát query — bước 0 (công cụ đo, bảng rà soát) + L0 (khung chung) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Có bộ đếm round trip DB/Redis theo request, có bảng rà soát phủ kín, và giảm request cố định của mỗi trang đã đăng nhập từ 6 xuống ≤ 4.

**Architecture:** Bộ đếm dùng `AsyncLocalStorage`, mở phạm vi ở `apiRoute` / `runAction`, ghi tại `lib/db.js` và `lib/cache.js`. L0 bỏ hai request: chuông chỉ lấy số đếm và gộp chung một lượt với badge chat qua `GET /api/user/badges?include=…`; `RankUpWatcher` không gọi `/ranking/me` khi mount, chỉ gọi sau khi có phần thưởng. Poll session 60 s → 300 s.

**Tech Stack:** Next.js 16 (App Router, Cache Components), React 19, TanStack Query v5, next-auth v4, `pg` / `@neondatabase/serverless`, Redis (`lib/cache.js`), Vitest.

**Spec:** `docs/superpowers/specs/2026-11-18-query-call-optimization-design.md`

## Global Constraints

- Không thêm dependency.
- Hành vi sản phẩm không đổi. Ngoại lệ đã chấp nhận trong plan này: xem Task 5 (toast lên hạng ở trình duyệt chưa có mốc so sánh).
- Không đổi markup hay class của giao diện. Nếu một bước buộc phải đổi thứ người dùng nhìn thấy: dừng, chạy `ui-consistency:adjusting` cho phần đó.
- Đọc qua `GET` route, ghi qua server action; route/action/component không gọi `db/*` (`docs/api-conventions.md`).
- Đổi shape response thì sửa mọi consumer trong cùng task; không giữ field hay route cũ "phòng hờ".
- Không cache dữ liệu theo người dùng nếu không được xoá khi chính người đó ghi.
- Không nới validate, rate limit, kiểm tra quyền, xử lý lỗi.
- Không đụng `db/schema.sql`. Không có migration trong plan này.
- Ngân sách round trip tính cho cache lạnh, đường thành công.
- Nhánh: `perf/query-audit-l0` tách từ `develop`. Mỗi task một commit. Trước mỗi commit: `npm test` và `npm run lint` pass.

## Review Focus

1. Hai request chạy đồng thời: mỗi phạm vi đếm chỉ thấy câu của chính nó, không cộng nhầm (Task 1).
2. Lượt gọi badge gộp bị lỗi (mạng, 500): mọi caller của lượt đó nhận lỗi, lượt gọi kế tiếp tạo request mới, không treo (Task 3).
3. `include` rỗng, lạ hoặc lặp ở `/api/user/badges`: lạ/rỗng → 400, lặp → tính một lần; chưa đăng nhập → 401 (Task 3).
4. "Mark all read" khi danh sách chuông chưa từng được tải: số đếm vẫn về 0 (Task 4).
5. Đổi tài khoản trên cùng trình duyệt, hoặc `localStorage` ném lỗi (chế độ riêng tư): không toast lên hạng sai, không crash (Task 5).

---

### Task 1: Bộ đếm round trip theo request

**Files:**
- Create: `lib/queryCount.js`
- Modify: `lib/db.js:92-121`, `lib/cache.js` (`exec` ở `:299-309` và mọi chỗ khác gửi lệnh tới `this.client`), `lib/routeHandler.js:38-66`, `lib/serverAction.js:18-50`, `.env.example:68-69`
- Create: `__tests__/helpers/coldCount.js`
- Test: `__tests__/lists/queryCount.test.js`, `__tests__/lists/queryCount.integration.test.js`, thêm case vào `__tests__/lists/apiRoute.test.js`

**Interfaces:**
- Produces:
  - `countQueries(fn: () => Promise<T>): Promise<{ result: T, db: number, redis: number, dbMs: number }>` — chạy `fn` trong một phạm vi đếm. Gọi lồng trong phạm vi đang mở: dùng lại phạm vi ngoài và trả về phần tăng thêm trong lúc `fn` chạy.
  - `recordDb(ms: number): void`, `recordRedis(): void` — không làm gì khi không có phạm vi (cron, job, proxy).
  - `queryWarnThreshold(): number` — đọc env `DB_QUERY_WARN`; không đặt: `10` khi `NODE_ENV !== "production"`, `0` (tắt) ở production.
  - `__tests__/helpers/coldCount.js`: `countCold(fn)` — xoá cache bộ nhớ của `redis` rồi gọi `countQueries(fn)`.

- [ ] **Step 1: Viết test đơn vị (chưa có code)** trong `__tests__/lists/queryCount.test.js`:

```js
it("counts inside a scope", async () => {
    const r = await countQueries(async () => { recordDb(5); recordDb(7); recordRedis(); return "x"; });
    expect(r).toEqual({ result: "x", db: 2, redis: 1, dbMs: 12 });
});
it("does nothing outside a scope", () => {
    expect(() => { recordDb(1); recordRedis(); }).not.toThrow();
});
it("keeps concurrent scopes apart", async () => {
    const tick = () => new Promise((r) => setTimeout(r, 5));
    const [a, b] = await Promise.all([
        countQueries(async () => { recordDb(1); await tick(); recordDb(1); }),
        countQueries(async () => { await tick(); recordDb(1); }),
    ]);
    expect([a.db, b.db]).toEqual([2, 1]);
});
it("a nested call reports its own share and adds to the outer scope", async () => {
    let inner;
    const outer = await countQueries(async () => {
        recordDb(1);
        inner = await countQueries(async () => { recordDb(1); recordDb(1); });
    });
    expect(inner.db).toBe(2);
    expect(outer.db).toBe(3);
});
it("warn threshold: env wins, default 10 outside production, 0 in production", () => { /* stub env, assert 3 values */ });
```

- [ ] **Step 2: Chạy, xác nhận fail.** Run: `npx vitest run __tests__/lists/queryCount.test.js` — Expected: FAIL (`lib/queryCount` không tồn tại).

- [ ] **Step 3: Viết `lib/queryCount.js`** theo Interfaces, dùng `AsyncLocalStorage` từ `node:async_hooks`.

- [ ] **Step 4: Chạy lại.** Expected: PASS.

- [ ] **Step 5: Viết test integration** `__tests__/lists/queryCount.integration.test.js` (bỏ qua khi không có `DATABASE_URL`, theo mẫu `__tests__/lists/roadmapCache.integration.test.js:4-6`):

```js
it("sql() is one round trip", async () => {
    expect((await countQueries(() => sql("SELECT 1"))).db).toBe(1);
});
it("a transaction counts BEGIN and COMMIT", async () => {
    expect((await countQueries(() => withTransaction((c) => c.query("SELECT 1")))).db).toBe(3);
});
it("dbPool.query is one round trip", async () => {
    expect((await countQueries(() => dbPool.query("SELECT 1"))).db).toBe(1);
});
it("a failed query still counts", async () => {
    const r = await countQueries(() => sql("SELECT nope").catch(() => null));
    expect(r.db).toBe(1);
});
```

- [ ] **Step 6: Chạy, xác nhận fail** (đếm ra 0).

- [ ] **Step 7: Nối bộ đếm vào `lib/db.js`.** `sql()` gọi `recordDb(ms)` đúng một lần mỗi lượt gọi, cả khi lỗi. `dbPool.query` cũng vậy. `dbPool.connect()` trả về `Proxy` của client, chỉ chặn `query` để ghi rồi chuyển tiếp nguyên tham số; **không** gán đè `client.query` (client được pool dùng lại, `pool.query` nội bộ cũng gọi `client.query`, gán đè sẽ đếm đôi).

- [ ] **Step 8: Nối vào `lib/cache.js`.** Gọi `recordRedis()` ngay trước mỗi lệnh gửi tới `this.client` (trong `exec` và các chỗ gọi `this.client.*` trực tiếp như `:391-392`). Đường cache bộ nhớ không đếm. Thêm `clearMemory()` vào `RedisClientWrapper` nếu chưa có hàm tương đương; `countCold` dùng nó.

- [ ] **Step 9: Chạy integration test.** Expected: PASS.

- [ ] **Step 10: Thêm case vào `__tests__/lists/apiRoute.test.js`** (dùng cách mock session sẵn có của file):

```js
it("reports query counts in Server-Timing outside production", async () => {
    const res = await apiRoute(async () => ({ ok: true }), { auth: "none" })(new Request("http://localhost/api/x"));
    expect(res.headers.get("Server-Timing")).toMatch(/^db;dur=[\d.]+;desc="\d+ queries", redis;desc="\d+ commands"$/);
});
it("warns when a request passes the threshold", async () => { /* DB_QUERY_WARN=1, handler gọi recordDb 2 lần, expect console.warn với "[queries] api/x: 2 db" */ });
```

- [ ] **Step 11: Chạy, xác nhận fail.**

- [ ] **Step 12: Mở phạm vi trong `apiRoute` và `runAction`.** Bọc toàn bộ thân (kể cả đọc session và limiter) bằng `countQueries`. Sau khi xong: nếu `queryWarnThreshold() > 0` và `db` vượt ngưỡng thì `console.warn("[queries] <context>: <db> db, <redis> redis, <dbMs> ms")`. `apiRoute`: khi `NODE_ENV !== "production"`, thêm header `Server-Timing: db;dur=<dbMs>;desc="<db> queries", redis;desc="<redis> commands"` vào response JSON do chính `apiRoute` tạo (không đụng `Response` handler tự trả, không đụng `errorResponse`). `runAction`: chỉ log.

- [ ] **Step 13: Thêm vào `.env.example`** sau dòng `DB_STATEMENT_TIMEOUT_MS`: `DB_QUERY_WARN=` kèm một dòng comment giải thích (ngưỡng số câu mỗi request để log; `0` tắt; mặc định 10 ngoài production).

- [ ] **Step 14: Chạy toàn bộ.** Run: `npm test` và `npm run lint` — Expected: PASS.

- [ ] **Step 15: Commit.** `git commit -m "feat(db): per-request query and redis counter"`

---

### Task 2: Bảng rà soát và số đo L0 trước khi sửa

**Files:**
- Create: `docs/query-audit.md`

**Interfaces:**
- Consumes: header `Server-Timing` và log `[queries]` của Task 1.
- Produces: `docs/query-audit.md` với các mục cố định mà các luồng sau điền vào: `## 1. DB`, `## 2. API và action`, `## 3. Client`, `## 4. Request mỗi trang`, `## 5. Tab để yên`.

- [ ] **Step 1: Lập khung ba bảng**, cột "Kết luận" và "Hành động" để trống:
  - `## 1. DB` — cột `Hàm | File:dòng | Luồng | Kết luận | Hành động`. Một dòng cho mỗi method của object export trong `db/*.db.js` và `db/roadmap.js`, và một dòng cho mỗi file `db/functions/*.sql`.
  - `## 2. API và action` — cột `Endpoint | File | Round trip DB | Redis | Field thừa | Luồng | Hành động`. Một dòng cho mỗi method export (`GET`, `POST`, …) của mỗi `app/api/**/route.js`, và mỗi `export async function` trong `actions/*.actions.js`.
  - `## 3. Client` — cột `Hook | Key | Endpoint | Preset | Số nơi gọi | Luồng | Hành động`. Một dòng cho mỗi factory trong `queries/*.query.js`, mỗi hook `use*` trong `mutations/*.mutation.js`, và mỗi `useQuery(` / `useInfiniteQuery(` / `useMutation(` viết inline trong `components/` và `app/`.
  - Cột "Luồng" điền ngay theo §5.4 của spec (L0–L8); chưa rõ thì `L8`.

- [ ] **Step 2: Kiểm phủ kín.** Ghi ở đầu file số dòng mỗi bảng và lệnh đã dùng để đếm nguồn. Số file phải khớp:

Run: `git ls-files "db/*.db.js" db/roadmap.js | wc -l` ; `git ls-files "db/functions/*.sql" | wc -l` ; `git ls-files "app/api/**/route.js" | wc -l` ; `git ls-files "actions/*.actions.js" "queries/*.query.js" "mutations/*.mutation.js" | wc -l`
Expected: mỗi file trong các danh sách này xuất hiện ít nhất một lần trong bảng tương ứng (kiểm bằng `grep -c` tên file trong `docs/query-audit.md`).

- [ ] **Step 3: Đo L0 trước khi sửa.** Chạy app local (`npm run services:up`, rồi dev server), đăng nhập bằng một tài khoản seed trong `db/seeds`. Với mỗi trang `/home`, `/course`, `/course/<id>`, `/learning/<id>`, `/messages`, `/profile`, `/admin`: tải cứng, chờ trang yên, ghi vào `## 4. Request mỗi trang` danh sách request tới `/api/*` và server action, cột "Trước". Với mỗi request thuộc khung chung (`/api/auth/session`, `/api/ranking/me`, `/api/pusher/auth`, `/api/user/me`, `/api/user/notifications`, `/api/chat/unread`) ghi số `db` / `redis` đọc từ `Server-Timing`.

- [ ] **Step 4: Đo tab để yên.** Mở `/home`, không thao tác 10 phút, ghi vào `## 5. Tab để yên` số request theo endpoint, cột "Trước".

- [ ] **Step 5: Commit.** `git commit -m "docs: query audit skeleton and L0 baseline"`

---

### Task 3: `GET /api/user/badges` và client gộp lượt gọi

**Files:**
- Create: `app/api/user/badges/route.js`, `clients/badges.client.js`
- Modify: `services/notification.service.js` (thêm `unreadCount`), `clients/chat.client.js:10-11`, `clients/user.client.js`, `keys/user.keys.js`, `queries/user.query.js`, `docs/api-conventions.md` §5
- Delete: `app/api/chat/unread/route.js`
- Test: `__tests__/notifications/badgesRoute.test.js`, `__tests__/notifications/badgesClient.test.js`; sửa case của route unread trong `__tests__/chat/chatRoutes.test.js` nếu có

**Interfaces:**
- Consumes: `chatService.unreadCounts({ userId }) → { unread, requests }` (`services/chat.service.js:372`), `notificationDb.unreadCount({ userId })` (`db/notification.db.js:44`).
- Produces:
  - `GET /api/user/badges?include=chat,notifications` → `{ chat?: { unread: number, requests: number }, notifications?: number }`. `auth: "required"`, `limiter: rateLimiters.api`, `context: "api/user/badges"`. Chỉ tính phần được `include`; các phần chạy song song.
  - `notificationService.unreadCount({ userId }): Promise<number>`.
  - `getBadge(name: "chat" | "notifications"): Promise<any>` trong `clients/badges.client.js`.
  - `chatClient.getUnread()` giữ nguyên chữ ký và kết quả `{ unread, requests }`, bên trong gọi `getBadge("chat")`. Key `chatKeys.unread()` và `chatQueries.unread()` **không đổi**.
  - `userClient.getUnreadNotificationCount(): Promise<number>` = `getBadge("notifications")`.
  - `userKeys.notificationCount()` = `[...userKeys.notifications(), 'count']` (nằm dưới prefix `notifications`, nên mọi invalidate hiện có theo prefix đều phủ nó).
  - `userQueries.notificationCount(status)` = `{ queryKey: userKeys.notificationCount(), queryFn: () => userClient.getUnreadNotificationCount(), enabled: status === 'authenticated', ...QUERY_TIMES.personal, refetchOnWindowFocus: true }`.

- [ ] **Step 1: Viết test route** `__tests__/notifications/badgesRoute.test.js` (mock session và service theo mẫu `__tests__/notifications/notificationsRoute.test.js`):

```js
it("returns only what include asks for", async () => { /* ?include=chat → body.data = { chat: { unread: 2, requests: 1 } }; notificationService.unreadCount không được gọi */ });
it("returns both, each computed once for a repeated name", async () => { /* ?include=chat,notifications,chat → { chat: {...}, notifications: 3 }; chatService.unreadCounts gọi 1 lần */ });
it("rejects an unknown or empty include with 400", async () => { /* ?include=chat,admin → 400 ; không có include → 400 ; ?include= → 400 */ });
it("is 401 when signed out", async () => { /* session null → 401 */ });
```

- [ ] **Step 2: Chạy, xác nhận fail.** Run: `npx vitest run __tests__/notifications/badgesRoute.test.js`

- [ ] **Step 3: Viết `notificationService.unreadCount` và route.** Danh sách cho phép: `["chat", "notifications"]`. Lỗi: `new ApiError("Invalid include", 400)`.

- [ ] **Step 4: Chạy lại.** Expected: PASS.

- [ ] **Step 5: Viết test client** `__tests__/notifications/badgesClient.test.js` (mock `@/clients/api.client`, dùng `vi.useFakeTimers()`):

```js
it("two calls in the same tick share one request", async () => {
    get.mockResolvedValue({ data: { chat: { unread: 1, requests: 0 }, notifications: 4 } });
    const a = getBadge("notifications"); const b = getBadge("chat");
    await vi.runAllTimersAsync();
    expect(get).toHaveBeenCalledTimes(1);
    expect(get).toHaveBeenCalledWith("/user/badges", { params: { include: "chat,notifications" } });
    expect(await a).toBe(4); expect(await b).toEqual({ unread: 1, requests: 0 });
});
it("the same name twice in a tick is sent once", async () => { /* include: "chat"; cả hai promise cùng kết quả */ });
it("calls in different ticks are separate requests", async () => { /* 2 lần get */ });
it("a failed batch rejects every caller and the next call starts fresh", async () => {
    get.mockRejectedValueOnce(new Error("down")).mockResolvedValueOnce({ data: { chat: { unread: 0, requests: 0 } } });
    const a = getBadge("chat"); const b = getBadge("notifications");
    await vi.runAllTimersAsync();
    await expect(a).rejects.toThrow("down"); await expect(b).rejects.toThrow("down");
    const c = getBadge("chat"); await vi.runAllTimersAsync();
    expect(await c).toEqual({ unread: 0, requests: 0 });
});
```

- [ ] **Step 6: Chạy, xác nhận fail.**

- [ ] **Step 7: Viết `clients/badges.client.js`.** Các lượt gọi trong cùng một macrotask gom vào một lô, gửi bằng `setTimeout(…, 0)` (không dùng microtask: hai component trong navbar có thể chạy effect ở hai lượt flush khác nhau). `include` = các tên không lặp, sắp theo bảng chữ cái, nối bằng `,`.

- [ ] **Step 8: Chạy lại.** Expected: PASS.

- [ ] **Step 9: Chuyển consumer.** `chatClient.getUnread` và `userClient.getUnreadNotificationCount` gọi `getBadge`; thêm key và query theo Interfaces; xoá `app/api/chat/unread/route.js` và case test của nó; thêm một dòng vào bảng `docs/api-conventions.md` §5: `GET /api/chat/unread` → `GET /api/user/badges?include=chat`.

- [ ] **Step 10: Kiểm không còn caller cũ.** Run: `grep -rn "chat/unread" --include=*.js --include=*.jsx app clients components lib loadtest scripts __tests__` — Expected: không có kết quả.

- [ ] **Step 11: Chạy toàn bộ.** Run: `npm test` và `npm run lint` — Expected: PASS (các test chat dùng `chatKeys.unread()` không phải sửa).

- [ ] **Step 12: Commit.** `git commit -m "feat(api): badges endpoint, chat and notification counts in one request"`

---

### Task 4: Chuông chỉ lấy số đếm, danh sách tải khi mở

**Files:**
- Modify: `components/ui/notificationCenter.jsx:110-125` (và trigger của Popover), `components/notifications/notificationsPage.jsx:82-93`, `queries/user.query.js:53-68`, `services/notification.service.js:119-132`, `clients/user.client.js:24`
- Test: `__tests__/notifications/notificationCenter.test.jsx`, `__tests__/notifications/notificationService.test.js`, `__tests__/notifications/notificationsRoute.test.js`

**Interfaces:**
- Consumes: `userQueries.notificationCount(status)`, `userKeys.notificationCount()` (Task 3).
- Produces: `notificationService.list()` trả `{ items, hasMore, nextCursor }` (bỏ `unreadCount`, bỏ câu đếm: 2 → 1 round trip). `userQueries.notifications()` bỏ `refetchOnWindowFocus: true`.

- [ ] **Step 1: Sửa test chuông** `__tests__/notifications/notificationCenter.test.jsx`: mock `userClient` có thêm `getUnreadNotificationCount`; `renderBell(n)` cho hàm này trả `n`. Giữ các case badge hiện có, thêm:

```js
it("does not load the list until the bell is opened", async () => {
    renderBell(3);
    await screen.findByLabelText("Notifications (3 unread)");
    expect(getNotifications).not.toHaveBeenCalled();
    fireEvent.click(screen.getByLabelText("Notifications (3 unread)"));
    await waitFor(() => expect(getNotifications).toHaveBeenCalledTimes(1));
});
it("starts loading the list when the bell is hovered or focused", async () => { /* pointerEnter → getNotifications gọi 1 lần, popover chưa mở */ });
it("mark all read with the list never loaded brings the count to 0", async () => {
    getUnreadNotificationCount.mockResolvedValueOnce(2).mockResolvedValue(0);
    /* mở chuông khi getNotifications chưa resolve, bấm "Mark all read" → markNotificationsAction gọi với { all: true }, rồi findByLabelText("Notifications (0 unread)") */
});
```

- [ ] **Step 2: Chạy, xác nhận fail.** Run: `npx vitest run __tests__/notifications/notificationCenter.test.jsx`

- [ ] **Step 3: Sửa `NotificationCenter`.** `unreadCount` lấy từ `useQuery(userQueries.notificationCount(status))`. Danh sách: `useInfiniteQuery({ ...userQueries.notifications(status), enabled: status === 'authenticated' && open })`. Trigger thêm `onPointerEnter` và `onFocus` gọi `queryClient.prefetchInfiniteQuery(userQueries.notifications(status))`. Vùng `aria-live` so số đếm từ query đếm (thay cho `first`). Không đổi markup, class, hay văn bản.

- [ ] **Step 4: Sửa `NotificationsPage`.** `unreadCount` lấy từ query đếm; dòng `finding` hiện khi cả số đếm và `first` đã có, vẫn dùng `first.items?.length` để phân biệt "You're all caught up" và "No notifications yet". (Tab chưa đọc tải 2 list: để L4.)

- [ ] **Step 5: Chạy test chuông.** Expected: PASS.

- [ ] **Step 6: Sửa test service và route**: `list` không còn `unreadCount`, và `notificationDb.unreadCount` không được gọi khi `list` chạy. Chạy, xác nhận fail.

- [ ] **Step 7: Bỏ `unreadCount` khỏi `notificationService.list`** (bỏ `Promise.all`, chỉ còn `notificationDb.list`). Sửa comment ở `clients/user.client.js:24`, `queries/user.query.js:53`, và comment đầu `app/api/user/notifications/route.js`. Bỏ `refetchOnWindowFocus: true` khỏi `userQueries.notifications`.

- [ ] **Step 8: Kiểm không còn ai đọc field cũ.** Run: `grep -rn "unreadCount" --include=*.js --include=*.jsx app components queries mutations lib services clients` — Expected: chỉ còn biến cục bộ trong `notificationCenter.jsx` và `notificationsPage.jsx`, không còn `first?.unreadCount` hay `unreadCount:` trong service.

- [ ] **Step 9: Khoá round trip.** Thêm vào `__tests__/notifications/notificationDb.integration.test.js`:

```js
it("a list page is one round trip, the unread count is one", async () => {
    expect((await countCold(() => notificationService.list({ userId }))).db).toBe(1);
    expect((await countCold(() => notificationService.unreadCount({ userId }))).db).toBe(1);
});
```

- [ ] **Step 10: Chạy toàn bộ.** Run: `npm test` và `npm run lint` — Expected: PASS.

- [ ] **Step 11: Commit.** `git commit -m "perf(notifications): bell loads the count, list on open"`

---

### Task 5: `RankUpWatcher` không gọi `/ranking/me` khi mount

**Files:**
- Create: `lib/rankBaseline.js`
- Modify: `components/ui/level.jsx:215-243`
- Test: `__tests__/ranking/rankUpWatcher.test.jsx`

**Interfaces:**
- Consumes: `rankUps(before, after)` (`lib/ranking.js:52`), `userQueries.ranks(status)`, `useRewardsStore` (`rewardsSeq`, `bumpRewards`).
- Produces:
  - `readRankBaseline(userId: string): object | null` — đọc `localStorage["codedev_rank_baseline"]` dạng `{"userId": "...", "ranks": {"overall": {"tier": 2, "title": "..."}, "exp": {...}, "points": {...}}}`. Trả `null` khi thiếu, của user khác, không parse được, hoặc storage ném lỗi.
  - `writeRankBaseline(userId: string, ranks: object): void` — chỉ lưu `tier` và `title` của từng board; nuốt lỗi storage.

Hành vi mới của `RankUpWatcher`:
- Query ranks: `enabled: status === 'authenticated' && rewardsSeq > 0`. Observer tắt vẫn nhận dữ liệu khi component khác (`home/overview.js:49`, `rankSummary:60`) tải cùng key.
- Mỗi khi có `data`: mốc so sánh = `last.current` nếu cùng user, nếu không thì `readRankBaseline(userId)`; toast từng mục của `rankUps(mốc, data)` (giữ nguyên văn bản và `id` toast hiện tại); rồi cập nhật `last.current` và `writeRankBaseline(userId, data)`.
- Effect invalidate `userKeys.ranks()` khi `rewardsSeq > 0` giữ nguyên, nhưng bỏ qua khi cache chưa có dữ liệu ranks (lúc đó việc bật `enabled` đã tự tải; invalidate thêm sẽ huỷ rồi gọi lại, thành 2 request).
- **Khác biệt đã chấp nhận:** trình duyệt chưa có mốc lưu và chưa tải ranks trong phiên này thì phần thưởng đầu tiên không toast lên hạng (không có gì để so). Ghi trong code: `// shortcut: no baseline on a fresh browser means the first reward cannot toast a rank-up; fetch ranks on mount again if that matters`.

- [ ] **Step 1: Viết test** `__tests__/ranking/rankUpWatcher.test.jsx` (`// @vitest-environment jsdom`; mock `next-auth/react`, `@/clients/user.client` (`getMyRanks`), `@/components/ui/alert` (`notify`); reset store bằng `useRewardsStore.setState(useRewardsStore.getInitialState())`; `ranks(t)` = `{ overall: { tier: t, title: "T" + t }, exp: { tier: 1, title: "E1" }, points: { tier: 1, title: "P1" } }`):

```js
it("does not fetch ranks on mount", async () => {
    render(<Wrapper><RankUpWatcher /></Wrapper>);
    await new Promise((r) => setTimeout(r, 20));
    expect(getMyRanks).not.toHaveBeenCalled();
});
it("after a reward, toasts a tier that rose above the stored baseline", async () => {
    writeRankBaseline("u1", ranks(1));
    getMyRanks.mockResolvedValue(ranks(2));
    render(<Wrapper><RankUpWatcher /></Wrapper>);
    act(() => useRewardsStore.getState().bumpRewards());
    await waitFor(() => expect(notify).toHaveBeenCalledWith(200, "New rank: T2 on the Overall board", { id: "rank-up-overall-T2" }));
    expect(readRankBaseline("u1").overall.tier).toBe(2);
});
it("ignores a baseline stored for another account and replaces it", async () => {
    writeRankBaseline("someone-else", ranks(1));
    /* bump, getMyRanks → ranks(2): notify không được gọi; readRankBaseline("u1").overall.tier === 2 */
});
it("survives a throwing localStorage", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("denied"); });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("denied"); });
    /* bump, getMyRanks → ranks(2): không throw, notify không được gọi */
});
it("ranks loaded by another component set the baseline without a request", async () => {
    /* queryClient.setQueryData(userKeys.ranks(), ranks(1)) sau khi mount → readRankBaseline("u1").overall.tier === 1, getMyRanks không gọi */
});
```

Nhãn board lấy từ `BOARD_LABELS` trong `lib/ranking.js`; sửa chuỗi mong đợi cho khớp giá trị thật.

- [ ] **Step 2: Chạy, xác nhận fail.** Run: `npx vitest run __tests__/ranking/rankUpWatcher.test.jsx`

- [ ] **Step 3: Viết `lib/rankBaseline.js` và sửa `RankUpWatcher`** theo Interfaces.

- [ ] **Step 4: Chạy lại.** Expected: PASS.

- [ ] **Step 5: Chạy toàn bộ.** Run: `npm test` và `npm run lint` — Expected: PASS.

- [ ] **Step 6: Commit.** `git commit -m "perf(ranking): rank-up watcher fetches after a reward, not on every page"`

---

### Task 6: Poll session 5 phút, đọc session một lần mỗi render

**Files:**
- Modify: `contexts/providers.jsx:31`, `lib/session.js:24-40,81-88`
- Test: `__tests__/auth/sessionCache.test.js`

**Interfaces:**
- Produces: `readAuthToken` (vẫn export, cùng chữ ký) và lượt gọi `authService.getSessionStatus(sessionId)` được bọc bằng React `cache()` theo mẫu `lib/adminActor.js:8,14`. Tham số của hàm được cache phải là giá trị nguyên thuỷ (`sessionId`), không phải object options.

- [ ] **Step 1: Viết test** `__tests__/auth/sessionCache.test.js`. `cache()` của React chỉ ghi nhớ trong lúc render server, nên test thay nó bằng một bộ ghi nhớ để chứng minh đường gọi đi qua hàm đã bọc:

```js
vi.mock("react", async (orig) => ({
    ...(await orig()),
    cache: (fn) => { const seen = new Map(); return (...a) => { const k = JSON.stringify(a); if (!seen.has(k)) seen.set(k, fn(...a)); return seen.get(k); }; },
}));
/* mock next/headers, next/server (connection), next-auth/jwt (getToken → token hợp lệ có id, sid, accessExpiresAt tương lai), @/services/auth.service */
it("two reads in one render check the session once", async () => {
    await getAuthSession(); await getAuthSession({ soft: true });
    expect(getToken).toHaveBeenCalledTimes(1);
    expect(authService.getSessionStatus).toHaveBeenCalledTimes(1);
});
```

- [ ] **Step 2: Chạy, xác nhận fail** (mỗi hàm bị gọi 2 lần).

- [ ] **Step 3: Bọc `cache()`** trong `lib/session.js`. Giữ nguyên mọi nhánh của `getAuthSession` (`validate`, `allowExpiredAccess`, `soft`, `allowLocked`) và thứ tự kiểm tra.

- [ ] **Step 4: Chạy lại và chạy mọi test auth.** Run: `npx vitest run __tests__/auth __tests__/lists/apiRoute.test.js __tests__/lists/serverAction.test.js` — Expected: PASS.

- [ ] **Step 5: Đổi chu kỳ poll.** `contexts/providers.jsx`: `refetchInterval={300}`, giữ `refetchOnWindowFocus={true}`. Thêm một dòng comment: poll chỉ là đường dự phòng cho sự kiện Pusher `session-revoked`; refresh token chạy theo hẹn giờ riêng.

- [ ] **Step 6: Chạy toàn bộ.** Run: `npm test` và `npm run lint` — Expected: PASS.

- [ ] **Step 7: Commit.** `git commit -m "perf(auth): session poll every 5 minutes, one session read per render"`

---

### Task 7: Đo lại, kết luận L0 trong bảng rà soát

**Files:**
- Modify: `docs/query-audit.md`, `loadtest/k6/journeys/learner.js:56` (chỉ khi cần)

- [ ] **Step 1: Đo lại** đúng các trang và cách đo của Task 2 Step 3–4; điền cột "Sau" của `## 4` và `## 5`.

Expected: mỗi trang shell đã đăng nhập còn đúng 4 request khung chung: `/api/auth/session`, `/api/pusher/auth`, `/api/user/me`, `/api/user/badges?include=chat,notifications`. Tab để yên 10 phút: `/api/auth/session` ≤ 2 lượt (trước: ~10). Nếu `/api/user/badges` xuất hiện 2 lần khi tải trang (hai effect rơi vào hai macrotask): ghi lại và sửa cách gom lô trước khi sang bước sau.

- [ ] **Step 2: Điền kết luận cho mọi dòng thuộc L0** trong ba bảng. Các kết luận đã biết:
  - `usePusherChannel` `onReconnect` (`components/realtime/userRealtimeBridge.jsx:48-53`): **ổn**. Chỉ chạy sau khi socket rớt rồi nối lại (`hooks/usePusherChannel.js:45-54`), `invalidateQueries` chỉ tải lại query đang active, và cả 4 prefix đều có sự kiện realtime có thể đã bị lỡ.
  - `lib/authz.js` `loadActor`: **ổn** theo spec §3 (lựa chọn bảo mật).
  - `/api/pusher/auth`, `/api/auth/session`: **ổn**, không bỏ được.

- [ ] **Step 3: k6.** `loadtest/k6/journeys/learner.js:56` gọi `/api/ranking/me` sau khi mở `/ranking`. Xem số đo Step 1 của trang `/ranking`: trang còn gọi `/api/ranking/me` thì giữ nguyên; không còn thì xoá dòng 56. Run: `grep -rn "chat/unread\|user/notifications" loadtest/k6` — Expected: không có kết quả.

- [ ] **Step 4: Chạy toàn bộ.** Run: `npm test` và `npm run lint` — Expected: PASS.

- [ ] **Step 5: Commit.** `git commit -m "docs: query audit, L0 results"`
