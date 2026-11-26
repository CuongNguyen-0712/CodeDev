// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Chạy song song và trạng thái dùng chung",
    description:
        "Chuyển bộ kiểm thử API của Rice Rocket sang pytest-xdist đã rút CI từ 14 phút xuống 4 và làm nó thất bại ngẫu nhiên: một tài xế dùng chung đang bận, một con số đếm gồm cả đơn hàng của bài kiểm thử khác, hai worker ghi cùng một file biên nhận. Bạn sẽ học cách xdist chạy bài kiểm thử, các worker dùng chung gì và không dùng chung gì, và cách để mỗi bài kiểm thử sở hữu dữ liệu, file và assertion của riêng nó.",

    scenario: {
        role: "Kỹ sư QA tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "Bộ kiểm thử giờ chạy bằng `pytest -n 4` với một API staging. Lần chạy nào cũng có hai hoặc ba bài kiểm thử đỏ, không bao giờ là cùng những bài đó, và team đã bắt đầu thêm các lần chạy lại.",
    },

    content: [
        h2("Bối cảnh"),
        code("text", `
$ pytest -n 4 -q
[gw2] FAILED tests/test_courier.py::test_courier_accepts_order - assert 409 == 200 (courier is busy with another delivery)
[gw0] FAILED tests/test_orders.py::test_order_history - AssertionError: expected 2 orders in the history, found 7
[gw3] FAILED tests/test_receipts.py::test_receipt - read back: 'receipt for order 5112'
3 failed, 60 passed in 3m58s

$ pytest -n 0 -q
63 passed in 13m51s`, "terminal"),
        p("Các helper mà những bài kiểm thử đó dùng:"),
        code("python", `
def courier_for(api, ctx):
    return 1                                   # the seeded demo courier

def my_order_count(api, customer_id):
    return len(api.get("/orders")[1])          # every order on staging

def artifact_path(ctx, name):
    return f"/tmp/{name}"`, "tests/helpers.py"),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Worker là các process riêng biệt.** `pytest -n 4` (pytest-xdist) khởi động bốn process Python, từ `gw0` đến `gw3`, và giao bài kiểm thử cho chúng. Chúng không dùng chung gì trong bộ nhớ, nhưng dùng chung mọi thứ bên ngoài: API staging, dữ liệu của nó, ổ đĩa của máy CI.",
            "**Mỗi worker có session riêng.** Một fixture `scope=\"session\"` chạy một lần cho mỗi worker, nên bốn worker tạo ra bản ghi seed \"duy nhất\" đó bốn lần. Fixture `worker_id` cho một bài kiểm thử biết nó đang ở worker nào (`master` khi tắt xdist).",
            "**Các chế độ phân phối.** `--dist load` (mặc định) giao mỗi bài kiểm thử cho một worker; `loadscope` và `loadfile` giữ một module hoặc một file trên một worker; `each` chạy mọi bài kiểm thử trên mọi worker. Với `each`, hoặc với hai job CI trên cùng một staging, cùng một tên bài kiểm thử chạy hai lần tại cùng một thời điểm.",
            "**Sở hữu dữ liệu, file và assertion.** Hãy tạo ra thứ mà bài kiểm thử thay đổi (tài xế của riêng nó), đặt tên cho nó theo worker và bài kiểm thử, ghi file dưới `tmp_path` (một thư mục mới cho mỗi bài kiểm thử và worker), và chỉ assert trên những gì bài kiểm thử đã tạo (lọc theo khách hàng của nó, so sánh id thay vì tổng số).",
            "**Chạy lại che giấu coupling.** pytest-rerunfailures biến một lần va chạm thành một báo cáo xanh; hãy dành việc chạy lại cho những thứ bạn không kiểm soát, và theo dõi chúng kích hoạt thường xuyên đến mức nào.",
        ]),

        h2("Áp dụng vào dự án"),
        code("python", `
import pytest

@pytest.fixture
def ctx(request, worker_id, tmp_path):
    return {"worker_id": worker_id, "test_name": request.node.name, "tmp_dir": str(tmp_path)}

def namespace(ctx):
    return f"{ctx['worker_id']}-{ctx['test_name']}"

def courier_for(api, ctx):
    status, body = api.post("/couriers", {"name": f"QA Courier {namespace(ctx)}"})
    assert status == 201
    return body["id"]

def my_order_count(api, customer_id):
    return len(api.get(f"/orders?customer_id={customer_id}")[1])

def artifact_path(ctx, name):
    return f"{ctx['tmp_dir']}/{name}"`, "tests/helpers.py"),
        callout("info", "Thứ phải xảy ra đúng một lần mỗi lần chạy",
            "Nếu bộ kiểm thử thật sự cần một thứ dùng chung (một menu seed), hãy tạo nó trong một step CI trước khi pytest khởi động, hoặc làm theo tài liệu của pytest-xdist: worker đầu tiên tạo nó dưới một file lock trong thư mục tạm dùng chung và các worker khác đọc id của nó từ một file."),

        h2("Kiểm chứng"),
        code("bash", `
pytest -n 4 -q -p randomly                 # random order and four workers
pytest -n 2 --dist each -q tests/test_courier.py tests/test_receipts.py   # the same tests twice at once
# 4 passed in 6.02s
pytest -n 4 -q --count=5                   # pytest-repeat: every test five times
# 315 passed in 4m12s`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**Số đếm toàn cục và bản ghi \"mới nhất\".** Tổng số của `GET /orders`, \"đơn hàng mới nhất\" hay \"email cuối cùng trong hộp thư\" thuộc về worker nào ghi sau cùng. Phát hiện chúng bằng cách tìm trong bộ kiểm thử những lệnh gọi list không lọc; hãy lọc theo một id mà bài kiểm thử đã tạo.",
            "**Tên cố định bên ngoài process.** `/tmp/report.json`, port 8080 cho một server mock, một hàng đợi tên `qa-test`: bất cứ thứ gì được đặt tên một lần trong code đều va chạm giữa các worker. Hãy dùng `tmp_path`, port 0 (để hệ điều hành chọn) và namespace.",
            "**Chạy bộ kiểm thử tuần tự để nó đạt.** `-n 0` trong CI che giấu coupling cho tới khi có người song song hóa lại. Hãy chạy `-n 4 --dist each` trên các file flaky cho tới khi lần nào chúng cũng đạt.",
        ]),

        challenge("chal_quiz_pat_171"),
        p("Giờ hãy sửa các helper. Trình soạn thảo bắt đầu từ `tests/helpers.py` với bốn thân helper bị thiếu, mỗi chỗ được đánh dấu bằng một dòng `# [ ]`: bấm vào một mảnh để điền một dòng, hoặc kéo nó vào dòng đó. Một số mảnh cố tình là các helper cũ. Chạy code giả lập pytest-xdist với một, hai, ba và bốn worker có các request đan xen nhau."),
        challenge("chal_coding_pat_172"),
    ],
});
