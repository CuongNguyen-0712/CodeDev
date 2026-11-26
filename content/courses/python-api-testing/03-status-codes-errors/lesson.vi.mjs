// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Status code, body lỗi và edge case",
    description:
        "Các bài kiểm thử của Rice Rocket chấp nhận mọi 4xx và không bao giờ nhìn vào body lỗi, nên một 400 ở nơi client chờ 422 và một 200 mang theo lỗi đã tới ứng dụng tài xế. Bạn sẽ học những status code nào client phụ thuộc vào, problem details theo RFC 9457, và các edge case mà endpoint nào cũng cần một bài kiểm thử.",

    scenario: {
        role: "Kỹ sư QA tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "Ứng dụng tài xế hiện lỗi của từng field cạnh ô nhập khi gặp 422, đăng xuất người dùng khi gặp 401 và thử lại khi gặp 429. Bộ kiểm thử assert `status < 500`, nên ba câu trả lời làm hỏng các hành vi đó của client đã không ai phát hiện.",
    },

    content: [
        h2("Bối cảnh"),
        p("Ba response từ cùng một release, tất cả đều vượt qua bộ kiểm thử:"),
        code("text", `
POST /orders {"quantity": 0}           -> 400 {"message": "invalid"}                 (contract: 422 + field errors)
POST /orders  restaurant 17 is closed  -> 200 {"error": "restaurant closed"}         (contract: 409)
GET  /admin/payouts  as a courier      -> 401                                        (contract: 403)`, "api log"),
        bullets([
            "Ứng dụng hiện một câu chung chung \"đã xảy ra lỗi\" thay vì đánh dấu field quantity.",
            "Ứng dụng báo \"đã đặt hàng\" cho một đơn hàng không tồn tại.",
            "Tài xế nào chạm vào liên kết payouts đều bị đăng xuất.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Client rẽ nhánh theo status code trước tiên.** 2xx nghĩa là đã thành công, bất kể body nói gì. Hãy assert đúng code mà contract nêu tên, không bao giờ assert một nhóm (`400 <= s < 500`).",
            "**Những code 4xx quan trọng.** 400 request sai định dạng (JSON hỏng), 401 chưa xác thực (đăng nhập lại), 403 đã xác thực nhưng không được phép, 404 không có resource đó, 409 xung đột với trạng thái hiện tại (nhà hàng đã đóng cửa, đơn hàng đã thanh toán), 415 sai content type, 422 đúng định dạng nhưng vi phạm một quy tắc (nếu contract của bạn dùng nó), 429 quá nhiều request kèm `Retry-After`.",
            "**Problem details (RFC 9457).** Các lỗi dùng chung một hình dạng với media type `application/problem+json`: `type` (một URI gọi tên vấn đề), `title`, `status` (bằng với HTTP status), tùy chọn có `detail`, `instance` và các extension member như `errors: [{pointer, detail}]`. Client và bài kiểm thử dựa vào `type` và các pointer, không dựa vào đoạn text tiếng Anh.",
            "**So sánh media type, không so sánh chuỗi header.** `application/problem+json; charset=utf-8` vẫn là cùng media type đó; hãy tách bỏ các tham số và so sánh không phân biệt hoa thường.",
            "**Edge case mà endpoint nào cũng phải được kiểm thử.** Một body rỗng, JSON không hợp lệ, sai `Content-Type`, một id không tồn tại, một lần gửi trùng lặp, và một body vượt giới hạn kích thước. Mỗi trường hợp có một code trong contract và một bài kiểm thử.",
        ]),

        h2("Áp dụng vào dự án"),
        p("Một helper kiểm tra mọi response theo điều mà ca kiểm thử kỳ vọng, và mỗi bài kiểm thử chỉ còn một dòng:"),
        code("python", `
import pytest
from assertions import check_response

VALIDATION = "https://api.ricerocket.vn/problems/validation"


def as_dict(response):
    body = response.json() if response.content else None
    return {"status": response.status_code, "headers": dict(response.headers), "body": body}


@pytest.mark.parametrize("body, expected", [
    pytest.param({**ORDER, "quantity": 0}, {"status": 422, "problem_type": VALIDATION, "pointers": ["/quantity"]}, id="quantity-below-min"),
    pytest.param({**ORDER, "restaurant_id": 17}, {"status": 409, "problem_type": "https://api.ricerocket.vn/problems/restaurant-closed", "pointers": None}, id="restaurant-closed"),
])
def test_create_order_errors(api, body, expected):
    failures = check_response(expected, as_dict(api.post("/orders", json=body)))
    assert not failures, failures


def test_invalid_json_is_400(api):
    response = api.post("/orders", content=b'{"quantity": 2,', headers={"Content-Type": "application/json"})
    assert check_response({"status": 400, "problem_type": None, "pointers": None}, as_dict(response)) == []`, "tests/api/test_order_errors.py"),
        callout("info", "Header của httpx",
            "`response.headers` trong httpx vốn đã không phân biệt hoa thường; chuyển sang một dict thường sẽ làm mất điều đó, vì vậy helper tự chuyển các tên về chữ thường."),

        h2("Kiểm chứng"),
        code("bash", `
pytest tests/api/test_order_errors.py -q
# F.F                                                       [100%]
# FAILED ...::test_create_order_errors[quantity-below-min] - ['status: expected 422, got 400']
# FAILED ...::test_invalid_json_is_400 - ['content-type: expected application/problem+json, got application/json', 'body: missing type', ...]
# 2 failed, 1 passed in 0.71s`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**Assert trên thông báo lỗi.** `assert body[\"detail\"] == \"quantity must be at least 1\"` hỏng khi có người sửa một lỗi chính tả hoặc dịch nó. Hãy assert `type`, `status` và các pointer.",
            "**Chỉ kiểm thử lỗi qua client chạy đúng luồng.** Ứng dụng thật gửi JSON đúng định dạng, nên không ai để ý rằng JSON không hợp lệ trả về một trang HTML 500. Hãy gửi byte thô trong một bài kiểm thử, như ở trên.",
            "**Lỗi field phụ thuộc thứ tự.** API có thể báo nhiều field theo bất kỳ thứ tự nào; hãy so sánh các pointer như một tập hợp.",
        ]),

        challenge("chal_quiz_pat_131"),
        p("Giờ hãy sửa helper. Trình soạn thảo bắt đầu từ `assertions.py` với các phép kiểm tra bị thiếu, mỗi chỗ được đánh dấu bằng một dòng `# [ ]`: bấm vào một mảnh để điền một dòng, hoặc kéo nó vào dòng đó. Một số mảnh là các phép kiểm tra của helper cũ, vốn cho qua response hỏng hoặc đánh trượt response đúng. Chạy code đưa cho helper các response thật lẫn bị hỏng từ API đơn hàng."),
        challenge("chal_coding_pat_132"),
    ],
});
