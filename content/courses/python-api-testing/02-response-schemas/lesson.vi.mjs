// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Validate response theo schema",
    description:
        "Ứng dụng tài xế bị crash vì hai response mà bộ kiểm thử coi là ổn: một total được gửi dưới dạng chuỗi và một courier bằng null. Bạn sẽ học cách kiểm tra mọi response theo schema của nó - kiểu JSON, tính nullable, field bắt buộc, mảng lồng nhau, enum và date-time - và báo cáo mọi vấn đề kèm đường dẫn của nó.",

    scenario: {
        role: "Kỹ sư QA tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "GET /orders/{id} cấp dữ liệu cho ứng dụng tài xế. Các bài kiểm thử chỉ kiểm tra status code và id, nên một thay đổi ở serializer biến `total` thành chuỗi, cùng những đơn hàng chưa được phân công có `courier: null`, đã tới ứng dụng trước khi có bài kiểm thử nào phát hiện.",
    },

    content: [
        h2("Bối cảnh"),
        p("Bài kiểm thử đã canh giữ GET /orders/{id} suốt một năm:"),
        code("python", `
def test_get_order(api, order_id):
    response = api.get(f"/orders/{order_id}")
    assert response.status_code == 200
    assert response.json()["id"] == order_id`, "tests/api/test_orders.py"),
        p("Hai báo cáo crash từ ứng dụng tài xế trong cùng một tuần, cả hai đều xảy ra khi bài kiểm thử đó vẫn xanh:"),
        code("text", `
TypeError: Cannot read properties of null (reading 'name')      at OrderCard (courier.name)
Invariant: expected number for total, got string "125000"      at formatVnd(total)`, "crash reports"),
        bullets([
            "Một lần nâng cấp thư viện ở api đã serialize các số nguyên lưu dưới dạng `NUMERIC` thành chuỗi.",
            "Đơn hàng chưa được phân công từ trước tới nay vẫn trả về `courier: null`; ứng dụng chỉ mới được kiểm thử với những đơn đã phân công.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Schema là contract của response.** Tài liệu OpenAPI đã mô tả sẵn từng response (kiểu, field bắt buộc, enum, format). Kiểm tra toàn bộ body theo nó bắt được mọi field cùng lúc, kể cả những field chưa bài kiểm thử nào assert.",
            "**Kiểu JSON không phải kiểu Python.** `true` là boolean trong JSON, nhưng `bool` của Python là lớp con của `int`, nên `isinstance(True, int)` cho kết quả true. Một integer trong JSON Schema là một số không có phần thập phân. Hãy viết phép kiểm tra kiểu theo khái niệm của JSON.",
            "**Vắng mặt không phải là null.** `required` nghĩa là key có mặt; `courier: null` là có mặt. Tính nullable là một kiểu: OpenAPI 3.1 viết nó là `type: [\"object\", \"null\"]`.",
            "**Báo cáo mọi vấn đề kèm đường dẫn.** `$.items[1].quantity: 0 is below the minimum 1` cho lập trình viên biết phải nhìn vào đâu; dừng ở vấn đề đầu tiên sẽ che mất phần còn lại.",
            "**Chặt ở nơi nó bảo vệ bạn.** `additionalProperties: false` trên một object như `courier` bắt được một field lẽ ra không bao giờ được rời server (một số điện thoại). Với phần lớn object, chấp nhận field thừa giúp các client cũ tiếp tục chạy khi API lớn lên.",
            "**Trong một bộ kiểm thử thật** một thư viện làm việc này: `jsonschema` (Draft 2020-12, phương ngữ của OpenAPI 3.1) hoặc một model Pydantic với `TypeAdapter(...).validate_python(...)`. Tự viết phần lõi một lần cho bạn thấy những thư viện đó cam kết điều gì.",
        ]),

        h2("Áp dụng vào dự án"),
        p("Schema của response lấy từ tài liệu OpenAPI; mọi bài kiểm thử response đều validate toàn bộ body:"),
        code("python", `
import pytest
import yaml
from jsonschema import Draft202012Validator, FormatChecker

SPEC = yaml.safe_load(open("openapi.yaml"))
ORDER = SPEC["components"]["schemas"]["Order"]
validator = Draft202012Validator(ORDER, format_checker=FormatChecker())


def assert_matches_schema(body):
    problems = [f"$.{'.'.join(map(str, e.absolute_path))}: {e.message}" for e in validator.iter_errors(body)]
    assert not problems, "\\n".join(problems)


@pytest.mark.parametrize("order_id", [91822, 91906])   # one assigned, one unassigned
def test_get_order_matches_schema(api, order_id):
    response = api.get(f"/orders/{order_id}")
    assert response.status_code == 200
    assert_matches_schema(response.json())`, "tests/api/test_orders.py"),
        code("yaml", `
Order:
  type: object
  required: [id, status, total, items, courier, placed_at]
  properties:
    total: { type: integer, minimum: 0 }
    courier:
      type: [object, "null"]
      required: [id, name]
      additionalProperties: false
      properties:
        id: { type: integer }
        name: { type: string }
    placed_at: { type: string, format: date-time }`, "openapi.yaml (excerpt)"),
        callout("info", "Kiểm tra format phải tự bật",
            "Trong jsonschema, `format: date-time` chỉ là một chú thích cho tới khi bạn truyền vào một `FormatChecker`, và một số format cần cài thêm package. Không có nó, một thời điểm không có offset sẽ lặng lẽ đi qua."),

        h2("Kiểm chứng"),
        code("bash", `
pytest tests/api/test_orders.py -k schema -q
# F.                                                        [100%]
# AssertionError: $.total: '125000' is not of type 'integer'
# 1 failed, 1 passed in 0.62s`, "terminal"),
        p("Hãy chạy nó với cả một đơn hàng đã phân công lẫn một đơn chưa phân công: schema phải chấp nhận `courier: null`, và ứng dụng phải xử lý được nó."),

        h2("Lỗi thường gặp"),
        bullets([
            "**Kiểm thử với một đơn hàng fixture duy nhất.** Một đơn hàng đã phân công không bao giờ cho thấy nhánh null. Hãy chọn fixture bao phủ từng field nullable và từng giá trị enum mà ứng dụng render.",
            "**`isinstance(x, int)` cho số nguyên.** Nó chấp nhận `true`. Hãy kiểm tra `bool` trước, như JSON làm.",
            "**Format bị lặng lẽ bỏ qua.** Phát hiện nó bằng cách gửi một date-time mà bạn biết là sai trong một unit test cho trình kiểm tra của bạn; nó phải thất bại.",
        ]),

        p("Giờ hãy viết trình kiểm tra. Trình soạn thảo bắt đầu từ `schema_check.py` với các khối quy tắc bị thiếu, mỗi khối được đánh dấu bằng một dòng `# [ ]`: bấm vào một mảnh để điền một dòng, hoặc kéo nó vào dòng đó. Một số mảnh cố tình mang những cái bẫy kiểu quen thuộc của Python. Chạy code kiểm tra các response đơn hàng thật lẫn bị hỏng và so sánh từng vấn đề được báo cáo."),
        challenge("chal_coding_pat_122"),
    ],
});
