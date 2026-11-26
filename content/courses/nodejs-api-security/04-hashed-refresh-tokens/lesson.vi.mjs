// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Cách lưu refresh token dưới dạng hash",
    description:
        "Một bản backup database hằng đêm của auth service của CodeDev bị rò rỉ từ một bucket cấu hình sai, và các refresh token trong đó vẫn còn dùng được. Bạn sẽ học vì sao một bảng refresh token chỉ nên giữ một giá trị xác minh (SHA-256 của một token ngẫu nhiên 256 bit), vì sao SHA-256 là đủ ở đây trong khi mật khẩu cần bcrypt hoặc Argon2, vì sao mã hóa không phải là cùng một thứ, cách tra cứu một token bằng hash của nó và so sánh trong thời gian hằng định, và cách chứng minh bằng kiểm thử và SQL rằng không token dạng plain text nào từng được lưu hay ghi log.",

    scenario: {
        role: "Lập trình viên backend trong team auth của CodeDev",
        problem:
            "Ticket bảo mật SEC-214, thứ Hai 09:20: một storage bucket chứa các file pg_dump hằng đêm của database auth đã đọc được mà không cần thông tin xác thực trong mười một ngày. Không có gì cho thấy các bản dump đã bị tải về, nhưng không ai chứng minh được là chúng chưa bị tải. Tệ hơn, kỹ sư trực đã khôi phục một bản dump vào một database tạm, sao chép một giá trị từ auth.refresh_tokens.token và gửi nó tới POST https://api.codedev.test/auth/refresh: API trả lời 200 kèm một access token mới cho một người học thật. Mọi refresh token còn hiệu lực vào đêm tạo bản dump đều có thể bị bất kỳ ai giữ file đó sử dụng.",
    },

    content: [
        h2("1. Sự cố: một bản backup đăng nhập được thay người dùng"),
        p("Chương trước đã làm cho access token có thời hạn ngắn và được xác minh. Refresh token là nửa còn lại của luồng: thời hạn dài (30 ngày trên CodeDev), được lưu phía server để có thể thu hồi, và được đổi tại `POST /auth/refresh` lấy một access token mới. Đây là bảng mà auth service đã dùng từ lúc ra mắt:"),
        code("sql", `
CREATE TABLE auth.refresh_tokens (
    id          text        PRIMARY KEY,
    family_id   text        NOT NULL,
    user_id     text        NOT NULL REFERENCES identity.users (id),
    device_id   text        NOT NULL,
    token       text        NOT NULL UNIQUE,      -- the refresh token itself
    created_at  timestamptz NOT NULL DEFAULT now(),
    expires_at  timestamptz NOT NULL,
    used_at     timestamptz,
    revoked_at  timestamptz,
    replaced_by text
);`, "migrations/2025_03_auth_refresh_tokens.sql"),
        p("Cột `token` chứa đúng chuỗi mà trình duyệt gửi. Bất kỳ ai đọc được bảng - một bản backup, một read replica, một công cụ hỗ trợ có quyền `SELECT`, một lỗ hổng SQL injection ở bất kỳ đâu trong cùng database - đều đọc được những thông tin xác thực còn dùng được. Bucket là thứ châm ngòi; thiết kế mới là bug."),

        h2("2. Tái hiện và đọc bằng chứng"),
        p("Hãy tái hiện điều được báo cáo trước khi sửa bất cứ thứ gì, trong một database tạm không truy cập được từ internet. Khôi phục bản dump và đếm xem bao nhiêu token trong đó hôm nay vẫn được chấp nhận:"),
        code("bash", `
$ createdb leak_check && pg_restore --no-owner -d leak_check auth-2026-10-15.dump
$ psql leak_check -c "SELECT count(*) AS live
    FROM auth.refresh_tokens
    WHERE revoked_at IS NULL AND used_at IS NULL AND expires_at > now();"
 live
------
 18342`, "terminal"),
        p("Sau đó chọn một hàng và replay nó trên staging với một bản sao của cùng dữ liệu, không bao giờ trên tài khoản của một người học thật ở production:"),
        code("bash", `
$ curl -s -X POST https://api.codedev.test/auth/refresh \\
    -H 'Content-Type: application/json' \\
    -d '{"refreshToken":"Qm9vdHN0cmFwLXRva2VuLWZyb20tdGhlLWR1bXA..."}'
{"accessToken":"eyJhbGciOiJFUzI1NiIs...","expiresIn":900}`, "terminal"),
        p("Có hai sự thật rút ra từ đây. Bản dump là một danh sách 18.342 thông tin xác thực còn dùng được. Và bản sửa có hai phần không được nhầm lẫn: **ngừng lưu secret** để bản backup tiếp theo vô hại, và **thu hồi những gì đã rò rỉ**, vì hash các hàng hôm nay không thay đổi các bản sao trong bản dump. Bài này nói về phần thứ nhất; bài 2.2 đi qua migration và việc dọn dẹp bảng đang chạy."),

        h2("3. Ý tưởng cốt lõi: lưu một giá trị xác minh, không lưu secret"),
        p("Server không bao giờ cần biết một refresh token sau khi đã trao nó đi. Nó chỉ cần **nhận ra** token khi token quay lại. Vì vậy hãy lưu một hàm một chiều của token, và khi một token tới, tính cùng hàm đó rồi tìm giá trị khớp. Lưu mật khẩu cũng hoạt động như vậy - với một khác biệt quan trọng ở việc bạn chọn hàm nào."),
        h3("Vì sao SHA-256 là đủ ở đây và không cần bcrypt"),
        p("Mật khẩu cần một hash chậm, có salt (bcrypt, scrypt, Argon2id) vì con người chọn nó: chỉ có chừng đó mật khẩu dễ gặp, nên một kẻ tấn công có các hash sẽ thử hết. Refresh token không do ai chọn. Nó là 32 byte từ một bộ sinh ngẫu nhiên an toàn về mặt mật mã:"),
        code("typescript", `
import { randomBytes, createHash } from "node:crypto";

const token = randomBytes(32).toString("base64url");               // 43 characters, 256 bits of entropy
const tokenHash = createHash("sha256").update(token).digest("hex"); // 64 hex characters, stored`),
        bullets([
            "**Không có từ điển nào để thử.** Đoán một trong 2^256 giá trị là ngoài tầm với ở bất kỳ tốc độ hash nào, nên một hash nhanh không mất gì. Một hash chậm chỉ làm mọi lần refresh chậm hơn với người dùng thật.",
            "**Lookup vẫn là một lần tra index.** SHA-256 là tất định, nên server tính hash của thứ nó nhận được và chạy `WHERE token_hash = $1` trên một unique index. bcrypt thêm một salt ngẫu nhiên cho mỗi hàng: cùng một token mỗi lần hash ra một giá trị khác, và server sẽ phải so sánh bcrypt với từng hàng.",
            "**Quy tắc này chỉ đúng với secret có entropy cao.** Một mã email 6 chữ số hay một mã PIN do người dùng chọn có không gian key rất nhỏ. Với những thứ đó, hash hầu như không giúp được gì: hãy giới hạn số lần thử và cho chúng hết hạn nhanh.",
        ]),
        h3("Vì sao không mã hóa cột đó thay vào?"),
        p("Mã hóa được thiết kế để đảo ngược được: ai có key thì lấy lại được mọi token. Key phải nằm ở nơi API dùng được nó, thường là gần thông tin xác thực của database, cùng các script backup và cùng những con người đó. Một hash không có key nào để đánh cắp. Nếu bạn muốn một lớp thứ hai, hãy dùng **HMAC-SHA-256 với một secret phía server** (một pepper giữ trong một secret manager, không phải trong database): khi đó một bảng bị đánh cắp vô dụng ngay cả cho việc kiểm tra các phỏng đoán offline. Nó là tùy chọn với token ngẫu nhiên, và nó thêm một key phải rotate."),
        h3("So sánh trong thời gian hằng định: nó làm gì và không làm gì"),
        p("So sánh hai chuỗi bằng `===` dừng ở byte khác nhau đầu tiên, nên thời gian nó chạy có thể làm lộ một phỏng đoán đã đúng tới đâu. `crypto.timingSafeEqual(a, b)` so sánh hai buffer **cùng độ dài** trong một khoảng thời gian không phụ thuộc vào nội dung của chúng (nó throw nếu độ dài khác nhau, nên hãy so sánh các giá trị có kích thước cố định như hai digest 32 byte)."),
        p("Hãy chính xác về mối đe dọa. Khi lookup là `WHERE token_hash = $1`, mọi chênh lệch thời gian từ index của database phụ thuộc vào **hash** của một phỏng đoán, và biết được vài bit của một hash không giúp kẻ tấn công dựng ra một token sinh ra hash đó. Phép so sánh trong thời gian hằng định trong code của bạn là một khoản bảo hiểm rẻ: nó giữ cho phép kiểm tra an toàn nếu sau này lookup thay đổi, ví dụ sang định dạng `selector.verifier` phổ biến, nơi hàng được tìm bằng một id công khai và phần bí mật được so sánh trong code. OWASP Session Management Cheat Sheet yêu cầu điều tương tự với định danh session: đủ entropy để không đoán trước được, và không bao giờ được ghi vào log."),
        callout("info", "Khi nào hoàn toàn không nên giữ bảng token",
            "Một số hệ thống dùng refresh token tự chứa (JWT đã ký) và không giữ bảng nào. Chúng không thể bị thu hồi từng cái một, không thể được rotate an toàn và không thể bị phát hiện khi bị replay (bài 2.3 và 3.1). RFC 9700, mục 4.14, kỳ vọng authorization server thu hồi được refresh token và phát hiện được việc dùng lại, điều này cần trạng thái phía server. Nếu bạn giữ trạng thái, hãy giữ nó dưới dạng hash."),

        challenge("chal_quiz_nas_211"),

        h2("4. Schema: làm cho token dạng plain text không thể lưu được"),
        p("Đổi tên cột để không ai hiểu nhầm ý nghĩa của nó, và để database từ chối mọi thứ không phải là một digest SHA-256 dạng hex. Một token dạng plain text là 43 ký tự base64url và không qua được phép kiểm tra, nên một bug trong tương lai ghi token thô sẽ thất bại ầm ĩ ngay lần chạy kiểm thử đầu tiên thay vì âm thầm trên production:"),
        code("sql", `
CREATE TABLE auth.refresh_tokens (
    id          text        PRIMARY KEY,
    family_id   text        NOT NULL,
    user_id     text        NOT NULL REFERENCES identity.users (id),
    device_id   text        NOT NULL,
    token_hash  text        NOT NULL UNIQUE
                CHECK (token_hash ~ '^[0-9a-f]{64}$'),     -- only a SHA-256 hex digest fits
    created_at  timestamptz NOT NULL DEFAULT now(),
    expires_at  timestamptz NOT NULL,
    used_at     timestamptz,
    revoked_at  timestamptz,
    replaced_by text        REFERENCES auth.refresh_tokens (id)
);
CREATE INDEX refresh_tokens_family_idx ON auth.refresh_tokens (family_id);
CREATE INDEX refresh_tokens_user_idx   ON auth.refresh_tokens (user_id) WHERE revoked_at IS NULL;`, "migrations/2026_10_auth_refresh_tokens_hashed.sql"),
        p("Ràng buộc `UNIQUE` cho bạn index mà lookup cần. `used_at`, `revoked_at` và `replaced_by` ở lại trong mô hình cho phần còn lại của chương: rotation (bài 2.3), phát hiện replay (3.1) và thu hồi (4.1) đều làm việc trên một bảng này."),

        h2("5. Ví dụ chi tiết: cấp và validate trong một NestJS service"),
        p("Service dưới đây là toàn bộ pattern. Token dạng plain text tồn tại ở đúng hai chỗ: giá trị trả về của `issue()`, được gửi tới client một lần, và request body mà `validate()` nhận. Cả hai không bao giờ được lưu hay ghi log."),
        code("typescript", `
// src/auth/refresh-token.service.ts
import { Inject, Injectable, Logger } from "@nestjs/common";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { Pool } from "pg";

const TOKEN_FORMAT = /^[A-Za-z0-9_-]{43}$/;           // 32 random bytes, base64url, no padding
const TTL_MS = 30 * 24 * 60 * 60 * 1000;
const sha256 = (value: string) => createHash("sha256").update(value).digest();

export interface Clock { now(): Date }
export interface IdGenerator { next(prefix: "rt" | "fam"): string }

export type Validation =
    | { ok: true; id: string; familyId: string; userId: string; deviceId: string }
    | { ok: false; reason: "malformed" | "unknown" | "revoked" | "expired" };

@Injectable()
export class RefreshTokenService {
    private readonly logger = new Logger(RefreshTokenService.name);
    constructor(
        @Inject("AUTH_DB") private readonly db: Pool,          // providers registered in AuthModule
        @Inject("ID_GENERATOR") private readonly ids: IdGenerator,
        @Inject("CLOCK") private readonly clock: Clock,
    ) {}

    async issue(userId: string, deviceId: string) {
        const token = randomBytes(32).toString("base64url");
        const id = this.ids.next("rt");
        const familyId = this.ids.next("fam");
        const now = this.clock.now();
        const expiresAt = new Date(now.getTime() + TTL_MS);
        await this.db.query(
            \`INSERT INTO auth.refresh_tokens (id, family_id, user_id, device_id, token_hash, created_at, expires_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7)\`,
            [id, familyId, userId, deviceId, sha256(token).toString("hex"), now, expiresAt],
        );
        this.logger.log({ event: "refresh_token.issued", id, userId, deviceId });   // ids only
        return { token, id, familyId, expiresAt };                                  // the only copy of the token
    }

    async validate(presented: unknown): Promise<Validation> {
        if (typeof presented !== "string" || !TOKEN_FORMAT.test(presented)) return this.reject("malformed");
        const digest = sha256(presented);
        const { rows } = await this.db.query(
            \`SELECT id, family_id, user_id, device_id, token_hash, expires_at, revoked_at
             FROM auth.refresh_tokens WHERE token_hash = $1\`,
            [digest.toString("hex")],
        );
        const row = rows[0];
        if (!row || !timingSafeEqual(Buffer.from(row.token_hash, "hex"), digest)) return this.reject("unknown");
        if (row.revoked_at !== null) return this.reject("revoked", row.id);
        if (this.clock.now() >= row.expires_at) return this.reject("expired", row.id);
        return { ok: true, id: row.id, familyId: row.family_id, userId: row.user_id, deviceId: row.device_id };
    }

    private reject(reason: "malformed" | "unknown" | "revoked" | "expired", id?: string): Validation {
        this.logger.warn({ event: "refresh_token.rejected", reason, ...(id ? { id } : {}) }); // never the token or the hash
        return { ok: false, reason };
    }
}`, "refresh-token.service.ts"),
        bullets([
            "**Phép kiểm tra định dạng đi trước.** Nó không phải là ranh giới bảo mật (hash của rác đơn giản là không khớp gì), nhưng nó từ chối rác trước khi rác tới database và log, và nó làm cho việc \"ai đó gửi một chuỗi hex 64 ký tự\" hiện ra dưới dạng `malformed`.",
            "**Thứ tự các phép kiểm tra là một phần của contract.** Revoked được báo trước expired: một quyết định tường minh của người dùng hoặc admin là câu trả lời hữu ích hơn cho bộ phận hỗ trợ và audit.",
            "**Log có id, không bao giờ có secret.** `id` là đủ để tìm hàng, family và người dùng. Một token trong một dòng log là một thông tin xác thực nằm trong mọi pipeline log, index và bản export nhận được nó.",
            "**Inject đồng hồ và bộ sinh id.** Service không bao giờ gọi trực tiếp `Date.now()` hay `Math.random()`, nên các bài kiểm thử có thể đưa thời gian tới một mili giây trước `expires_at` rồi quay lại.",
        ]),

        h2("6. Cách kiểm chứng"),
        p("\"Chúng tôi hash các token\" là một tuyên bố về mọi đường code ghi vào bảng, bây giờ và sau này. Hãy kiểm tra nó bằng những cách vẫn còn tác dụng sau lần refactor tiếp theo:"),
        numbered([
            "**Một bài kiểm thử dump kho lưu trữ.** Sau khi cấp token, đọc mọi hàng và assert rằng không token đã cấp nào xuất hiện ở bất kỳ đâu trong đó, và rằng mỗi `token_hash` bằng SHA-256 của một token bạn đã cấp. Bài tập bên dưới làm đúng việc này.",
            "**Database từ chối lỗi đó.** Với ràng buộc `CHECK`, một lệnh `INSERT` token thô thất bại với `new row for relation \"refresh_tokens\" violates check constraint`. Hãy viết một bài kiểm thử thử điều đó một lần.",
            "**Một truy vấn trên bảng thật.** `SELECT count(*) FROM auth.refresh_tokens WHERE token_hash !~ '^[0-9a-f]{64}$';` phải trả về 0. Chạy nó sau migration và giữ nó làm một phép kiểm tra định kỳ.",
            "**Log.** Tìm trong một ngày log auth các chuỗi base64url 43 ký tự (`grep -E '[A-Za-z0-9_-]{43}'`) và các chuỗi hex 64 ký tự. Bất kỳ kết quả nào cũng là một secret hoặc một hash không nên có ở đó.",
            "**Replay.** Lấy một `token_hash` từ một bản backup mới và gửi nó tới `/auth/refresh`. Câu trả lời phải là một lời từ chối, không bao giờ là một token.",
        ]),

        h2("7. Lỗi thường gặp"),
        bullets([
            "**Hash khi ghi nhưng không hash khi đọc.** Lệnh insert lưu hash, lookup vẫn ghi `WHERE token_hash = $1` với token thô, và mọi lần refresh thất bại - hoặc ai đó \"sửa\" bằng cách lưu lại token thô. Cách nhận ra: một bài kiểm thử round-trip (cấp, rồi validate token được trả về) thất bại.",
            "**bcrypt cho token ngẫu nhiên.** Mỗi hàng có một salt khác nhau, nên lookup trở thành một lần quét toàn bảng với một phép so sánh chậm cho mỗi hàng. Cách nhận ra: độ trễ refresh tăng theo kích thước bảng, và code nạp nhiều hàng để so sánh trong một vòng lặp.",
            "**Trả về hoặc ghi log cả hàng.** `return { ok: true, ...row }` hoặc `logger.debug(row)` đưa `token_hash` vào response và log. Một hash không phải là một token dùng được, nhưng nó là một định danh ổn định cho một thông tin xác thực và nó cho phép bất kỳ ai có log kiểm tra các phỏng đoán offline. Cách nhận ra: grep các chuỗi hex 64 ký tự trong log và response của API.",
            "**`timingSafeEqual` trên các chuỗi khác độ dài.** Nó throw `RangeError` thay vì trả về false. Cách nhận ra: một 500 thay vì 401 khi client gửi một token dài hơn một ký tự. Hãy so sánh các digest có kích thước cố định, hoặc kiểm tra độ dài trước.",
            "**Coi migration sang hash là việc ứng phó sự cố.** Hash bảo vệ các bản backup trong tương lai. Token đã nằm trong một file bị rò rỉ phải bị thu hồi. Cách nhận ra: checklist sau sự cố không có bước `UPDATE ... SET revoked_at`.",
        ]),

        h2("8. Bài tập: lưu refresh token dưới dạng hash"),
        p("Viết `issueRefreshToken` và `validateRefreshToken` cho một kho lưu trữ trong bộ nhớ phản chiếu bảng ở trên. Runner kiểm thử diễn lại sự cố: nó cấp token cho nhiều người dùng và thiết bị, thu hồi một số, đẩy một đồng hồ giả qua thời điểm hết hạn, đưa ra các giá trị sao chép thẳng từ kho lưu trữ (như một kẻ tấn công có bản backup sẽ làm) và cuối cùng quét kho lưu trữ, các log event của bạn và các kết quả của bạn để tìm bất kỳ token hay hash đã lưu nào."),
        challenge("chal_coding_nas_212"),

        h2("9. Tóm tắt"),
        bullets([
            "Lưu một giá trị xác minh, không lưu secret: `token_hash = SHA-256(token)` với một unique index. Với một token ngẫu nhiên 256 bit, một hash nhanh là lựa chọn đúng; hash chậm có salt dành cho những secret do con người chọn.",
            "Tra cứu token bằng hash của nó, so sánh các digest bằng `timingSafeEqual`, và kiểm tra revoked trước expired. Log và response mang id, không bao giờ mang token hay hash.",
            "Hãy chứng minh điều đó: một bài kiểm thử dump kho lưu trữ, một ràng buộc `CHECK` từ chối mọi thứ không phải digest, và một lần replay giá trị từ backup phải thất bại. Hash bảo vệ bản backup tiếp theo; những token đã rò rỉ vẫn phải bị thu hồi.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "RFC 9700, Best Current Practice for OAuth 2.0 Security, mục 4.14 (Refresh Token Protection) - datatracker.ietf.org/doc/html/rfc9700",
            "OWASP Session Management Cheat Sheet (entropy của session ID, ghi log, lưu trữ) - cheatsheetseries.owasp.org",
            "OWASP Password Storage Cheat Sheet, để đối chiếu: vì sao mật khẩu cần bcrypt hoặc Argon2id",
            "Tài liệu Node.js: crypto.randomBytes, crypto.createHash, crypto.timingSafeEqual",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Khôi phục bản backup đêm qua của dự án của chính bạn vào một database tạm và liệt kê mọi cột chứa một secret mà client có thể gửi lại: refresh token, link đặt lại mật khẩu, mã xác minh email, API key, link mời. Với mỗi cột, ghi ra liệu một bản sao của bản backup có cho phép ai đó dùng nó hôm nay không, và cái nào đủ ngẫu nhiên cho SHA-256 còn cái nào cần rate limit thay vào."),
    ],
});
