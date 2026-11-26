// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Ca kiểm thử từ contract",
    description:
        "Bộ kiểm thử API đầu tiên của Rice Rocket phát lại 40 đơn hàng hợp lệ từ một collection Postman và đạt, trong khi các đơn hàng có quantity 0 và ghi chú dài 230 ký tự vẫn lọt lên production. Bạn sẽ học cách suy ra ca kiểm thử từ contract OpenAPI - mỗi quy tắc một ca, ở cả hai phía của mọi giá trị biên - và chạy chúng bằng pytest và httpx.",

    scenario: {
        role: "Kỹ sư QA tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "POST /orders có một contract OpenAPI với các giới hạn cho quantity, note và phương thức thanh toán. Bộ kiểm thử chỉ kiểm tra những đơn hàng vốn đã hợp lệ, nên hai quy tắc validate bị hỏng đã không ai phát hiện suốt một tuần.",
    },

    content: [
        h2("Bối cảnh"),
        p("Bộ kiểm thử là một collection Postman được xuất sang pytest: 40 đơn hàng thật, tất cả hợp lệ, tất cả đều đạt. Một tuần sau, bảng đơn hàng chứa những dòng này:"),
        code("text", `
order_id  restaurant_id  quantity  length(note)  payment_method
  91822             42         0             8   momo
  91906             17         3           230   cash
  92011              8         2            12   cod`, "orders (production)"),
        bullets([
            "`quantity: 0` được chấp nhận dù contract ghi `minimum: 1`: phép kiểm tra được viết thành `quantity >= 0`.",
            "Một ghi chú dài 230 ký tự vượt qua quy tắc `maxLength: 200`: trình validate dùng hằng số 250 từ một màn hình cũ.",
            "`cod` đi qua như một phương thức thanh toán dù enum chỉ liệt kê `cash`, `momo` và `card`: không có gì kiểm tra enum.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Contract là nguồn của các ca kiểm thử.** Mỗi quy tắc trong schema của request (`required`, `type`, `minimum`, `maximum`, `minLength`, `maxLength`, `enum`) là một hành vi cần kiểm thử. Một bộ kiểm thử toàn request hợp lệ chỉ kiểm thử một hành vi: input hợp lệ thì được chấp nhận.",
            "**Mỗi quy tắc một ca, mỗi ca một thay đổi.** Bắt đầu từ một body hợp lệ (các giá trị `example` của schema) và đổi đúng một thuộc tính, để một lần thất bại chỉ đúng vào một quy tắc.",
            "**Giá trị biên, không phải giá trị ngẫu nhiên.** Lỗi lệch một đơn vị chỉ lộ ra ngay cạnh biên: với `minimum: 1, maximum: 20` các ca là 0 và 1, 20 và 21. Một giá trị ở giữa thì code đúng lẫn code lỗi đều chấp nhận.",
            "**Cả hai chiều.** Với mỗi quy tắc, giá trị ngay bên trong phải được chấp nhận (201) và giá trị ngay bên ngoài phải bị từ chối (422 trong contract của Rice Rocket). Chỉ kiểm thử các trường hợp từ chối sẽ bỏ sót một quy tắc từ chối quá nhiều.",
            "**Tên giải thích được lần thất bại.** `pytest.param(body, 422, id=\"quantity-below-min\")` biến một lần chạy thất bại thành một câu nói về contract.",
            "**Đã có công cụ sinh ca kiểm thử.** Các công cụ như Schemathesis sinh ca kiểm thử từ một tài liệu OpenAPI; biết cách tự tay suy ra chúng cho bạn biết công cụ như vậy bao phủ những gì và điều gì nó không thể biết (quy tắc nghiệp vụ nằm ngoài schema).",
        ]),

        h2("Áp dụng vào dự án"),
        p("Bộ kiểm thử đọc schema từ chính tài liệu OpenAPI của API và tham số hóa một bài kiểm thử bằng các ca đã suy ra:"),
        code("python", `
import httpx
import pytest
import yaml

from test_cases import derive_cases

SPEC = yaml.safe_load(open("openapi.yaml"))
ORDER_SCHEMA = SPEC["components"]["schemas"]["CreateOrder"]
CASES = derive_cases(ORDER_SCHEMA)


@pytest.fixture(scope="session")
def api():
    with httpx.Client(base_url="http://localhost:3000", timeout=5) as client:
        yield client


@pytest.mark.parametrize("case", CASES, ids=[c["id"] for c in CASES])
def test_create_order(api, case):
    response = api.post("/orders", json=case["body"])
    expected = 201 if case["expect"] == "accepted" else 422
    assert response.status_code == expected, response.text`, "tests/api/test_orders.py"),
        callout("info", "Ví dụ hợp lệ đến từ đâu",
            "Hãy đặt giá trị `example` cho mọi thuộc tính của schema OpenAPI. Chúng là tài liệu về API cho các lập trình viên client và cho bộ kiểm thử một body hợp lệ để bắt đầu, nên hai thứ này không thể lệch nhau."),

        h2("Kiểm chứng"),
        code("bash", `
pytest tests/api/test_orders.py -q
# ....F.........F....F                                  [100%]
# FAILED tests/api/test_orders.py::test_create_order[quantity-below-min] - assert 201 == 422
# FAILED tests/api/test_orders.py::test_create_order[note-over-max-length] - assert 201 == 422
# FAILED tests/api/test_orders.py::test_create_order[payment_method-not-in-enum] - assert 201 == 422
# 3 failed, 17 passed in 1.84s`, "terminal"),
        p("Ba lần thất bại gọi tên đúng ba sự cố trên production. Sửa các trình validate, chạy lại, và chính những ca đó sẽ giữ cho chúng không hỏng lại."),

        h2("Lỗi thường gặp"),
        bullets([
            "**Đổi hai thuộc tính trong một ca.** Một body có quantity sai và ghi chú sai vẫn bị từ chối ngay cả khi thiếu một trong hai phép kiểm tra. Phát hiện nó bằng cách review các ca: mỗi id gọi tên đúng một thuộc tính.",
            "**Giá trị kỳ vọng chép từ phần cài đặt.** Nếu status kỳ vọng lấy từ việc chạy API, bộ kiểm thử chỉ kiểm thử rằng API làm đúng cái nó đang làm. Kỳ vọng đến từ contract; khi hai bên không khớp, một trong hai là bug cần đem ra bàn.",
            "**Schema không có `example`.** Không có body hợp lệ để bắt đầu thì mọi ca đều thất bại vì lý do sai (thiếu một field bắt buộc). Hãy biến việc thiếu `example` thành một lỗi lint trên tài liệu OpenAPI.",
        ]),

        challenge("chal_quiz_pat_111"),
        p("Giờ hãy xây bộ sinh ca kiểm thử. Trình soạn thảo bắt đầu từ `test_cases.py` với các khối quy tắc bị thiếu, mỗi khối được đánh dấu bằng một dòng `# [ ]`: bấm vào một mảnh để điền một dòng, hoặc kéo nó vào dòng đó. Một số mảnh cố tình kiểm thử những giá trị nằm xa biên. Chạy code gửi mọi ca tới các quy tắc validate thật và tới những bản build mang các bug từ production."),
        challenge("chal_coding_pat_112"),
    ],
});
