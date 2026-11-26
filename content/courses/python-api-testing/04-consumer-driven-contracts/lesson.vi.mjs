// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Kiểm thử consumer-driven contract",
    description:
        "API đơn hàng đổi tên eta_minutes thành eta trong khi mọi bài kiểm thử của provider đều xanh, và ứng dụng tài xế hỏng trên production. Bạn sẽ học consumer-driven contract: consumer ghi lại những gì nó đọc bằng các matcher theo kiểu, provider xác minh mọi bản build theo đó, và lần deploy hỏi can-i-deploy trước.",

    scenario: {
        role: "Kỹ sư QA tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "Ứng dụng tài xế và API đơn hàng do hai team khác nhau release. Một lần đổi tên chỉ một từ trong response của API đã vượt qua các bài kiểm thử của chính API và làm sập màn hình đơn hàng của ứng dụng cho tới khi một hotfix được phát hành.",
    },

    content: [
        h2("Bối cảnh"),
        p("Pull request đã làm hỏng ứng dụng tài xế:"),
        code("diff", `
 class OrderOut(BaseModel):
     id: int
     status: OrderStatus
-    eta_minutes: int | None
+    eta: int | None          # "shorter name, same thing"
     total: int`, "order_api/schemas.py"),
        bullets([
            "Các bài kiểm thử của API được cập nhật trong cùng pull request và đều đạt.",
            "Ứng dụng tài xế 2.14 (có trong điện thoại của mọi tài xế) đọc `order.eta_minutes`, nhận về `undefined` và làm crash màn hình đơn hàng.",
            "Không ai trong team API biết ứng dụng đọc những field nào.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Bài kiểm thử của provider không thể bảo vệ consumer.** Chúng thay đổi cùng với code của provider. Chỉ consumer mới biết nó phụ thuộc vào những field và status code nào.",
            "**Một pact là các kỳ vọng của consumer.** Các bài kiểm thử của consumer chạy với một provider mock và ghi lại từng interaction: provider state, request, và những phần của response mà ứng dụng đọc. Kết quả được publish lên một broker (Pact Broker hoặc PactFlow).",
            "**Matcher, không phải giá trị.** `like(12)` nghĩa là \"một số ở đây\", `regex(...)` là một chuỗi có hình dạng nhất định, `each_like({...}, min=1)` là một mảng không rỗng gồm các phần tử có hình dạng như ví dụ. Chỉ dùng giá trị cụ thể ở nơi ứng dụng rẽ nhánh theo chúng (`status: \"on_the_way\"`).",
            "**Tolerant reader.** Provider có thể thêm field; pact chỉ kiểm tra những key mà consumer đọc. Một pact chặt sẽ hỏng với mọi lần thêm vô hại.",
            "**Xác minh phía provider.** CI của provider phát lại từng interaction với service thật, các provider state được dựng qua một hook, và báo cáo kết quả theo từng phiên bản consumer.",
            "**can-i-deploy.** Trước một lần deploy, pipeline hỏi broker xem phiên bản này đã được xác minh với các phiên bản consumer đang deploy ở môi trường đích hay chưa. Một lần thất bại sẽ chặn release; cách sửa thường là expand-then-contract (gửi cả `eta_minutes` lẫn `eta` cho tới khi ứng dụng cũ không còn).",
        ]),

        h2("Áp dụng vào dự án"),
        p("Ở phía consumer (bộ kiểm thử của ứng dụng tài xế, ở đây dùng API v3 của pact-python), bài kiểm thử nêu rõ ứng dụng đọc gì:"),
        code("python", `
from pact import Pact, match

pact = Pact("courier-app", "order-api").with_specification("V4")


def test_order_on_the_way():
    (pact.upon_receiving("an order on the way")
        .given("order 91822 is on the way with courier 3107")
        .with_request("GET", "/orders/91822")
        .will_respond_with(200)
        .with_body({
            "id": match.int(91822),
            "status": "on_the_way",
            "eta_minutes": match.int(12),
            "items": match.each_like({"name": match.str("Com tam suon"), "quantity": match.int(2)}, min=1),
            "courier": match.like({"id": 3107, "name": "Tran Van Binh"}),
        }))
    with pact.serve() as mock:
        order = OrderClient(mock.url).get(91822)
        assert order.eta_label() == "12 min"

    pact.write_file("pacts/")`, "courier-app/tests/contract/test_order_api.py"),
        p("Ở phía provider, CI xác minh mọi pact đã publish và ghi lại kết quả:"),
        code("bash", `
pact-verifier --provider order-api --provider-base-url http://localhost:3000 \\
  --broker-url "$PACT_BROKER_URL" --provider-version "$GIT_SHA" \\
  --state-change-url http://localhost:3000/_pact/provider-states --publish

pact-broker can-i-deploy --pacticipant order-api --version "$GIT_SHA" --to-environment production`, "order-api CI"),
        callout("info", "Phiên bản thư viện",
            "API của pact-python đã thay đổi giữa các phiên bản major (interface `v3` ở trên so với các class `Consumer`/`Provider` cũ hơn); hãy kiểm tra phiên bản mà dự án của bạn ghim trước khi chép ví dụ."),

        h2("Kiểm chứng"),
        code("text", `
Verifying a pact between courier-app and order-api
  an order on the way
    returns a response which
      has status code 200 (OK)
      has a matching body (FAILED)
Failures:
1) $.eta_minutes -> Expected a value for 'eta_minutes' but it was missing`, "pact-verifier output"),

        h2("Lỗi thường gặp"),
        bullets([
            "**Pact chép nguyên cả response.** Mọi field mới hay thay đổi dữ liệu đều làm hỏng việc xác minh, và mọi người học cách phớt lờ nó. Chỉ giữ những gì ứng dụng đọc, kèm matcher.",
            "**Provider state phụ thuộc vào dữ liệu dùng chung.** Nếu \"order 91822 is on the way\" dựa vào một hàng mà người khác có thể đổi, việc xác minh sẽ flaky. Hãy tạo state trong hook, cho riêng interaction đó.",
            "**Chỉ xác minh consumer mới nhất.** Điện thoại chạy các phiên bản ứng dụng cũ trong nhiều tháng. Hãy xác minh những phiên bản được ghi nhận là đang deploy và chặn release bằng can-i-deploy.",
        ]),

        challenge("chal_quiz_pat_141"),
        p("Giờ hãy viết trình xác minh. Trình soạn thảo bắt đầu từ `verify_pact.py` với các quy tắc so khớp bị thiếu, mỗi chỗ được đánh dấu bằng một dòng `# [ ]`: bấm vào một mảnh để điền một dòng, hoặc kéo nó vào dòng đó. Một số mảnh cố tình làm contract chặt hơn hoặc lỏng hơn mức ứng dụng cần. Chạy code xác minh pact của ứng dụng tài xế với nhiều bản build của API đơn hàng."),
        challenge("chal_coding_pat_142"),
    ],
});
