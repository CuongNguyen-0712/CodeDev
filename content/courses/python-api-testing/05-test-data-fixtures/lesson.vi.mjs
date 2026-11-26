// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Dữ liệu kiểm thử: factory, fixture và dọn dẹp",
    description:
        "Bộ kiểm thử API của Rice Rocket đạt khi chạy theo thứ tự quen thuộc và thất bại khi chạy theo thứ tự ngẫu nhiên, một job CI bị kill giữa chừng chặn mọi lần chạy sau đó, và staging đầy những khách hàng QA mồ côi. Bạn sẽ học cách fixture của pytest setup và teardown, cách làm cho dữ liệu kiểm thử là duy nhất theo từng bài kiểm thử và từng lần chạy, và cách dọn dẹp theo thứ tự mà API cho phép.",

    scenario: {
        role: "Kỹ sư QA tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "Các bài kiểm thử API chạy bằng pytest và httpx với API staging. Chúng dùng chung một khách hàng QA và nhà hàng demo, tạo đơn hàng mà không xóa đi, và một bài kiểm thử đóng cửa một nhà hàng làm hỏng mọi bài kiểm thử chạy sau nó.",
    },

    content: [
        h2("Bối cảnh"),
        p("File `conftest.py` của bộ kiểm thử và một bài kiểm thử trong đó, như lúc ban đầu:"),
        code("python", `
import pytest

@pytest.fixture(scope="session")
def customer(api):
    status, body = api.post("/customers", {"email": "qa@ricerocket.test", "name": "QA"})
    return {"id": body["id"], "email": "qa@ricerocket.test"}

@pytest.fixture
def restaurant():
    return {"id": 1}          # the demo restaurant from the seed data

def test_closed_restaurant_rejects_orders(api, restaurant, customer):
    api.patch(f"/restaurants/{restaurant['id']}", {"open": False})
    status, _ = api.post("/orders", {"customer_id": customer["id"], "restaurant_id": restaurant["id"]})
    assert status == 409`, "tests/conftest.py"),
        code("text", `
$ pytest -q -p randomly --randomly-seed=1730851200
FAILED tests/test_orders.py::test_place_order - assert 409 == 201
FAILED tests/test_orders.py::test_reorder - assert 409 == 201
2 failed, 38 passed in 41.20s

# the next CI run, after the previous job was cancelled during setup
ERROR tests/test_orders.py::test_place_order - KeyError: 'id'   (POST /customers -> 409 email already used)

$ curl -s https://staging-api.ricerocket.vn/admin/stats | jq .qa_customers
12873`, "terminal"),
        bullets([
            "Thứ tự ngẫu nhiên: bài kiểm thử nhà hàng đóng cửa chạy trước, đóng cửa nhà hàng demo dùng chung, và mọi đơn hàng sau đó nhận `409 restaurant is closed`.",
            "Một job bị hủy không bao giờ xóa `qa@ricerocket.test`, nên lần chạy tiếp theo không thể tạo lại nó.",
            "Không có gì xóa đơn hàng hay khách hàng, và nhà hàng demo của team web vẫn đóng cửa sau lần chạy.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Một yield fixture là setup, `yield`, teardown.** pytest chạy phần code sau `yield` khi bài kiểm thử kết thúc, kể cả khi nó thất bại. Phần đó không chạy khi chính setup ném lỗi trước `yield`, nên hãy tạo object trước và yield nó trước khi bất cứ thứ gì khác có thể thất bại.",
            "**Teardown chạy theo thứ tự ngược lại.** Một bài kiểm thử yêu cầu `(restaurant, customer)` sẽ có restaurant được setup trước và teardown sau cùng. Hãy viết mỗi teardown sao cho nó chạy được theo thứ tự đó: xóa các đơn hàng mà một khách hàng đã đặt trước khi xóa khách hàng, vì API từ chối xóa một khách hàng vẫn còn đơn hàng.",
            "**Scope quyết định ai dùng chung object.** `scope=\"function\"` (mặc định) cho mỗi bài kiểm thử một object riêng; `session` dùng chung một object trong cả lần chạy. Chỉ dùng chung những gì không bài kiểm thử nào thay đổi; bất cứ thứ gì một bài kiểm thử sửa đổi đều cần scope function.",
            "**Duy nhất theo bài kiểm thử và theo lần chạy.** Hãy dựng định danh từ run id của CI (`GITHUB_RUN_ID`) và một bộ đếm, dưới một domain dành riêng (`.test` được RFC 2606 dành riêng cho kiểm thử), để các lần thử lại, các job song song và phần sót lại của một lần chạy bị kill không bao giờ đụng nhau.",
            "**Tự sở hữu dữ liệu của mình, không bao giờ mượn dữ liệu seed.** Một bài kiểm thử cần nhà hàng thì tự tạo một nhà hàng. Dữ liệu seed dùng cho demo hoặc bởi các team khác là chỉ đọc đối với bài kiểm thử, hoặc tốt hơn nữa là vô hình với chúng.",
            "**Factory giữ cho bài kiểm thử ngắn gọn.** Một hàm factory (hoặc một thư viện như factory_boy) điền sẵn các giá trị mặc định hợp lệ để mỗi bài kiểm thử chỉ nêu những field mà nó nhắm tới.",
        ]),

        h2("Áp dụng vào dự án"),
        code("python", `
import os
import itertools
import httpx
import pytest

RUN_ID = os.environ.get("GITHUB_RUN_ID", "local")
_seq = itertools.count(1)

@pytest.fixture(scope="session")
def api():
    with httpx.Client(base_url=os.environ["API_URL"], timeout=10) as client:
        yield StagingApi(client)          # thin wrapper returning (status, body)

@pytest.fixture
def customer(api):
    email = f"qa+{RUN_ID}-{next(_seq)}@ricerocket.test"
    status, body = api.post("/customers", {"email": email, "name": "QA Customer"})
    assert status == 201, f"POST /customers -> {status} {body}"
    created = {"id": body["id"], "email": email}
    try:
        yield created
    finally:
        for order in api.get(f"/orders?customer_id={created['id']}")[1]:
            api.delete(f"/orders/{order['id']}")
        api.delete(f"/customers/{created['id']}")`, "tests/conftest.py"),
        callout("info", "Một janitor cho những gì teardown không với tới",
            "Một job CI bị kill bằng SIGKILL không chạy teardown nào cả. Một janitor chạy hằng đêm, xóa các khách hàng `qa+*@ricerocket.test` cũ hơn một ngày, sẽ bắt được những phần sót lại đó; domain dành riêng bảo đảm nó không bao giờ khớp với một khách hàng thật."),

        h2("Kiểm chứng"),
        code("bash", `
pip install pytest-randomly
pytest -q -p randomly                      # a new random order every run
pytest -q -p randomly --randomly-seed=1730851200   # replay the failing order
pytest -q --count=3 -x                     # pytest-repeat: run every test 3 times in a row
curl -s https://staging-api.ricerocket.vn/admin/stats | jq .qa_customers   # 0 after the run`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**Dọn dẹp bên trong thân bài kiểm thử.** `api.delete(...)` ở dòng cuối của một bài kiểm thử không bao giờ chạy khi một assertion phía trên nó thất bại. Phát hiện nó bằng cách chạy một bài kiểm thử thất bại rồi kiểm tra staging; hãy chuyển phần dọn dẹp ra sau `yield`.",
            "**Scope session cho dữ liệu có thể thay đổi.** Một khách hàng scope session mà một bài kiểm thử đổi tên hoặc vô hiệu hóa sẽ làm thay đổi mọi bài kiểm thử sau đó. Phát hiện nó bằng một thứ tự ngẫu nhiên; giữ bất cứ thứ gì một bài kiểm thử thay đổi ở scope function.",
            "**Janitor khớp quá nhiều.** Xóa \"mọi khách hàng có tên bắt đầu bằng QA\" có thể trúng người thật. Chỉ khớp theo domain kiểm thử dành riêng và theo tuổi, và ghi log những gì nó xóa.",
        ]),

        p("Giờ hãy sửa các fixture. Trình soạn thảo bắt đầu từ `tests/conftest.py` với các khối chính bị thiếu, mỗi khối được đánh dấu bằng một dòng `# [ ]`: bấm vào một mảnh để điền một dòng, hoặc kéo nó vào dòng đó. Một số mảnh cố tình là các fixture cũ. Chạy code chạy bộ kiểm thử theo nhiều thứ tự, với một bài kiểm thử thất bại, với phần sót lại của một lần chạy bị kill và hai lần liên tiếp, rồi đếm những gì còn lại trên staging."),
        challenge("chal_coding_pat_152"),
    ],
});
