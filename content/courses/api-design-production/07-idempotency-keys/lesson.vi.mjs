// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Idempotency key: retry POST an toàn",
    description:
        "Một người học bị tính tiền hai lần cho một khóa học vì ứng dụng mobile thử lại POST /payments sau một timeout, với header Idempotency-Key mà API chưa bao giờ đọc. Bạn sẽ học một idempotency key hứa hẹn điều gì và khi nào bạn không cần đến nó, cách lưu key trong PostgreSQL với một unique key quyết định ai được chạy, vì sao cùng key với body khác là 422 còn một lần lặp đồng thời là 409, vì sao kết quả 5xx không được lưu, và cách xây nó thành một interceptor NestJS mà bạn kiểm thử được bằng đồng hồ giả.",

    scenario: {
        role: "Lập trình viên backend, CodeDev payments API",
        problem:
            "Ticket hỗ trợ #4471: một người học mua API Design for Production một lần và bị tính 149.000 VND hai lần. Dashboard của nhà cung cấp thanh toán cho thấy hai lần thu tiền thành công cách nhau 10 giây; API đã tạo hai đơn hàng. Ứng dụng mobile bỏ một request sau 10 giây và thử lại POST /payments một lần, dùng lại cùng header Idempotency-Key, đúng như team client được dặn. Request đầu tiên chỉ chậm, không bị mất: nhà cung cấp mất 12,4 giây để trả lời, nên API hoàn tất lần thu tiền đầu trong khi lần thử lại đã đang thu tiền lần nữa. Không chỗ nào trong API đọc header Idempotency-Key.",
    },

    content: [
        h2("1. Sự cố: một lần mua, hai lần thu tiền"),
        p("Ticket kèm theo ảnh chụp màn hình ứng dụng ngân hàng của người học: hai lần trừ 149.000 VND từ CodeDev, cách nhau mười giây. Access log của API cho người học đó kể phần còn lại:"),
        code("text", `
14:02:07.112  POST /payments  user=u_17  idempotency-key=pay-7f3a  -> 201  12412 ms  order=ord_5521
14:02:17.130  POST /payments  user=u_17  idempotency-key=pay-7f3a  -> 201   1904 ms  order=ord_5522`, "api access log"),
        p("Hãy đọc dòng thời gian. Lúc 14:02:07 ứng dụng gửi lệnh mua. Handler thanh toán gọi nhà cung cấp, hôm nay đang chậm. Lúc 14:02:17 timeout 10 giây của ứng dụng kích hoạt; ứng dụng không thể biết lần thu tiền đã xảy ra hay chưa, nên nó thử lại với **cùng key**. API không nhìn vào key, coi lần thử lại là một lần mua mới và thu tiền lần nữa. Hai giây sau, cả hai request đều trả `201 Created`. Ứng dụng hiện một lần thành công; người học trả tiền hai lần."),
        p("Client đã làm phần việc của mình. Timeout nghĩa là \"tôi không biết chuyện gì đã xảy ra\", và một client thử lại `POST` phải gửi kèm thứ gì đó giúp server nhận ra lần lặp. Bug nằm ở server: nó nhận header rồi phớt lờ. Bài học này làm cho header đó có ý nghĩa."),

        h2("2. Tái hiện và đọc bằng chứng"),
        p("Trên API local với nhà cung cấp thanh toán giả được đặt trả lời sau 12 giây, gửi cùng lệnh mua hai lần với cùng key, lần thứ hai khi lần đầu vẫn đang chạy:"),
        code("bash", `
KEY=pay-$(uuidgen)
BODY='{"courseId":"api-design-production","amount":149000,"currency":"VND","method":"card"}'
for i in 1 2; do
  curl -s -o /dev/null -w "%{http_code} %{time_total}s\\n" -X POST https://api.codedev.test/payments \\
    -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \\
    -H "Idempotency-Key: $KEY" -d "$BODY" &
  sleep 10
done; wait

201 12.43s
201 2.41s`, "terminal"),
        p("Hai câu trả lời `201` cho một key. Database xác nhận điều đó; truy vấn này là phép kiểm tra bạn sẽ chạy lại sau khi sửa:"),
        code("sql", `
SELECT user_id, course_id, count(*) AS charges, min(created_at), max(created_at)
FROM payments
WHERE status = 'succeeded'
GROUP BY user_id, course_id
HAVING count(*) > 1;

 user_id | course_id             | charges | min                 | max
---------+-----------------------+---------+---------------------+---------------------
 u_17    | api-design-production |       2 | 2026-10-21 14:02:19 | 2026-10-21 14:02:19`),

        h2("3. Một idempotency key hứa hẹn gì, và khi nào bạn không cần nó"),
        p("RFC 9110 gọi một method là idempotent khi gửi cùng một request nhiều lần có cùng hiệu ứng dự định như gửi nó một lần. `PUT` và `DELETE` idempotent theo định nghĩa; `POST` thì không. Một **idempotency key** làm cho một `POST` cụ thể trở nên idempotent: client sinh một giá trị duy nhất một lần cho mỗi hành động của người dùng (một UUID), gửi nó trong header `Idempotency-Key` ở mọi lần thử của hành động đó, và server hứa:"),
        bullets([
            "**Cùng key, cùng request: cùng response.** Request đầu tiên chạy handler và server lưu response của nó. Mọi lần lặp nhận response đã lưu, và handler không chạy lại.",
            "**Cùng key, request khác: một lỗi.** Một key định danh một request. Nếu body khác, client có bug (nó dùng lại một key cho một lần mua khác), và phát lại một response cũ sẽ che giấu bug đó. Trả `422`.",
            "**Cùng key khi request đầu tiên vẫn đang chạy: tạm thời là một lỗi.** Response chưa tồn tại. Trả `409 Conflict` và để client thử lại sau một chút, khi đó nó sẽ nhận response đã lưu.",
            "**Key thuộc về một người dùng và có thời hạn.** Giới hạn phạm vi key theo từng người dùng đã xác thực, để key của người học này không bao giờ trả về khoản thanh toán của người học khác, và xóa chúng sau một khoảng thời gian (24 giờ là phổ biến) dài hơn bất kỳ khoảng thời gian nào client còn tiếp tục thử lại.",
        ]),
        callout("info", "Header này là một bản nháp, hãy kiểm tra trạng thái của nó",
            "Header Idempotency-Key được mô tả trong một bản nháp của nhóm làm việc IETF HTTPAPI (draft-ietf-httpapi-idempotency-key-header), không phải trong một RFC đã công bố tại thời điểm viết bài; hãy kiểm tra trạng thái hiện tại của nó trên datatracker.ietf.org trước khi trích dẫn. Các đề xuất của bản nháp là những gì được dùng ở đây: 400 khi thiếu key bắt buộc, 422 khi một key được dùng lại với payload khác, 409 khi request đầu tiên vẫn đang được xử lý. Nhiều API thanh toán dùng cùng header với cùng hành vi, và một server không cài đặt nó thì đơn giản là bỏ qua nó - chính xác là điều đã xảy ra trong sự cố này."),
        h3("Khi nào không nên dùng"),
        bullets([
            "**Method vốn đã idempotent.** `PUT /courses/42/lessons/7` với toàn bộ bài học và `DELETE /enrollments/9` cho cùng kết quả khi lặp lại. Một key chỉ thêm chỗ lưu trữ và không gì khác.",
            "**Dữ liệu có natural key.** Một người học chỉ đăng ký học một khóa học được một lần. Một unique constraint trên `enrollments (user_id, course_id)` cộng với `INSERT ... ON CONFLICT DO NOTHING` làm cho `POST /enrollments` an toàn khi thử lại mà không cần thêm bảng nào. Hãy ưu tiên cách đó bất cứ khi nào quy tắc nghiệp vụ đã nói \"chỉ một\".",
            "**Việc lặp lại là hợp lệ.** Nạp 100.000 VND điểm hai lần trong một phút có thể là chủ ý, và tặng cùng một khóa học cho hai người bạn là hai lần mua. Không có natural key nào phân biệt một lần thử lại với một lần mua thứ hai - đó là trường hợp dành cho idempotency key, và là lý do `POST /payments` cần một key.",
        ]),
        h3("Vì sao kết quả 5xx không được lưu"),
        p("Một response đã lưu là kết quả cuối cùng: mọi lần thử lại đều nhận nó trong 24 giờ tiếp theo. Điều đó đúng với `201` và với một `402 card_declined` (cùng thẻ đó sẽ lại bị từ chối, và người học nên thấy cùng câu trả lời). Nó sai với `500` hoặc `503`: lỗi có thể chỉ là tạm thời, và lưu nó sẽ biến một giây tồi tệ thành một ngày lỗi cho lần mua đó. Vì vậy quy tắc là: khi gặp 5xx, xóa bản ghi và để lần thử lại chạy handler một lần nữa."),
        p("Quy tắc đó chỉ an toàn khi công việc bên trong handler cũng an toàn để lặp lại. Nếu handler đã thu tiền thẻ rồi crash trước khi lưu đơn hàng, lần thử lại sẽ thu tiền lần nữa. Hai cách phòng thủ: truyền một key suy ra từ key của bạn cho nhà cung cấp thanh toán (hầu hết nhà cung cấp thanh toán nhận idempotency key của riêng họ; hãy kiểm tra tài liệu của nhà cung cấp của bạn), và ghi đơn hàng cùng response đã lưu trong một transaction database để chúng không thể mâu thuẫn nhau."),

        h2("4. Lưu key trong PostgreSQL: unique key quyết định ai được chạy"),
        p("Mỗi key một hàng, theo từng người dùng. Primary key trên `(user_id, idempotency_key)` là toàn bộ câu chuyện về xử lý đồng thời: hai request có thể cùng cố chèn cùng một hàng, và PostgreSQL chỉ cho đúng một trong số chúng thành công."),
        code("sql", `
CREATE TABLE idempotency_keys (
    user_id          uuid        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    idempotency_key  text        NOT NULL CHECK (length(idempotency_key) BETWEEN 1 AND 255),
    request_hash     text        NOT NULL,      -- sha256 of the canonical request body
    state            text        NOT NULL CHECK (state IN ('in_progress', 'completed')),
    response_status  smallint,
    response_body    jsonb,
    created_at       timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, idempotency_key)
);
CREATE INDEX idempotency_keys_created_at_idx ON idempotency_keys (created_at);`, "migration.sql"),
        p("**Chiếm** key trước khi làm bất kỳ việc gì. Lệnh insert thành công với một key mới, và cũng tiếp quản một key đã hoàn tất nhưng đã hết hạn; với mọi hàng đã tồn tại khác, nó không làm gì và không trả về hàng nào:"),
        code("sql", `
-- $1 user_id, $2 idempotency_key, $3 request_hash. Run it in its own short transaction.
INSERT INTO idempotency_keys AS k (user_id, idempotency_key, request_hash, state)
VALUES ($1, $2, $3, 'in_progress')
ON CONFLICT (user_id, idempotency_key) DO UPDATE
    SET request_hash = EXCLUDED.request_hash, state = 'in_progress',
        response_status = NULL, response_body = NULL, created_at = now()
    WHERE k.state = 'completed' AND k.created_at <= now() - interval '24 hours'
RETURNING true AS claimed;

-- no row returned: someone else holds the key; read it and decide
SELECT request_hash, state, response_status, response_body
FROM idempotency_keys
WHERE user_id = $1 AND idempotency_key = $2;`, "claim.sql"),
        p("Sau đó quyết định dựa trên hàng bạn đọc được: `request_hash` khác là `422`, `in_progress` là `409`, `completed` là một lần phát lại. Nếu `SELECT` không tìm thấy gì, chủ sở hữu vừa nhả key sau một 5xx: chạy lại lệnh chiếm. Sau handler, **hoàn tất** hoặc **nhả** hàng đó:"),
        code("sql", `
-- handler returned 2xx or 4xx
UPDATE idempotency_keys
SET state = 'completed', response_status = $3, response_body = $4
WHERE user_id = $1 AND idempotency_key = $2 AND state = 'in_progress';

-- handler failed with 5xx: forget the attempt so a retry can run
DELETE FROM idempotency_keys
WHERE user_id = $1 AND idempotency_key = $2 AND state = 'in_progress';

-- nightly job: expired keys
DELETE FROM idempotency_keys
WHERE state = 'completed' AND created_at < now() - interval '24 hours';`, "complete.sql"),
        callout("warning", "Giữ lệnh chiếm key bên ngoài transaction dài",
            "Commit lệnh chiếm trước khi handler bắt đầu. Nếu INSERT nằm trong một transaction cũng chờ 12 giây cho nhà cung cấp, request thứ hai sẽ không nhận 409: INSERT của nó bị chặn trên unique index cho tới khi transaction đầu tiên commit, và API của bạn giữ một connection và một lock trong suốt lần thu tiền."),

        challenge("chal_quiz_adp_311"),

        h2("5. Ví dụ minh họa: một interceptor NestJS"),
        p("Một interceptor chạy sau auth guard (nên đã biết `req.user`) và bao quanh handler (nên nó có thể bỏ qua handler hoặc lưu kết quả của nó). Dấu vân tay là hash của một dạng **chuẩn hóa** của body: ứng dụng mobile và web app có thể serialize cùng một object với các key theo thứ tự khác nhau, và điều đó không được trông như một request khác."),
        code("typescript", `
// payments/canonical-json.ts
export function canonicalJson(value: unknown): string {
    if (Array.isArray(value)) return \`[\${value.map(canonicalJson).join(",")}]\`;
    if (value !== null && typeof value === "object") {
        const record = value as Record<string, unknown>;
        const fields = Object.keys(record).sort()
            .map((key) => \`\${JSON.stringify(key)}:\${canonicalJson(record[key])}\`);
        return \`{\${fields.join(",")}}\`;
    }
    return JSON.stringify(value) ?? "null";
}`, "canonical-json.ts"),
        code("typescript", `
// payments/idempotency.interceptor.ts
import {
    BadRequestException, CallHandler, ConflictException, ExecutionContext, HttpException,
    Injectable, NestInterceptor, UnprocessableEntityException,
} from "@nestjs/common";
import { createHash } from "node:crypto";
import type { Request, Response } from "express";
import { Observable, catchError, mergeMap, of } from "rxjs";
import { canonicalJson } from "./canonical-json";
import { IdempotencyStore } from "./idempotency.store";   // the SQL from section 4

@Injectable()
export class IdempotencyInterceptor implements NestInterceptor {
    constructor(private readonly store: IdempotencyStore) {}

    async intercept(context: ExecutionContext, next: CallHandler): Promise<Observable<unknown>> {
        const req = context.switchToHttp().getRequest<Request & { user: { id: string } }>();
        const res = context.switchToHttp().getResponse<Response>();
        const key = req.header("Idempotency-Key");
        if (!key || key.length > 255) {
            throw new BadRequestException({ code: "idempotency_key_missing", message: "Send an Idempotency-Key header of 1-255 characters." });
        }
        const userId = req.user.id;
        const hash = createHash("sha256").update(canonicalJson(req.body)).digest("hex");
        const claim = await this.store.claim(userId, key, hash);

        if (claim.kind === "mismatch") {
            throw new UnprocessableEntityException({ code: "idempotency_key_reused", message: "This key was used with a different request body." });
        }
        if (claim.kind === "in_progress") {
            throw new ConflictException({ code: "idempotency_key_in_progress", message: "A request with this key is still being processed. Retry later." });
        }
        if (claim.kind === "replay") {
            res.status(claim.status).setHeader("Idempotent-Replayed", "true");
            return of(claim.body);
        }
        // claim.kind === "claimed": this request owns the key and runs the handler
        return next.handle().pipe(
            mergeMap(async (body) => {
                await this.store.complete(userId, key, res.statusCode, body);
                return body;
            }),
            catchError(async (error: unknown) => {
                if (error instanceof HttpException && error.getStatus() < 500) {
                    await this.store.complete(userId, key, error.getStatus(), error.getResponse());
                } else {
                    await this.store.release(userId, key);
                }
                throw error;
            }),
        );
    }
}`, "idempotency.interceptor.ts"),
        code("typescript", `
// payments/payments.controller.ts
@Post()
@UseInterceptors(IdempotencyInterceptor)
create(
    @CurrentUser() user: User,
    @Headers("idempotency-key") key: string,
    @Body() dto: CreatePaymentDto,
) {
    // the provider gets a key of its own, so a retry after a crash cannot charge twice either
    return this.payments.create(user.id, dto, { providerKey: \`\${user.id}:\${key}\` });
}`, "payments.controller.ts"),
        p("Ba chi tiết là có chủ ý. Hash bao phủ `req.body` như khi nhận được, trước khi validation pipe biến đổi nó, vì các byte của client mới là thứ một lần thử lại lặp lại. `Idempotent-Replayed: true` không thuộc bản nháp; nó là header của riêng chúng ta giúp các lần phát lại hiện rõ trong log và trong network inspector của ứng dụng. Và các lỗi dùng error contract của khóa học từ bài 3, nên ứng dụng đọc `code` giống như với mọi lỗi khác."),

        h2("6. Cách kiểm chứng"),
        bullets([
            "**Một bài kiểm thử end-to-end với nhà cung cấp giả chậm.** Bắt đầu hai `POST /payments` với cùng key cùng lúc, với nhà cung cấp giả bị trễ 500 ms. Kỳ vọng một `201` và một `409`, rồi một request thứ ba sau khi cả hai xong nhận `201` với `Idempotent-Replayed: true` - và assert rằng nhà cung cấp giả được gọi đúng một lần.",
            "**Truy vấn tìm bản trùng ở mục 2.** Chạy nó trên staging sau khi release và giữ nó làm cảnh báo hằng ngày: bất kỳ hàng nào cũng là một lần thu tiền thứ hai.",
            "**Bài kiểm thử unit với đồng hồ giả.** Thời hạn, nhả key khi 5xx và phạm vi theo từng người dùng là các quy tắc về thời gian và danh tính; một đồng hồ giả kiểm thử chúng trong vài mili giây, như trong bài tập bên dưới.",
            "**Ghi log quyết định.** Mỗi request một field log (`idempotency=claimed|replayed|in_progress|mismatch`) cho thấy trên dashboard client thử lại thường xuyên đến mức nào và có client nào dùng lại key sai cách không.",
        ]),

        h2("7. Xây chốt chặn"),
        p("Bài tập lược interceptor xuống chỉ còn các quyết định của nó, với một map trong bộ nhớ thay cho bảng và một đồng hồ giả thay cho `now()`. `begin` là lệnh chiếm: nó trả lời chạy, phát lại hay từ chối khi một request đến. `finish` là hoàn tất hoặc nhả. Test runner phát lại các dòng thời gian giống sự cố - một handler chậm, một lần thử lại trong lúc đó, một lần thử lại sau đó - và đếm số lần handler chạy, trong production đó sẽ là số lần thu tiền."),
        challenge("chal_coding_adp_312"),

        h2("8. Lỗi thường gặp"),
        bullets([
            "**Tra cứu, rồi thu tiền, rồi insert.** Một `SELECT` trước khi làm việc không phải là lock: hai request cách nhau 40 ms đều không tìm thấy gì. Cách nhận ra: lệnh insert vào bảng key xảy ra sau tác dụng phụ. Hãy chiếm trước, với một unique key.",
            "**Key không giới hạn theo từng người dùng.** Một bảng chỉ dùng `idempotency_key` làm key cho phép hai client tình cờ gửi cùng giá trị thấy response của nhau - một lỗ rò dữ liệu, không chỉ là một bug. Cách nhận ra: primary key hoặc key của map không chứa user id.",
            "**So sánh chuỗi JSON thô.** `JSON.stringify(body)` phụ thuộc thứ tự key, nên cùng một lần mua từ hai phiên bản ứng dụng nhận `422`. Cách nhận ra: một bài kiểm thử gửi cùng payload với các key bị đổi thứ tự thì thất bại. Hãy hash một dạng chuẩn hóa thay vào đó.",
            "**Lưu response 5xx.** Một sự cố ngừng dịch vụ một giây của nhà cung cấp trở thành một `503` đã lưu mà mọi lần thử lại nhận trong cả ngày. Cách nhận ra: sau một 5xx, một lần thử lại với cùng key không bao giờ tới được handler.",
            "**Một key kẹt ở trạng thái đang xử lý mãi mãi.** Nếu tiến trình chết giữa lúc chiếm và lúc hoàn tất, hàng đó ở mãi `in_progress` và mọi lần thử lại nhận `409`. Cách nhận ra: các hàng `in_progress` cũ hơn request dài nhất của bạn. Hãy thêm một lease (một cột `locked_until` mà lệnh chiếm sau có thể tiếp quản) khi bạn thấy điều này trong production.",
        ]),

        h2("9. Tóm tắt"),
        bullets([
            "Một idempotency key biến một `POST` thành một request an toàn khi thử lại: cùng key và cùng body phát lại response đã lưu, body khác là `422`, một lần lặp khi lần đầu vẫn đang chạy là `409`. Hãy dùng một unique natural key thay thế khi quy tắc nghiệp vụ đã chỉ cho phép một.",
            "Chiếm key bằng một hàng `(user_id, idempotency_key)` duy nhất trước khi làm việc, trong một transaction ngắn riêng; so sánh hash của body đã chuẩn hóa; cho key hết hạn sau một khoảng thời gian cố định.",
            "Lưu kết quả 2xx và 4xx, không bao giờ lưu 5xx, và làm cho công việc bên trong handler cũng an toàn để lặp lại: truyền một key cho nhà cung cấp thanh toán và kiểm chứng bằng một bài kiểm thử đếm số lần gọi nhà cung cấp.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "RFC 9110, HTTP Semantics: mục 9.2.2 (Idempotent Methods), 15.5.10 (409 Conflict), 15.5.21 (422 Unprocessable Content) - rfc-editor.org/rfc/rfc9110",
            "Nhóm làm việc IETF HTTPAPI: The Idempotency-Key HTTP Header Field (draft-ietf-httpapi-idempotency-key-header) - kiểm tra phiên bản và trạng thái hiện tại trên datatracker.ietf.org",
            "Tài liệu PostgreSQL: INSERT, mục ON CONFLICT Clause",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Thêm một lease vào lệnh chiếm: một cột locked_until đặt bằng now() + 30 giây, và một điều kiện ON CONFLICT cho phép một lệnh chiếm mới tiếp quản một hàng in_progress mà lease đã hết. Sau đó viết bài kiểm thử end-to-end ở mục 6 cho app NestJS của bạn với một nhà cung cấp giả và kiểm tra rằng nhà cung cấp được gọi một lần."),
    ],
});
