// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Kiểm thử idempotency và retry",
    description:
        "Khách hàng bị trừ tiền hai lần khi ứng dụng tài xế thử lại POST /orders sau một timeout, dù API \"có hỗ trợ idempotency key\" và bài kiểm thử của nó gửi mỗi request một lần. Bạn sẽ học contract của Idempotency-Key và bốn tình huống mà một bài kiểm thử phải tạo ra - phát lại, key bị dùng lại, bản trùng lặp đang bay (in flight), response bị mất - và viết các phép kiểm tra bắt được từng phần cài đặt hỏng.",

    scenario: {
        role: "Kỹ sư QA tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "Client mobile gửi một Idempotency-Key kèm mọi POST /orders và thử lại sau timeout 10 giây. Bộ phận hỗ trợ tìm thấy 37 đơn hàng bị nhân đôi trong một buổi tối mưa, đơn nào cũng xảy ra sau một timeout.",
    },

    content: [
        h2("Bối cảnh"),
        p("Bài kiểm thử idempotency duy nhất mà bộ kiểm thử có, và những gì log cho thấy với một đơn hàng bị nhân đôi:"),
        code("python", `
def test_order_accepts_idempotency_key(api):
    response = api.post("/orders", json=ORDER, headers={"Idempotency-Key": "abc"})
    assert response.status_code == 201`, "tests/test_orders.py"),
        code("text", `
18:42:07.120  POST /orders  key=8f1c...  201  order 51873   (response lost: client timeout at 10 s)
18:42:17.488  POST /orders  key=8f1c...  201  order 51874   (retry)
18:42:17.903  payment captured for order 51873
18:42:18.311  payment captured for order 51874`, "api log"),
        bullets([
            "Bài kiểm thử gửi key một lần, nên một API phớt lờ header này vẫn vượt qua nó.",
            "API chỉ lưu key sau khi đã gửi response; response bị mất, nên lần thử lại trông như một request mới.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Contract.** Rice Rocket theo bản draft của IETF cho header `Idempotency-Key` (vẫn là draft, được dùng rộng rãi theo phong cách API của Stripe): request đầu tiên mang một key được xử lý; một lần lặp lại với cùng key và body nhận lại câu trả lời đã lưu; cùng key với một body khác là lỗi (422); một lần lặp lại khi request đầu vẫn đang chạy nhận 409; một request không có key tới một endpoint bắt buộc có key nhận 400.",
            "**Một lần phát lại là cùng một câu trả lời, không chỉ cùng status.** Hãy so sánh body (cùng một order id) và tìm dấu hiệu mà API của bạn thêm vào các lần phát lại (ở đây là `Idempotent-Replayed: true`). Một phép kiểm tra chỉ nhìn status sẽ đạt với một API tạo ra đơn hàng thứ hai.",
            "**Đếm side effect.** Lời hứa thật sự là \"một đơn hàng, một lần trừ tiền\". Sau một lần thử lại, hãy liệt kê các đơn hàng của khách hàng và assert rằng có đúng một đơn.",
            "**Cố ý tạo ra các kiểu lỗi.** Một response bị mất (server đã xong, client timeout), hai request đua nhau với cùng một key, một key bị dùng lại cho một body khác: một client kiểm thử có thể bỏ một response hoặc bắt đầu một request mà không chờ nó sẽ làm cho chúng tái hiện được.",
            "**Một bài kiểm thử phải thất bại trên một phần cài đặt hỏng.** Trước khi tin một phép kiểm tra, hãy chạy nó với một biến thể cố tình làm hỏng (không có idempotency, key lưu quá muộn, không có lock cho request đang bay) và xem nó chuyển sang đỏ.",
        ]),

        h2("Áp dụng vào dự án"),
        code("python", `
import uuid

def test_retry_after_lost_response_creates_one_order(api, customer, restaurant):
    key = str(uuid.uuid4())
    body = {"customer_id": customer["id"], "restaurant_id": restaurant["id"], "items": [{"dish": "com-tam", "qty": 2}]}
    # Staging-only header: the server finishes the order, then waits 2 s before it answers.
    with pytest.raises(httpx.ReadTimeout):
        api.post("/orders", json=body, headers={"Idempotency-Key": key, "X-Test-Delay-Response-Ms": "2000"}, timeout=1.0)
    retry = api.post("/orders", json=body, headers={"Idempotency-Key": key})
    orders = api.get(f"/orders?customer_id={customer['id']}").json()
    assert retry.status_code == 201
    assert [o["id"] for o in orders] == [retry.json()["id"]]

def test_replay_returns_the_first_answer(api, customer, restaurant):
    key, body = str(uuid.uuid4()), {...}
    first = api.post("/orders", json=body, headers={"Idempotency-Key": key})
    again = api.post("/orders", json=body, headers={"Idempotency-Key": key})
    assert (again.status_code, again.json()) == (first.status_code, first.json())
    assert again.headers["Idempotent-Replayed"] == "true"`, "tests/test_idempotency.py"),
        callout("info", "Cho hai request đua nhau",
            "Trên một API staging thật, hãy bắt đầu request đầu tiên trong một thread (hoặc bằng `httpx.AsyncClient` và `asyncio.gather`) rồi gửi bản trùng lặp ngay lập tức; một header làm trễ chỉ dành cho kiểm thử trên handler đơn hàng làm khoảng hở đủ rộng để lần nào cũng trúng."),

        h2("Kiểm chứng"),
        code("bash", `
pytest -q tests/test_idempotency.py
# 5 passed in 3.41s
# against the build with the key stored after the response (the incident):
API_URL=https://pr-1412.staging.ricerocket.vn pytest -q tests/test_idempotency.py
# FAILED tests/test_idempotency.py::test_retry_after_lost_response_creates_one_order
#   AssertionError: assert [51873, 51874] == [51874]`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**Một key dùng chung cho cả bộ kiểm thử.** Một key cố định như `\"abc\"` sẽ phát lại câu trả lời của bài kiểm thử trước trong lần chạy sau. Hãy sinh một key cho mỗi bài kiểm thử (`uuid4`).",
            "**Chỉ assert status của lần thử lại.** `201` sau một lần thử lại là đúng với một API đúng và cả với một API đã tạo đơn hàng thứ hai. Hãy đếm đơn hàng, hoặc so sánh order id.",
            "**Kỳ vọng một lần phát lại cho một body khác.** Dùng lại một key với body khác là bug của client mà API nên từ chối; một bài kiểm thử kỳ vọng nhận lại câu trả lời cũ sẽ che giấu bug đó.",
        ]),

        p("Giờ hãy viết các phép kiểm tra. Trình soạn thảo bắt đầu từ `tests/test_idempotency.py` với năm phép kiểm tra bị thiếu, mỗi chỗ được đánh dấu bằng một dòng `# [ ]`: bấm vào một mảnh để điền một dòng, hoặc kéo nó vào dòng đó. Một số mảnh cố tình kiểm tra sai thứ. Chạy code cho các phép kiểm tra của bạn chạy với một API đúng và với những API mỗi cái mang một lỗi đã biết."),
        challenge("chal_coding_pat_162"),
    ],
});
