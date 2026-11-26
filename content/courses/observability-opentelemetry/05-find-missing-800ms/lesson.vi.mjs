// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Tìm 800 ms bị thiếu: một trace có khoảng trống",
    description:
        "Tình huống của khóa học. POST /submissions mất 1.240 ms, nhưng các span con của nó cộng lại chỉ khoảng 440 ms và trace có một khoảng trống 800 ms ngay sau lần tra cache. Hãy xử lý nó như kỹ sư trực: đọc trace, log, code và metric của chính Collector, thấy rằng thời gian không mất mà được ghi vào một trace khác, loại trừ khả năng span bị rơi và lệch đồng hồ, sửa callback làm mất context, tính self time cho đúng, và chứng minh bản sửa bằng cây span.",

    scenario: {
        role: "Lập trình viên backend đang trực, nền tảng học CodeDev",
        problem:
            "Thứ Ba, 14:20. Buổi review độ trễ hằng tuần đánh dấu POST /submissions trên https://api.codedev.test: p95 tăng từ 450 ms lên 1,3 s sau khi bước kiểm tra đạo văn được thêm vào luồng nộp bài thứ Năm tuần trước. Team mở một trace chậm để xem thời gian trôi vào đâu, và thấy các span con chỉ phủ khoảng một phần ba request. Giao diện trace báo 800 ms \"self time\" trên root span, một span mà code của chính nó gần như không làm gì. Có người nói chắc Collector đang làm rơi span; người khác nghi ngờ đồng hồ.",
    },

    content: [
        h2("1. Sự cố"),
        p("Đây là tình huống của khóa học. Một trace lẽ ra phải giải thích độ trễ, còn trace này thì không: trong nó có một khoảng trống bằng hai phần ba request. Phản ứng phổ biến nhất là nghi ngờ pipeline tracing. Phương pháp của bài này là coi khoảng trống đó như bằng chứng, và tiếp tục hỏi \"800 ms đó đã đi đâu?\" cho tới khi một mảnh bằng chứng trả lời."),
        p("Với mỗi span, giao diện trace hiện **thời lượng** và **self time** (thời gian riêng) của nó: phần thời lượng không được span con nào phủ. Một root span chỉ gọi những thứ khác nên có self time vài mili giây. Self time lớn có nghĩa là một trong hai điều: code của chính span thực sự đang làm việc (CPU, một lệnh gọi chặn), hoặc một phần việc của nó diễn ra trong một thao tác không có span con trong trace này."),

        h2("2. Bộ bằng chứng"),
        p("Năm mảnh bằng chứng được thu thập trong hai mươi phút đầu. Bài trắc nghiệm bên dưới nhắc tới chúng bằng chữ cái. Mọi mốc thời gian đều từ cùng một request, bài nộp `sub_9f2`, vào thứ Ba lúc 14:03:12."),
        h3("A. Trace chậm"),
        code("text", `
Trace 4bf92f3577b34da6a3ce929d0e0e4736   service submissions-api   host api-7f9c
Span                              Start      End        Duration   Self time
POST /submissions                 0 ms       1,240 ms   1,240 ms   802 ms
  auth.verify                     1 ms       35 ms      34 ms      34 ms
  submissions.validate            35 ms      57 ms      22 ms      22 ms
  cache.get problem:p_42          57 ms      66 ms      9 ms       9 ms
  INSERT submissions              866 ms     1,124 ms   258 ms     258 ms
  send grading                    1,124 ms   1,239 ms   115 ms     115 ms`, "Tracing backend, trace view"),
        h3("B. Một trace thứ hai có cùng submission id"),
        code("text", `
Search: submission.id = sub_9f2

Trace 7d1c09e4b2a54f8e9c3b6a1d0f2e4c58   service submissions-api   host api-7f9c
Span                              Start            Duration   Parent
plagiarism.check                  14:03:12.066     800 ms     (none - root span)
  attributes: submission.id=sub_9f2  plagiarism.verdict=clean

Root spans named plagiarism.check, last 24 h:   18,412
Root spans named POST /submissions, last 24 h:  18,430`, "Tracing backend, search"),
        h3("C. Log của request"),
        code("text", `
14:03:12.000 info  request started             trace_id=4bf92f35... route="POST /submissions" submission_id=sub_9f2
14:03:12.066 info  calling plagiarism service  trace_id=4bf92f35... submission_id=sub_9f2 bytes=1840
14:03:12.866 info  plagiarism verdict          submission_id=sub_9f2 verdict=clean took_ms=800
14:03:13.240 info  request finished            trace_id=4bf92f35... status=202 duration_ms=1240`, "Log store, submission_id = sub_9f2, service submissions-api"),
        h3("D. Code được thêm thứ Năm tuần trước"),
        code("typescript", `
// submissions.service.ts
async create(dto: CreateSubmissionDto, user: User): Promise<{ id: string }> {
  await this.auth.verify(user);
  const id = this.validate(dto);
  const problem = await this.cache.get(\`problem:\${dto.problemId}\`);
  this.logger.info({ submission_id: id, bytes: dto.code.length }, "calling plagiarism service");
  const verdict = await this.checkPlagiarism(id, dto.code);
  await this.repo.insert({ id, userId: user.id, problemId: problem.id, verdict });
  await this.enqueueGrading(id);
  return { id };
}

private checkPlagiarism(submissionId: string, code: string): Promise<string> {
  const startTime = Date.now();
  return new Promise((resolve, reject) => {
    // @codedev/plagiarism-client 1.x: callback API, one connection opened at startup
    this.plagiarism.check({ code }, (err, result) => {
      // the client has no instrumentation: record the call now that we know how long it took
      const span = tracer.startSpan("plagiarism.check", { startTime, attributes: { "submission.id": submissionId } });
      if (err) span.setStatus({ code: SpanStatusCode.ERROR });
      else span.setAttribute("plagiarism.verdict", result.verdict);
      span.end();
      this.logger.info({ submission_id: submissionId, verdict: result?.verdict, took_ms: Date.now() - startTime }, "plagiarism verdict");
      err ? reject(err) : resolve(result.verdict);
    });
  });
}`, "PR #911 \"submissions: check plagiarism before grading\""),
        h3("E. Metric của chính Collector, 14:00-14:10"),
        code("text", `
otelcol_receiver_accepted_spans{receiver="otlp"}        1,284,120
otelcol_receiver_refused_spans{receiver="otlp"}         0
otelcol_exporter_sent_spans{exporter="otlp/traces"}     1,284,120
otelcol_exporter_send_failed_spans{exporter="otlp/traces"}  0
otelcol_exporter_queue_size{exporter="otlp/traces"}     12 (capacity 5,000)`, "Collector internal telemetry (metric names vary between Collector versions)"),

        h2("3. Đọc bằng chứng"),
        p("Mỗi mảnh một dòng, về điều nó **cho thấy**:"),
        bullets([
            "**A**: các con của root phủ 34 + 22 + 9 + 258 + 115 = 438 ms trong 1.240 ms. Chúng không chồng lấn, nên thời gian không được phủ là 802 ms, đúng bằng self time giao diện hiển thị. Gần như toàn bộ là một đoạn liền: từ lúc `cache.get` kết thúc ở 66 ms tới lúc `INSERT submissions` bắt đầu ở 866 ms.",
            "**B**: một span `plagiarism.check` có tồn tại. Nó bắt đầu 66 ms sau request, kéo dài 800 ms, mang cùng submission id, đến từ cùng service và host, và **không có cha**: nó là root của trace riêng của nó. Các số đếm cho thấy đây không phải một request xui xẻo: mỗi bài nộp có một root trace như vậy.",
            "**C**: request gọi dịch vụ kiểm tra đạo văn ở .066 và nhận phán quyết ở .866, 800 ms sau. Dòng được log **bên trong callback** không có `trace_id`: lúc nó được ghi, không có span nào đang hoạt động.",
            "**D**: span được tạo bên trong callback của một client kiểu callback, với `startTime` tường minh. Code sau `await this.checkPlagiarism(...)` chạy như trước.",
            "**E**: Collector không từ chối gì và không gửi thất bại gì; hàng đợi của nó gần như rỗng.",
        ]),

        h2("4. Giả thuyết: thời gian không mất, nó nằm ở một trace khác"),
        p("Đặt A, B và C lên một dòng thời gian và khoảng trống được lấp vừa khít: 66 ms tới 866 ms trong trace A là 14:03:12.066 tới 14:03:12.866 trong trace B và trong log. 800 ms đã được đo và ghi lại; span bị gắn nhầm chỗ."),
        p("Vì sao? `tracer.startSpan` lấy cha của nó từ `context.active()` tại thời điểm nó được gọi, và nó được gọi bên trong callback. Client kiểm tra đạo văn giữ **một kết nối mở lúc khởi động** và gọi các callback từ handler `data` của kết nối đó. Với handler đó, AsyncLocalStorage khôi phục context mà trong đó kết nối được tạo ra: chuỗi boot, nơi không có span nào đang hoạt động. Vì thế span không có cha, SDK cấp cho nó một trace id mới, và dòng log trong cùng callback không có trace id. Mọi bài nộp đều lặp lại điều đó, và nó giải thích 18.412 root trace ở B."),
        p("Vì sao `INSERT submissions` và `send grading` vẫn ở đúng trace? Vì chúng chạy sau `await this.checkPlagiarism(...)`. Phần tiếp nối của một `await` chạy tiếp trong context của hàm async đã await, bất kể code nào đã resolve promise. Chỉ code **bên trong** callback mới chạy trong context của kết nối."),
        h3("Loại trừ những giả thuyết sai nghe hấp dẫn"),
        bullets([
            "**\"Collector đã làm rơi span.\"** E cho thấy không có span bị từ chối, không có span gửi thất bại và hàng đợi gần như rỗng. Dứt khoát hơn nữa, B cho thấy span **đã** được export: nó nằm trong backend, ở một trace khác. Một span bị rơi thì vắng mặt ở mọi nơi; nó không hiện ra thành một root với trace id riêng, vì span cha được quyết định trong tiến trình khi span bắt đầu, không phải bởi Collector.",
            "**\"Lệch đồng hồ giữa các máy.\"** Lệch đồng hồ làm các span ghi trên những host khác nhau xê dịch so với nhau. Mọi span trong A và B, và mọi dòng log trong C, đều đến từ cùng một tiến trình trên `api-7f9c`, đọc từ cùng một đồng hồ. `took_ms=800` và `duration_ms=1240` trong log khớp với các span.",
            "**\"Event loop bị chặn (GC, việc nặng CPU) trong 800 ms.\"** Một loop bị chặn cũng để lại khoảng trống trong A, nhưng sẽ không tạo ra một span trong B có cùng submission id và mốc thời gian, và request không thể log lệnh gọi ở .066 rồi phán quyết ở .866 trong lúc bị chặn.",
        ]),
        callout("info", "Self time lớn là một câu hỏi, không phải một câu trả lời",
            "Self time cho bạn biết nhìn vào đâu, không cho biết chuyện gì đã xảy ra. Ở đây nó chỉ vào một thao tác bị thiếu trong cây. Ở một trace khác, nó có thể chỉ vào việc nặng CPU thật sự trong chính span, và khi đó công cụ tiếp theo là một profiler, không phải pipeline tracing."),

        h2("5. Chọn cách sửa"),
        p("Hãy viết các yêu cầu ra từ bằng chứng trước khi chọn code:"),
        bullets([
            "Lệnh gọi kiểm tra đạo văn xuất hiện như một con của `POST /submissions`, vào đúng thời điểm nó thực sự xảy ra.",
            "Các dòng log ghi trong callback mang trace id của request.",
            "Không có root trace `plagiarism.check` riêng lẻ nào được tạo ra.",
            "Hai bài nộp đồng thời không bao giờ rơi vào trace của nhau.",
        ]),
        p("Các ứng viên, đối chiếu với danh sách:"),
        bullets([
            "**Bind callback vào context đang hoạt động** bằng `context.bind` của OpenTelemetry, tại nơi nó được trao cho `check`. Context được chụp khi `check` được gọi, bên trong request, và được khôi phục khi kết nối gọi lại. Cách này đáp ứng cả bốn yêu cầu với thay đổi một dòng, và sửa luôn log trong callback.",
            "**Bắt đầu span trước lệnh gọi và kết thúc nó trong callback.** `tracer.startActiveSpan(\"plagiarism.check\", { kind: SpanKind.CLIENT }, ...)` bao quanh lệnh gọi lấy cha trong lúc context của request còn hoạt động, và span tồn tại ngay cả khi callback không bao giờ tới (một lần treo hiện ra thành một span chưa kết thúc thay vì không có gì). Hãy kết hợp nó với bind để log trong callback cũng được tương quan.",
            "**Giữ \"request hiện tại\" trong một field của service và dùng nó trong callback.** Service của NestJS là singleton: request thứ hai ghi đè field đó và span của request thứ nhất nhập vào trace của request thứ hai. Không đạt yêu cầu 4.",
            "**Tìm trong backend theo submission id và để nguyên code.** Cách này tìm ra trace B bằng tay, một lần. Nó không đáp ứng yêu cầu nào, và mọi bảng phân tích độ trễ và cảnh báo dựa trên trace vẫn sai.",
            "**Nâng cấp lên một client giữ được context.** Các thư viện dùng `AsyncResource` để phân phát callback, hoặc có API promise, tránh được vấn đề này. Một bước tiếp theo tốt, nhưng hãy kiểm tra lời khẳng định đó bằng một bài kiểm thử; đừng mặc định là đúng.",
        ]),

        challenge("chal_quiz_otl_221"),

        h2("6. Thử thách: sửa trace và self time của nó"),
        p("Thử thách sửa lỗi tái hiện sự cố trong một file. Khác với bài trước, context store ở đây **là** một AsyncLocalStorage, với `context.active()`, `context.with()` và `context.bind()` giống OpenTelemetry: `await` và promise tự mang context, đúng như trên production. Client kiểm tra đạo văn là cùng loại thư viện như ở D: một kết nối, và các response của nó được phân phát từ code chạy bên ngoài mọi request."),
        bullets([
            "**Handler** chạy các bước từ input của bài kiểm thử: các span với I/O giả trên một đồng hồ giả, các nhóm span trong `Promise.all`, một bước không được await, và bước kiểm tra đạo văn.",
            "**Báo cáo trace** in mọi trace thành một cây: tên, `[start..end]` và self time. Hiện nó có một bug thứ hai: self time là thời lượng trừ đi **tổng** các con, điều này sai ngay khi các con chạy song song (thậm chí có thể âm) hoặc sống lâu hơn cha của chúng.",
            "**Việc của bạn:** làm cho span kiểm tra đạo văn thành con của request đã thực hiện lệnh gọi, và tính self time là phần của span không được con nào phủ, đếm các con chồng lấn một lần và bỏ qua phần của một con nằm ngoài cha của nó.",
        ]),
        p("Hãy chạy code khởi đầu trước: output của nó có khoảng trống, root `plagiarism.check` mồ côi và self time 800 ms trên root, cùng bằng chứng như A và B."),
        challenge("chal_coding_otl_222"),

        h2("7. Cách kiểm chứng bản sửa"),
        bullets([
            "**Một bài kiểm thử hồi quy trên cây span.** Với in-memory exporter, chạy một bài nộp và assert rằng `plagiarism.check` có trace id của `POST /submissions` và có root span làm cha. Chạy hai bài nộp đồng thời với độ trễ khác nhau và assert mỗi lần kiểm tra nằm dưới request của chính nó.",
            "**Một trace mới sau lần deploy.** Span kiểm tra đạo văn là một con từ khoảng 66 ms tới 866 ms, các con giờ phủ hết request, và self time của root giảm từ khoảng 800 ms xuống vài mili giây.",
            "**Số span mồ côi.** Số root span mới có tên `plagiarism.check` giảm về không với các request do phiên bản mới phục vụ, trong khi số `POST /submissions` giữ nguyên.",
            "**Log.** Các dòng `plagiarism verdict` mang `trace_id` của request.",
            "**Câu hỏi về độ trễ mà bạn xuất phát.** Khi span đã ở đúng chỗ, phần hồi quy p95 giờ được quy cho lệnh gọi kiểm tra đạo văn. Đó là một quyết định riêng (một timeout, một cache phán quyết, chạy bước kiểm tra trong worker thay vì trong request), và giờ bạn có bằng chứng để đưa ra nó.",
        ]),

        h2("8. Lỗi thường gặp trong một sự cố thiếu thời gian"),
        bullets([
            "**Đổ lỗi cho pipeline trước tiên.** Cách nhận ra: chưa ai tìm thao tác bị thiếu theo một attribute (submission id, khoảng thời gian) trước khi nâng các giới hạn của Collector. Span bị rơi để lại các con thiếu cha; chúng không tạo ra root trace mới.",
            "**Đọc self time thành \"code của chính root chậm\".** Cách nhận ra: một span mà code chỉ await các lệnh gọi khác lại có hàng trăm mili giây self time. Hãy tìm một thao tác không có span con.",
            "**Cộng thời lượng các con.** Các con chạy song song làm tổng lớn hơn cha, và self time thành âm. Cách nhận ra: self time âm hoặc bằng không trên một span có các con chạy trong `Promise.all`.",
            "**Sửa context bằng state dùng chung.** Một field singleton hay biến module giữ \"request hiện tại\" chạy được trong một bài kiểm thử có một request. Cách nhận ra: span từ hai bài nộp trong một trace khi có tải.",
            "**Bọc mọi dòng sau await bằng context.bind.** Cách nhận ra: A đã cho thấy các span đó ở đúng trace. Hãy bind callback làm mất context, không phải code chưa từng mất nó.",
        ]),

        h2("9. Tóm tắt"),
        numbered([
            "Một khoảng trống trong trace cộng với self time lớn nghĩa là \"ở đây có một thao tác không có span con\". Hãy tìm nó theo attribute và thời gian trước khi đổ lỗi cho Collector hay đồng hồ.",
            "Một span tạo trong callback mà một thư viện gọi từ kết nối của chính nó sẽ lấy context của kết nối đó: không có context nào, nên nó thành một root trace mới. Hãy bind callback (hoặc bắt đầu span trước lệnh gọi) để nó lấy context của request.",
            "Self time là thời lượng của span trừ đi phần hợp của các con, được cắt theo span. Kiểm chứng bản sửa bằng cây span, số span mồ côi và tương quan log.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "OpenTelemetry: Context propagation - https://opentelemetry.io/docs/concepts/context-propagation/",
            "OpenTelemetry concepts: Signals, traces and spans - https://opentelemetry.io/docs/concepts/signals/",
            "OpenTelemetry JS: context API and context managers (context.with, context.bind) - opentelemetry.io/docs/languages/js/context/",
            "OpenTelemetry Collector: internal telemetry - opentelemetry.io/docs/collector/internal-telemetry/",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm): viết dòng thời gian của sự cố",
            "Viết dòng thời gian của sự cố này như bạn sẽ đăng lên kênh sự cố: khi nào bước kiểm tra đạo văn được đưa lên production, khi nào phần hồi quy p95 được nhận ra, các giả thuyết đầu tiên (sai) và bằng chứng loại trừ từng cái (E cho Collector, một host duy nhất cho lệch đồng hồ), thời điểm trace B được tìm ra theo submission id, nguyên nhân gốc trong một câu, bản sửa và thời điểm deploy nó, và các phép kiểm tra đã xác nhận nó (một trace mới, số span mồ côi, tương quan log). Kết thúc bằng hai việc tiếp theo: một bài kiểm thử hồi quy trên cây span, và một quyết định về chính 800 ms đó."),
    ],
});
