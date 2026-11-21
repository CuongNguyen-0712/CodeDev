// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Validate request và problem details",
    description:
        "Phép kiểm tra đơn hàng của Rice Rocket từ chối mọi đơn từ iPhone, bỏ qua một field viết sai chính tả và mỗi lần chỉ báo một lỗi. Bạn sẽ học cách validate body JSON ngay ở edge - media type, kích thước body, decode chặt, quy tắc cho từng field - và trả lời các lần từ chối bằng problem details theo RFC 9457, rồi sửa phép kiểm tra đơn hàng của gateway.",

    scenario: {
        role: "Lập trình viên backend tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "Gateway từ chối các đơn hàng sai định dạng trước khi chúng tới api, nên phần validate riêng của api chỉ thấy các request đúng định dạng. Phiên bản đầu tiên lên production vào một ngày thứ Sáu; tới trưa thứ Bảy, kênh hỗ trợ đã có ba lời phàn nàn khác nhau về nó.",
    },

    content: [
        h2("Bối cảnh"),
        p("Ba báo cáo, kèm request đã gây ra từng cái:"),
        code("text", `
# iOS app (every order since the release)
POST /v1/orders   Content-Type: application/json; charset=utf-8
-> 415 Unsupported Media Type

# web shop (a typo in a new release)
POST /v1/orders   {"restaurantId":"r-pho-24","items":[{"menuItemId":"pho-bo","quantitiy":2}], ...}
-> 422 items[0].quantity must be between 1 and 20      (the field name was wrong, not the number)

# Android app (a cart with two problems)
-> 422 restaurantId is required
   (user fixes it, submits again)
-> 422 items[1].quantity must be between 1 and 20`, "support tickets"),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Media type có tham số.** `application/json; charset=utf-8` là JSON. Hãy so sánh phần trước dấu `;`, không phân biệt hoa thường (`mime.ParseMediaType` làm việc này đúng cách trong một handler thật). Bất cứ thứ gì không phải JSON nhận `415 Unsupported Media Type`.",
            "**Giới hạn body trước khi đọc.** `r.Body = http.MaxBytesReader(w, r.Body, 16<<10)` ngăn client stream hàng megabyte vào decoder của bạn; lần đọc thất bại với `*http.MaxBytesError`, và bạn trả lời bằng `413 Content Too Large`.",
            "**Decode chặt.** `json.Decoder.DisallowUnknownFields()` biến một field viết sai chính tả hoặc không được hỗ trợ thành lỗi, thay vì một giá trị zero âm thầm. Lỗi cú pháp và sai kiểu là `400`.",
            "**Validate mọi field, trả lời một lần.** Các quy tắc về giá trị (bắt buộc, khoảng giá trị) là `422 Unprocessable Content`. Hãy gom mọi vi phạm kèm đường dẫn field của nó (`items[1].quantity`) để client hiển thị chúng cùng lúc.",
            "**Problem details (RFC 9457).** Các lần từ chối dùng `Content-Type: application/problem+json` và một body có `type` (một URI đặt tên cho loại vấn đề), `title`, `status`, `detail`, cùng các thành phần mở rộng như `errors`. Client rẽ nhánh theo `type`, không theo câu chữ tiếng Anh.",
        ]),

        h2("Áp dụng vào dự án"),
        code("go", `
func validateOrder(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mt, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
		if err != nil || mt != "application/json" {
			writeProblem(w, problem(415, "unsupported-media-type", "Unsupported Media Type", "send the order as application/json"))
			return
		}
		body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxBody))
		var tooLarge *http.MaxBytesError
		if errors.As(err, &tooLarge) {
			writeProblem(w, problem(413, "body-too-large", "Content Too Large", "the body is over 16 KiB"))
			return
		}
		if _, p, _ := checkOrder(mt, body); p != nil {
			writeProblem(w, p)
			return
		}
		r.Body = io.NopCloser(bytes.NewReader(body)) // the api reads the same bytes
		next.ServeHTTP(w, r)
	})
}

func writeProblem(w http.ResponseWriter, p *Problem) {
	w.Header().Set("Content-Type", "application/problem+json")
	w.WriteHeader(p.Status)
	json.NewEncoder(w).Encode(p)
}`, "cmd/gateway/validate.go"),
        callout("info", "Kiểm tra ở edge và kiểm tra ở api",
            "Gateway kiểm tra hình dạng (media type, kích thước, các field đã biết, các khoảng giá trị đơn giản). Các quy tắc nghiệp vụ cần tới dữ liệu, như nhà hàng có đang mở cửa không, vẫn nằm ở api. Cả hai đều trả lời bằng cùng một định dạng problem, nên client chỉ cần một bộ parse lỗi."),

        h2("Kiểm chứng"),
        code("bash", `
curl -s -X POST localhost:8080/v1/orders -H 'Content-Type: application/json; charset=utf-8' \\
  -d '{"restaurantId":"","items":[{"menuItemId":"pho-bo","quantity":0}],"deliveryAddress":"12 Nguyen Hue"}' | jq
# {
#   "type": "https://api.ricerocket.vn/problems/invalid-order",
#   "title": "Invalid order", "status": 422, "detail": "2 field(s) are invalid",
#   "errors": [ {"field": "restaurantId", "detail": "is required"},
#               {"field": "items[0].quantity", "detail": "must be between 1 and 20"} ]
# }
curl -si -X POST localhost:8080/v1/orders -H 'Content-Type: application/json' -d '{"promoCode":"X"}' | head -1
# HTTP/1.1 400 Bad Request`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**So khớp chuỗi chính xác trên Content-Type.** Hỏng ngay với client đầu tiên thêm `charset`. Một bài kiểm thử với `application/json; charset=utf-8` sẽ bắt được lỗi này.",
            "**Decode dễ dãi.** Thiếu `DisallowUnknownFields`, một field bị đổi tên âm thầm thành giá trị zero và lỗi chỉ sai chỗ. Hãy để ý các 422 trên những field mà client nói là đã gửi.",
            "**Trả về ngay ở lỗi đầu tiên.** Người dùng sửa một field cho mỗi round trip. Hãy assert trong một bài kiểm thử rằng hai field sai tạo ra hai mục trong `errors`.",
        ]),

        p("Giờ hãy sửa phép kiểm tra. Trình soạn thảo chứa `main.go` với các khối có lỗi bị thiếu, mỗi khối được đánh dấu bằng một dòng `// [ ]`: bấm vào một mảnh để điền một dòng, hoặc kéo nó vào dòng đó. Một số mảnh chính là các khối có bug của tháng trước. Chạy code gửi các body từ những báo cáo bug, cùng vài body khác, qua phép kiểm tra và in ra câu trả lời."),
        challenge("chal_coding_gcn_132"),
    ],
});
