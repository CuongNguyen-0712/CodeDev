// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Báo cáo chỉ ra nguyên nhân",
    description:
        "Sau một lần deploy lỗi, CI của Rice Rocket liệt kê 40 lần thất bại dưới dạng `assert 500 == 201`, không ai tìm được log server tương ứng, và một báo cáo làm lộ một refresh token. Bạn sẽ học cách ghi lại lượt trao đổi HTTP đằng sau một lần thất bại, giữ request id của server, che secret, gom các lần thất bại theo nguyên nhân gốc và báo cáo riêng các bài kiểm thử flaky.",

    scenario: {
        role: "Kỹ sư QA tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "Bộ kiểm thử API chạy ở mỗi lần deploy lên staging. Khi nó chuyển sang đỏ, kỹ sư trực nhận một bức tường toàn dòng assertion và mất nửa giờ đầu để tìm hiểu đó là một bug hay bốn mươi bug.",
    },

    content: [
        h2("Bối cảnh"),
        code("text", `
FAILED tests/test_courier.py::test_courier_accepts_order - assert 500 == 201
FAILED tests/test_courier.py::test_accept_twice_is_409 - assert 500 == 409
FAILED tests/test_courier.py::test_accept_after_cancel - assert 500 == 201
... 37 more ...
FAILED tests/test_auth.py::test_refresh_rotates_token - AssertionError: {'title': 'Refresh token reused',
  'access_token': 'at-91f2...', ...}
40 failed, 23 passed, 2 rerun in 4m02s`, "CI summary"),
        bullets([
            "Bốn mươi dòng, một nguyên nhân: một migration chưa chạy, nên mọi lần phân công tài xế đều gặp `column courier_zone does not exist`.",
            "Không dòng nào cho biết request nào thất bại hay mang theo request id của server, nên không ai mở được mục log tương ứng.",
            "Bài kiểm thử auth in body của response, kèm một access token còn hiệu lực, vào log CI vốn được sao chép sang Slack.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Ghi lại lượt trao đổi, không chỉ assertion.** Một client httpx nhận các event hook (`event_hooks={\"request\": [...], \"response\": [...]}`); một hook lưu request và response cuối cùng lên bài kiểm thử cho phép báo cáo hiển thị method, path, status và body của bất kỳ lần thất bại nào.",
            "**Mang theo request id.** Nếu API trả về một `X-Request-Id` (hoặc một trace id) trên mọi response, báo cáo nên in nó ra: đó là giá trị duy nhất tìm ra các dòng log và trace của server cho lệnh gọi đó.",
            "**Gom nhóm theo signature.** Thay các id trong path bằng một template (`/orders/{id}/accept`), và gom các lần thất bại theo endpoint, status và tiêu đề lỗi. Bốn mươi lần thất bại có cùng một signature là một bug.",
            "**Che trước khi bất cứ thứ gì được ghi ra.** Các header như `Authorization`, `Cookie` và API key, cùng các field JSON như `password`, `token` hay `otp`, được thay thế trước khi bản ghi tới một log, một file JUnit hay một tin nhắn chat.",
            "**Flaky là một kết quả riêng.** Với pytest-rerunfailures một bài kiểm thử có thể thất bại rồi sau đó đạt. Hãy báo cáo nó là flaky, kèm lần thất bại đầu tiên, thay vì tính nó là đạt hay là thất bại.",
            "**Hook để gắn nó vào.** `pytest_runtest_makereport` (dưới dạng hook wrapper) thấy kết quả của từng bài kiểm thử; `record_property` thêm field vào file JUnit XML mà các dashboard CI hiển thị.",
        ]),

        h2("Áp dụng vào dự án"),
        code("python", `
import httpx
import pytest
from tests.report import failure_record, summarize

@pytest.fixture
def api(request):
    def keep(response):
        response.read()
        request.node.last_exchange = {
            "method": response.request.method, "url": str(response.request.url.raw_path, "ascii"),
            "request_headers": dict(response.request.headers), "status": response.status_code,
            "response_headers": dict(response.headers), "response_body": response.text,
        }
    with httpx.Client(base_url=API_URL, event_hooks={"response": [keep]}) as client:
        yield client

@pytest.hookimpl(hookwrapper=True)
def pytest_runtest_makereport(item, call):
    outcome = yield
    report = outcome.get_result()
    if report.when == "call" and report.failed and hasattr(item, "last_exchange"):
        record = failure_record(item.nodeid, item.last_exchange)
        item.user_properties.append(("request_id", record["request_id"]))
        report.sections.append(("HTTP", f"{record['request']} -> {record['status']} {record['error']}\\n{record['excerpt']}"))`, "tests/conftest.py"),
        code("text", `
2 root causes, 40 failed tests, 2 flaky
  38 x POST /orders/{id}/accept -> 500 Courier assignment failed      request ids: req-7f3a01, req-7f3a19, ...
   2 x POST /payments/{id}/refund -> 502 HTTP 502                     request ids: req-55e010, req-55e044
flaky: tests/test_menu.py::test_menu_cache`, "report summary"),
        callout("info", "Việc che nằm ở một chỗ duy nhất",
            "Hãy đặt danh sách các header và key chứa secret trong module báo cáo và gọi nó từ mọi nơi ghi output của bài kiểm thử (báo cáo, `repr` của wrapper API, log debug). Một câu lệnh print thứ hai bị bỏ quên chính là cách token thường bị lộ."),

        h2("Kiểm chứng"),
        code("bash", `
pytest -q --reruns 2 --junitxml=reports/api.xml
python -m tests.report reports/api.xml        # prints the grouped summary
grep -c "Bearer [^[]" reports/api.xml         # 0: no unredacted token in the artifact`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**Gom nhóm theo URL thô.** `/orders/5112/accept` và `/orders/5140/accept` trông như hai vấn đề. Hãy template hóa path (số và UUID thành `{id}`) và bỏ query string trước khi gom nhóm.",
            "**Chỉ che header.** Token còn đi trong body của response (`access_token`, các object lồng nhau) và trong thông báo lỗi dạng plain text (`Bearer ...`). Hãy kiểm thử việc che trên một body có chứa token.",
            "**Lần chạy lại biến mất.** Một bài kiểm thử đạt ở lần thử thứ hai và được báo cáo là đạt là một bug bạn sẽ gặp lại trên production. Hãy giữ một danh sách flaky và theo dõi nó ngắn dần.",
        ]),

        p("Giờ hãy xây báo cáo. Trình soạn thảo bắt đầu từ `tests/report.py` với các khối chính bị thiếu, mỗi khối được đánh dấu bằng một dòng `# [ ]`: bấm vào một mảnh để điền một dòng, hoặc kéo nó vào dòng đó. Một số mảnh cố tình sai. Chạy code đưa cho nó kết quả của những lần chạy CI trông như thật: một bug đằng sau ba lần thất bại, một token bị lộ, một bài kiểm thử flaky và hai nguyên nhân cùng lúc."),
        challenge("chal_coding_pat_182"),
    ],
});
