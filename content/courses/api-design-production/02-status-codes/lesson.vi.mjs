// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Chọn status code mà client xử lý được",
    description:
        "Sau khi việc chấm bài chuyển sang queue, POST /submissions vẫn trả về 200 OK, và ứng dụng mobile hiện \"0 of 0 tests passed\" cho mọi lần chạy. Cùng đợt audit đó phát hiện các khóa học nháp trả về 403 cho người học (nên id của chúng có thể bị dò ra), một 429 không có Retry-After khiến ứng dụng thử lại liên tục, và một khóa học đã xóa làm sập thành 500. Bạn sẽ học cách chọn từng status code theo việc client cần làm tiếp theo: 201 với Location, 202 với một status resource, 400 hay 422, 401 với WWW-Authenticate, 404 để ẩn một resource, 409, 410, 402, 429 và 503 với Retry-After, và 405 với Allow, tất cả từ một bảng duy nhất.",

    scenario: {
        role: "Lập trình viên backend, CodeDev API (bài nộp và danh mục khóa học)",
        problem:
            "Hai ngày sau khi dịch vụ chấm bài chuyển ra sau một queue, bộ phận hỗ trợ nhận 300 ticket báo \"code của tôi hiện 0 of 0 tests passed\". POST /submissions trên https://api.codedev.test giờ lưu bài nộp, đưa nó vào queue chấm bài và trả về 200 OK với {\"id\":\"sub_88\",\"status\":\"queued\"}. Ứng dụng mobile 3.6 coi mọi 2xx từ endpoint đó là kết quả đã chấm và hiện danh sách bài kiểm thử rỗng. Khi review endpoint, team còn phát hiện người học nhận 403 cho các khóa học nháp (một chủ đề trên forum liệt kê tên các khóa học sắp ra mắt tìm được bằng cách thử id), một 429 từ bảng xếp hạng không mang Retry-After, và GET một khóa học đã xóa trả về 500.",
    },

    content: [
        h2("1. Sự cố: 200 OK cho một bài nộp chưa ai chấm"),
        p("Handler từng đúng khi việc chấm bài còn đồng bộ: nó chạy các bài kiểm thử và trả về kết quả, nên `200` với kết quả trong body là sự thật. Rồi việc chấm bài chuyển ra sau một queue để hấp thụ lúc cao điểm. Handler thay đổi; status code của nó thì không:"),
        code("typescript", `
// submissions.controller.ts - after the queue was added
@Post()
@HttpCode(200)                                                       // left over from synchronous grading
async submit(@Body() dto: CreateSubmissionDto, @User() user: AuthUser) {
  const submission = await this.submissions.create(user.id, dto);   // status: "queued"
  await this.gradingQueue.add("grade", { submissionId: submission.id });
  return submission;
}`, "submissions.controller.ts"),
        p("Không có `@HttpCode`, NestJS trả lời một `POST` bằng `201`. Như vậy gần đúng hơn (bản ghi bài nộp đúng là đã tồn tại) nhưng vẫn không nói gì về việc chấm bài chưa xong. Client mobile làm đúng những gì code của nó bảo:"),
        code("typescript", `
// mobile app 3.6
const res = await api.post("/submissions", body);
if (res.ok) showResult(await res.json());   // expects { passed, total, tests: [...] }
else showError(res);`, "RunButton.tsx"),
        p("`showResult` nhận `{ id, status: \"queued\" }`, không thấy bài kiểm thử nào và hiện \"0 of 0 tests passed\". Status code nói với client \"đây là kết quả\" trong khi sự thật là \"tôi đã nhận, kết quả sẽ có sau\". Body thậm chí đã nói vậy; nhưng không client nào đọc body để biết mình có nhận được thứ đã yêu cầu hay không."),

        h2("2. Tái hiện và đọc bằng chứng"),
        p("Hỏi API bằng `curl -i`, lệnh in ra dòng status và các header:"),
        code("bash", `
curl -i -X POST https://api.codedev.test/submissions -H "Authorization: Bearer $TOKEN" \\
  -H "Content-Type: application/json" -d '{"challengeId":"chal_17","language":"typescript","code":"..."}'

HTTP/1.1 200 OK
Content-Type: application/json; charset=utf-8

{"id":"sub_88","status":"queued"}`, "terminal"),
        p("Không có `Location`, nên client thậm chí không biết sau này phải hỏi kết quả ở đâu. Đợt audit sau đó đi qua các endpoint khác và ghi lại mỗi endpoint trả lời gì và client đã làm gì với câu trả lời đó:"),
        code("text", `
request                                    answer today            what the client did
POST /submissions (queued)                 200, no Location        rendered an empty result
GET  /courses/crs_draft_77 (learner)       403 Forbidden           learned the draft exists
GET  /courses/crs_nope (learner)           404 Not Found           -
GET  /leaderboard (over the limit)         429, no Retry-After     retried at once, 40 times
GET  /courses/crs_31 (deleted in August)   500                     showed "server error", retried
PUT  /courses/crs_42/publish               404 Cannot PUT ...      showed "course not found"`, "status audit"),
        p("Mỗi dòng là cùng một lỗi: status code do người viết handler chọn, chứ không phải bằng cách hỏi client cần làm gì tiếp theo."),

        h2("3. Ý tưởng cốt lõi: status code là bước tiếp theo của client"),
        p("Client, trình sinh SDK, chính sách thử lại, cache và dashboard đều rẽ nhánh theo dòng status trước khi ai đó đọc body. Vì vậy hãy chọn status theo **hành động mà nó bảo client thực hiện**. RFC 9110 cũng nói rằng một client không nhận ra một code phải coi nó là `x00` của lớp đó, thêm một lý do để bám vào các code phổ biến: một `4xx` lạ sẽ được đọc là `400`."),
        code("text", `
client's next step                      status
it is done, here is the result          200 (204 when there is no body, e.g. DELETE)
it is created, here is where it lives   201 + Location
it is accepted, poll this URL           202 + Location of a status resource
change the request shape                400 (with field errors, lesson 1.3)
the request is fine, a rule says no     422
sign in or refresh the token            401 + WWW-Authenticate
stop: not allowed for you               403
stop: nothing here (for you)            404
stop: it was here and is gone for good  410
pay or upgrade first                    402
reload, then try again                  409
slow down, then retry                   429 + Retry-After
retry later, it is on our side          503 + Retry-After
use another method                      405 + Allow`, "the CodeDev status table"),
        h3("Các success code mang theo một lời hứa"),
        bullets([
            "**201 Created** nghĩa là resource giờ đã tồn tại. Gửi `Location` với URL của nó để client không phải tự dựng. Với `PUT` tạo ra resource, URL của request đã chính là resource, nên `Location` không thêm được gì.",
            "**202 Accepted** nghĩa là \"đã nhận, chưa xong\". RFC 9110 gọi nó là cố ý không cam kết: công việc vẫn có thể thất bại. Trả về một `Location` trỏ tới một **status resource** (`/submissions/sub_88`) mà client có thể poll, hoặc một kênh push mà nó đã lắng nghe. Đây là code mà sự cố cần: bản ghi bài nộp đã tồn tại, nhưng thứ client yêu cầu, một lần chạy đã chấm, thì chưa xong. Một client chỉ cần bản ghi thì có thể được trả 201.",
            "**200 cho một lần lặp lại không thay đổi gì.** \"Đăng ký học\" cho một người học đã đăng ký, hay \"publish\" cho một khóa học đã xuất bản, có thể trả về `200` cùng resource hiện có: client muốn trạng thái đó và đã có nó. Chính điều này khiến một hành động như vậy an toàn khi thử lại.",
        ]),
        h3("400 hay 422: một chính sách, viết ra một lần"),
        p("RFC 9110 định nghĩa `400` là một request mà server không thể hoặc sẽ không xử lý vì lỗi phía client, và `422 Unprocessable Content` là một request có content type và cú pháp ổn nhưng các chỉ dẫn của nó không xử lý được. Các API vạch ranh giới ở những chỗ khác nhau; điều quan trọng là vạch nó một lần. Quy tắc của CodeDev: **400 khi request không khớp schema** (thiếu field, sai kiểu, giá trị enum không xác định, kèm danh sách lỗi theo field), **422 khi request hợp lệ nhưng một quy tắc nghiệp vụ từ chối nó** (thiếu điều kiện tiên quyết, đã đóng đăng ký học). Client sửa một 400 ngay trong form; còn một 422 thì nó giải thích cho người học."),
        h3("401, 403 hay 404: ai đang hỏi, và họ có được phép biết không?"),
        bullets([
            "**401 Unauthorized** nghĩa là \"không có thông tin xác thực hợp lệ\": không gửi, hết hạn hoặc bị thu hồi. RFC 9110 yêu cầu mọi 401 có một header `WWW-Authenticate` nêu tên scheme (`Bearer realm=\"codedev\"`), để client biết cách xác thực.",
            "**403 Forbidden** nghĩa là \"tôi biết bạn là ai, và câu trả lời là không\". Nó xác nhận rằng resource tồn tại.",
            "**404 để ẩn.** RFC 9110 cho phép một server muốn ẩn sự tồn tại của một resource bị cấm trả về `404` thay thế. Hãy dùng nó bất cứ khi nào chính sự tồn tại là riêng tư: khóa học nháp đối với người học, bài nộp của người học khác. Dòng audit của `crs_draft_77` chính là lỗ rò mà cách này ngăn chặn: `403` so với `404` cho phép bất kỳ ai liệt kê các id nháp. Giữ `403` khi bên gọi được phép biết resource tồn tại (một người học mở trang chỉ dành cho giảng viên của một khóa học mà họ nhìn thấy).",
        ]),
        h3("Các code có header mà client cần"),
        bullets([
            "**409 Conflict** khi request xung đột với trạng thái hiện tại, chẳng hạn một chỉnh sửa mang `version` cũ trong body: nạp lại, áp dụng lại, gửi lại. (Khi version đi trong header `If-Match` thì câu trả lời là `412 Precondition Failed`; đó là bài 3.2.)",
            "**410 Gone** cho một khóa học bị xóa có chủ đích và sẽ không quay lại. Khác với 404, nó nói \"hãy xóa bookmark và bản sao offline của bạn\", và cache có thể lưu nó.",
            "**402 Payment Required** được RFC 9110 dành riêng mà không định nghĩa ý nghĩa. CodeDev ghi tài liệu nó là \"khóa học premium, hiện màn hình nâng cấp\". Nếu bạn dùng nó, hãy ghi tài liệu, như với mọi code mà bạn gán ý nghĩa.",
            "**429 Too Many Requests** (RFC 6585) và **503 Service Unavailable** đều nói \"thử lại sau\" và nên mang `Retry-After` tính bằng giây. CodeDev trả 503 khi một dependency nó cần bị sập (code runner, nhà cung cấp thanh toán): không phải 500, vì đó không phải bug, và hành động của client giống như với 429.",
            "**405 Method Not Allowed** phải mang header `Allow` liệt kê các method mà resource hỗ trợ. Express, thứ NestJS dùng mặc định, trả lời một method không xác định trên một path đã biết bằng `404 Cannot PUT ...`, nên bạn chỉ có 405 đúng nếu tự thêm nó.",
        ]),
        callout("info", "Status code trước, error code sau",
            "Status code thô có chủ đích: đó là bước tiếp theo của client. Quy tắc nào thất bại (điều kiện tiên quyết, đã đóng đăng ký học, email không hợp lệ) thuộc về mã cho máy đọc trong error body, nội dung của bài 1.3. Đừng nghĩ ra một status cho mỗi quy tắc, và không bao giờ trả 200 với {\"success\": false}: cơ chế thử lại, cache, giám sát và SDK được sinh ra đều tin dòng status."),
        h3("Khi nào không nên"),
        bullets([
            "**Không dùng 202 cho công việc nhanh.** Nếu kết quả sẵn sàng trong ngân sách thời gian của request, hãy trả nó với 200 hoặc 201; poll thêm một round trip và một status resource phải bảo trì.",
            "**Không dùng 404 để ẩn cho resource công khai.** Ẩn một resource mà bên gọi được phép biết chỉ khiến việc hỗ trợ khó hơn; hãy trả 403 và nói lý do trong body.",
            "**Không dùng code hiếm chỉ vì nó khớp.** `207 Multi-Status` hay `418` trông chính xác nhưng làm rối mọi client tổng quát. Hãy ưu tiên code phổ biến cộng một error code chính xác trong body.",
        ]),

        challenge("chal_quiz_adp_121"),

        h2("4. Ví dụ minh họa: một bảng, mọi handler cùng dùng"),
        p("Handler báo cáo kết quả; một hàm trong lớp HTTP biến chúng thành status và header. Handler bài nộp giờ nói đúng điều thực sự đã xảy ra:"),
        code("typescript", `
// submissions.controller.ts - after the fix
@Post()
@HttpCode(202)
async submit(@Body() dto: CreateSubmissionDto, @User() user: AuthUser, @Res({ passthrough: true }) res: Response) {
  const submission = await this.submissions.create(user.id, dto);
  await this.gradingQueue.add("grade", { submissionId: submission.id });
  res.location(\`/submissions/\${submission.id}\`);       // the status resource to poll
  return { id: submission.id, status: submission.status };
}

@Get(":submissionId")
get(@Param("submissionId") id: string, @User() user: AuthUser) {
  return this.submissions.getVisible(user, id);           // 404 for someone else's submission
}`, "submissions.controller.ts"),
        p("Client đi theo `Location` và poll cho tới khi status là cuối cùng, đúng như status code giờ hứa hẹn:"),
        code("bash", `
HTTP/1.1 202 Accepted
Location: /submissions/sub_88
Content-Type: application/json; charset=utf-8

{"id":"sub_88","status":"queued"}

curl -s https://api.codedev.test/submissions/sub_88 -H "Authorization: Bearer $TOKEN"
{"id":"sub_88","status":"graded","passed":5,"total":6,"tests":[...]}`, "terminal"),
        p("Chính sách ẩn nằm trong service, nên mọi endpoint nạp một khóa học đều áp dụng nó theo cùng một cách:"),
        code("typescript", `
// courses.service.ts
async getVisible(user: AuthUser, courseId: string): Promise<Course> {
  const course = await this.repo.find(courseId);
  if (!course) throw new CourseNotFound(courseId);                         // 404
  if (course.deletedAt) throw new CourseGone(courseId);                    // 410
  if (course.status === "draft" && !canEdit(user, course)) {
    throw new CourseNotFound(courseId);                                    // hide, do not reveal: 404 not 403
  }
  return course;
}`, "courses.service.ts"),
        p("Và 405 mà Express không tạo ra: một route bắt tất cả trên path hành động, đăng ký sau route thật, trả lời kèm các method nó hỗ trợ:"),
        code("typescript", `
@Post(":courseId/publish")
@HttpCode(200)
publish(@Param("courseId") id: string) { return this.courses.publish(id); }

@All(":courseId/publish")
publishWrongMethod(@Res({ passthrough: true }) res: Response) {
  res.setHeader("Allow", "POST");
  throw new MethodNotAllowedException();
}`, "courses.controller.ts"),

        h2("5. Cách kiểm chứng"),
        bullets([
            "**Unit test bảng dưới dạng một bảng.** Mỗi kết quả và method một dòng, assert status và header, như trong bài tập bên dưới. Một kết quả mới chưa có dòng sẽ hiện ra thành một bài kiểm thử thất bại, chứ không phải một 200 trên production.",
            "**Phát lại đợt audit bằng `curl -i`.** Từng dòng của mục 2 một lần nữa: bài nộp trả `202` với `Location`, khóa học nháp và khóa học không tồn tại đều trả `404` với cùng một body, khóa học đã xóa trả `410`, bảng xếp hạng trả `429` với `Retry-After`, và `PUT .../publish` trả `405` với `Allow: POST`.",
            "**So câu trả lời bị ẩn và câu trả lời không tồn tại từng byte.** Để chính sách ẩn có tác dụng, `404` cho một khóa học nháp và `404` cho một khóa học chưa từng tồn tại phải không phân biệt được: cùng body, cùng header, thời gian tương tự. Diff hai output `curl -i`.",
            "**Kiểm tra tài liệu OpenAPI.** Mỗi operation liệt kê các status code nó có thể trả về. Một `POST` chỉ ghi tài liệu `200`, hay một `429` không có header object `Retry-After`, là một contract mà client không thể tin.",
        ]),

        h2("6. Lỗi thường gặp"),
        bullets([
            "**Một status còn sót lại từ thiết kế cũ.** `@HttpCode(200)` trên một handler giờ đã đưa việc vào queue. Cách nhận ra: grep `@HttpCode` nằm cạnh các lời gọi queue, và các client hiện kết quả rỗng.",
            "**403 cho thứ mà bên gọi không được biết là tồn tại.** Cách nhận ra: với tư cách người học, request một id nháp và một id ngẫu nhiên: hai câu trả lời khác nhau là một lỗ rò.",
            "**429 hoặc 503 không có Retry-After.** Client phải đoán, và đoán bằng không là một cơn bão thử lại. Cách nhận ra: trong access log có những loạt request giống hệt nhau cách nhau vài mili giây sau một 429.",
            "**500 cho một trạng thái đã biết.** Một khóa học đã xóa hay một dependency bị sập không phải bug, vậy mà nó bắn cảnh báo 5xx và mời gọi những lần thử lại mù quáng. Cách nhận ra: các lỗi 500 có log là một phép kiểm tra null trên `deletedAt` hoặc một connection refused từ một dependency đã biết.",
            "**401 không có WWW-Authenticate, hoặc 401 cho \"không được phép\".** Một client nhận 401 sẽ làm mới token và thử lại; nếu câu trả lời thật là \"bị cấm\" thì nó lặp vô tận. Cách nhận ra: các guard throw `UnauthorizedException` sau khi người dùng đã được xác định.",
        ]),

        h2("7. Viết bảng"),
        p("Trong bài tập, bạn lắp ráp hàm mà mọi handler của CodeDev đi qua: đầu vào là một HTTP method và một kết quả nghiệp vụ, đầu ra là một status code và các header bắt buộc. Phần mô tả liệt kê bảng chính xác, gồm cả `Retry-After` mặc định, thứ tự các method trong `Allow`, và cách xử lý một handler quên `Location`:"),
        code("typescript", `
function chooseResponse(method: string, outcome: Outcome): { status: number; headers: Record<string, string> } {
  // 1. normalise the method
  // 2. one branch per outcome kind, from the table
  // 3. anything the table does not know is a bug on our side
}`),
        challenge("chal_coding_adp_122"),

        h2("8. Tóm tắt"),
        bullets([
            "Chọn status code theo bước tiếp theo của client: xong (200, 201 với Location, 204), chờ và poll (202 với Location của một status resource), sửa request (400) hoặc giải thích một quy tắc (422), và dừng, trả tiền, nạp lại hoặc chậm lại.",
            "401 cần WWW-Authenticate, 429 và 503 cần Retry-After, 405 cần Allow; và trả 404 thay vì 403 bất cứ khi nào sự tồn tại của resource là riêng tư, như khóa học nháp và bài nộp của người học khác.",
            "Giữ ánh xạ trong một bảng mà toàn bộ API dùng chung, ghi tài liệu mọi code trong OpenAPI, và để lý do chính xác cho mã cho máy đọc trong error body thay vì nghĩ ra thêm status code.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "RFC 9110, HTTP Semantics, mục 15 - 201 và Location (15.3.2), 202 (15.3.3), 401 và WWW-Authenticate (15.5.2), 403 và ẩn bằng 404 (15.5.4), 405 và Allow (15.5.6), 409, 410, 422, 503 và Retry-After (10.2.3) - rfc-editor.org/rfc/rfc9110",
            "RFC 6585, Additional HTTP Status Codes, mục 4 (429 Too Many Requests)",
            "Tài liệu NestJS: Controllers (@HttpCode, @Res passthrough) và Built-in HTTP exceptions - docs.nestjs.com",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Viết bảng status cho API của bạn theo định dạng của mục 3: mỗi hành động của client một dòng, status, các header bắt buộc. Sau đó chạy đợt audit của mục 2 với bảng đó và liệt kê mọi endpoint không khớp, kèm hành vi client mà mỗi chỗ không khớp gây ra."),
    ],
});
