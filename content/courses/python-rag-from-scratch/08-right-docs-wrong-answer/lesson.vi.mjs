// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Đúng tài liệu, sai câu trả lời? Truy xuất hay sinh câu trả lời",
    description:
        "Trợ lý bảo một khách hàng dùng gói năm rằng hoàn tiền mất 30 ngày; chính sách ghi 14. Truy xuất tìm đúng chunk và recall@5 không nhúc nhích, vậy mà câu trả lời sai và bước kiểm tra trích dẫn bảo mọi thứ đều ổn. Bạn sẽ lần theo bằng chứng qua từng giai đoạn - được truy xuất, được đóng gói, được trả lời - để tìm nơi chunk đúng bị mất, sửa packer, và sửa bước kiểm tra trích dẫn đã che giấu nó.",

    scenario: {
        role: "Kỹ sư backend trong team trợ lý hỗ trợ, đang trực sự cố",
        problem:
            "Thứ Năm, 10:20. Một trưởng nhóm hỗ trợ chuyển lên một ticket: một khách hàng dùng gói năm được trả lời \"The refund arrives within 30 days\" (tiền hoàn sẽ tới trong vòng 30 ngày) và đã khiếu nại vì trang chính sách ghi 14. Từ thứ Hai, nhân viên hỗ trợ đánh giá 69% số câu trả lời về hoàn tiền và thanh toán được lấy mẫu là đúng, giảm từ 88%. Trong kênh sự cố, phản hồi đầu tiên là \"truy xuất lại hỏng rồi, tăng k lên đi\". Dashboard truy xuất thì nói khác: recall@5 là 0,94, đúng bằng tuần trước. Bước kiểm tra trích dẫn tự động cho đạt 99% số câu, cao hơn bao giờ hết.",
    },

    content: [
        h2("1. Sự cố"),
        p("Đây là bài tình huống của khóa học: một kiểu thất bại có thật, với những bằng chứng bạn sẽ có khi trực sự cố. Một câu trả lời RAG đi qua ba giai đoạn, và mỗi giai đoạn đều có thể đánh mất dữ kiện người dùng cần:"),
        code("text", `
question -> RETRIEVE (top-k chunks) -> PACK (prompt under a token budget) -> GENERATE (answer + citations)
            lessons 2.1-2.3                lesson 3.1                         this lesson's check`, "pipeline.txt"),
        p("\"Câu trả lời sai\" chỉ nói rằng dữ kiện đã không sống sót qua cả ba. Trước khi ai đó thay đổi k, kích thước chunk hay model, việc đầu tiên là tìm **giai đoạn đầu tiên mà chunk đúng bị mất**. Mỗi giai đoạn để lại một dấu vết bạn đọc được; mục tiêu của bài này là đọc chúng theo thứ tự."),

        h2("2. Bộ bằng chứng"),
        p("Năm bằng chứng đã được thu thập cho câu hỏi bị chuyển lên. Bài trắc nghiệm nhắc tới chúng bằng chữ cái."),
        h3("A. Truy xuất (hybrid search với RRF, bài 2.2)"),
        code("text", `
query: "how long does a refund take on an annual plan?"
rank  chunk                 rrf     cost (tokens)
1     kb-refunds#1          0.0325  13
2     kb-refunds-annual#1   0.0323  35
3     kb-cancel#2           0.0315  11
4     kb-credit#1           0.0161   9
5     blog-pricing#3        0.0156  41

golden-set label for this question: relevant = [kb-refunds-annual]`, "retrieval log"),
        p("Toàn văn của chunk hạng 2, lấy từ index:"),
        code("text", `
kb-refunds-annual#1: Annual plans are refunded pro rata for the unused months, minus any discount
that was applied at checkout. Refunds for annual plans are paid within 14 days of cancellation.`, "index"),
        h3("B. Ngữ cảnh đã đóng gói mà model nhận được"),
        code("text", `
[1] Store credit is issued instantly.
[2] Cancel any time from Settings > Billing.
[3] Refunds are processed within 30 days of the request.
[4] Annual plans are refunded pro rata for the unused months, minus any discount`, "prompt log, <context> block, budget 50 tokens"),
        h3("C. Log của packer"),
        code("text", `
pack_context budget=50 strategy=fill (release 2026.10.20)
packed  kb-credit#1           9        as [1]
packed  kb-cancel#2          11        as [2]
packed  kb-refunds#1         13        as [3]
cut     kb-refunds-annual#1  35 -> 17  as [4]
total   50/50`, "packer debug log"),
        h3("D. Câu trả lời và bước kiểm tra trích dẫn tự động"),
        code("text", `
Annual plans are refunded pro rata for the unused months [4]. The refund arrives within 30 days [4].

citation check: 2/2 sentences supported`, "answer log"),
        h3("E. Đánh giá, trước và sau release"),
        code("text", `
                          2026.10.13   2026.10.20
recall@5 (212 questions)    0.94         0.94
MRR@5                       0.81         0.81
citation check pass rate    0.97         0.99
agent review: correct       0.88         0.69     (120 sampled refund and billing answers)`, "weekly eval report"),

        h2("3. Đọc bằng chứng: đi dọc pipeline"),
        p("Hỏi một câu cho mỗi giai đoạn, theo thứ tự của pipeline, và trả lời nó từ bằng chứng - không phải từ điều team mong đợi:"),
        numbered([
            "**Được truy xuất chưa?** Có chunk liên quan nào trong top-k không? Nếu không, đó là thất bại ở truy xuất: tinh chỉnh chunking, BM25, bước hợp nhất hoặc embedding (bài 1.1-2.3) và đo bằng recall@k (bài 3.2). Ở đây A nói có, ở hạng 2.",
            "**Được đóng gói nguyên vẹn chưa, và ở đâu?** Chunk đó có trong prompt, đầy đủ, và gần đầu không? Nếu nó được truy xuất nhưng bị bỏ, bị cắt hay bị vùi, đó là thất bại ở đóng gói - và recall@k không thấy được, vì recall được đo trên output của retriever, trước khi đóng gói.",
            "**Được trả lời từ ngữ cảnh chưa?** Mọi khẳng định có đến từ nguồn mà nó trích dẫn không? Nếu model có dữ kiện mà vẫn trả lời sai, hoặc trích dẫn một nguồn không nói điều nó khẳng định, đó là thất bại ở bước sinh: prompt, model hoặc các phép kiểm tra output.",
        ]),
        p("Chunk bị mất ở giai đoạn nào thì bản sửa nằm ở giai đoạn đó. Sửa một giai đoạn sau là che triệu chứng; sửa một giai đoạn trước là thay đổi thứ đang chạy tốt. Đó là lý do \"tăng k\" là phản xạ sai ở đây: E cho thấy recall không đổi từ lúc release, và A cho thấy chunk đúng đã được truy xuất rồi."),
        callout("info", "Khi chiếc thang này chưa đủ",
            "Nếu chunk liên quan nằm trong prompt, nguyên vẹn và ở đầu, mà câu trả lời vẫn mâu thuẫn với nó, nguyên nhân là bước sinh - nhưng hãy kiểm tra cả nhãn nữa. Nhãn của golden set cũ đi khi chính sách thay đổi; một câu trả lời \"sai\" mà khớp với trang chính sách mới hơn là vấn đề gán nhãn, không phải vấn đề của model."),
        challenge("chal_quiz_py_rag_331"),

        h2("4. Giả thuyết: packer đã làm mất chunk"),
        p("Ghép các bằng chứng lại và một giai đoạn nổi bật lên. Bản release ngày 2026.10.20 chỉ thay đổi packer, với tiêu đề PR \"pack more chunks, waste no budget\":"),
        code("text", `
 def pack_context(chunks, budget, max_per_source):
     ...
-    for chunk in chunks:                                  # rank order
+    for chunk in sorted(chunks, key=cost):                # cheapest first: more chunks fit
         ...
         if tokens + cost > budget:
-            continue                                      # skip, a later one may fit
+            lines.append(cut_to(line, budget - tokens))   # fill the budget, waste nothing
+            break`, "PR #611 \"pack more chunks, waste no budget\""),
        p("Giả thuyết này giải thích mọi bằng chứng: các chunk rẻ nhất đi trước (C), chunk tốt nhất cho câu hỏi trở thành dòng cuối và bị cắt sau \"minus any discount\" (B), nên con số 14 ngày không bao giờ tới được model. Model trả lời bằng con số gần nhất nó có - 30 ngày của chính sách chung ở [3] - và gắn [4] vào (D). Recall không nhúc nhích vì truy xuất không thay đổi (E). Số chunk trung bình mỗi prompt tăng lên, đúng như PR muốn, còn chất lượng câu trả lời thì giảm."),
        h3("Loại trừ những giả thuyết sai mà hấp dẫn"),
        bullets([
            "**\"Truy xuất bị hồi quy.\"** A có chunk liên quan ở hạng 2; E cho thấy recall@5 và MRR@5 giống hệt nhau trước và sau. Không có gì ở retriever thay đổi.",
            "**\"Model bị ảo giác.\"** Đúng một phần - model quả đã gắn trích dẫn vào một khẳng định mà nguồn của nó không nêu - nhưng nó không thể trích một câu nó chưa bao giờ nhận được. Đổi model thì con số 14 ngày vẫn nằm ngoài prompt.",
            "**\"Câu trả lời đúng, khách hàng đọc nhầm.\"** Chính sách ghi 14 ngày; câu trả lời nói 30. Phần review của nhân viên hỗ trợ ở E xác nhận đây không phải chỉ một ticket.",
        ]),
        p("Và còn một bằng chứng cần lời giải thích riêng: vì sao bước kiểm tra trích dẫn lại cho đạt một câu trích dẫn [4] cho một con số mà [4] không chứa - và vì sao tỷ lệ đạt của nó lại **tăng**? Hãy giữ câu hỏi đó; mục 6 trả lời nó."),

        h2("5. Bản sửa: theo thứ tự hạng, bỏ qua, không bao giờ cắt"),
        p("Quay về các quy tắc ở bài 3.1: đóng gói theo thứ tự hạng, bỏ qua chunk không vừa, không bao giờ cắt chunk. Thứ tự của retriever là ước lượng tốt nhất về độ hữu ích mà bạn có; sắp xếp lại theo kích thước là tối ưu sai thứ. Và một chunk bị cắt ở ranh giới token còn tệ hơn không có chunk nào: nó trông như một nguồn, chiếm một số trích dẫn, và có thể kết thúc ngay giữa chính câu quan trọng."),
        p("Kiểm tra bản sửa trên sự cố trước khi bạn viết bất kỳ dòng code nào: theo thứ tự hạng, kb-refunds#1 tốn 13 và kb-refunds-annual#1 tốn 35. 13 + 35 = 48, nằm trong cùng ngân sách 50 token, nên cả hai đều vừa, nguyên vẹn. Nếu bạn thật sự cần dùng phần ngân sách còn thừa, hãy thêm **các câu trọn vẹn** của một chunk bị bỏ qua và đánh dấu trong trích dẫn rằng đó chỉ là trích một phần; và nếu một chunk then chốt thường xuyên không vừa, hãy tách nó lúc đánh index (bài 1.1), nơi bạn kiểm soát các ranh giới."),
        code("python", `
CHUNKS = [  # rank order, as in evidence A
    {"id": "kb-refunds#1", "source": "kb-refunds",
     "text": "Refunds are processed within 30 days of the request."},
    {"id": "kb-refunds-annual#1", "source": "kb-refunds-annual",
     "text": "Annual plans are refunded pro rata for the unused months, minus any discount that "
             "was applied at checkout. Refunds for annual plans are paid within 14 days of cancellation."},
    {"id": "kb-cancel#2", "source": "kb-cancel", "text": "Cancel any time from Settings > Billing."},
    {"id": "kb-credit#1", "source": "kb-credit", "text": "Store credit is issued instantly."},
]


def test_best_chunk_is_packed_whole_and_in_rank_order():
    packed = pack_context(CHUNKS, budget=50, max_per_source=2)     # lesson 3.1
    assert packed["used"] == ["kb-refunds#1", "kb-refunds-annual#1"]
    assert "within 14 days of cancellation." in packed["context"]
    assert all(line.rstrip().endswith((".", "!", "?")) for line in packed["context"].splitlines())`, "test_packer.py"),
        p("Assertion cuối cùng là chốt chặn rẻ cho cả lớp bug này: mọi dòng được đóng gói kết thúc ở nơi một câu kết thúc."),

        h2("6. Kiểm chứng - và sửa bước kiểm tra đã che giấu nó"),
        p("\"Câu hỏi của ticket giờ được trả lời đúng\" là một điểm dữ liệu. Hãy kiểm chứng ở mức mà sự cố đã xảy ra:"),
        bullets([
            "**Thêm một metric đóng gói cạnh recall@k.** Với mỗi câu hỏi trong golden set: có chunk liên quan nào trong ngữ cảnh đã đóng gói, nguyên vẹn không? Gọi nó là context recall. Recall@5 đứng ở 0,94 suốt sự cố; con số này thì lẽ ra đã giảm ngay trong ngày release.",
            "**Chạy lại phần review ở mức câu trả lời** trên cùng 120 câu hỏi được lấy mẫu; tỷ lệ đúng phải quay về mức trước release.",
            "**Phát lại câu hỏi bị chuyển lên** và đọc lại B và D: [2] phải là chunk đầy đủ về gói năm, và câu trả lời phải nói 14 ngày và trích dẫn nó.",
        ]),
        p("Rồi tới bước kiểm tra trích dẫn. Nó tồn tại để bắt đúng trường hợp D: một khẳng định gắn với một nguồn không nói điều đó. Nó đã báo 2/2. Lý do nằm ở E: tỷ lệ đạt của nó tăng từ 0,97 lên 0,99 trong khi câu trả lời tệ đi. Một chốt chặn có con số đẹp lên trong khi chất lượng giảm thì không đo thứ bạn nghĩ. Đọc code của nó cho thấy ba vấn đề: nó tìm mỗi con số trong **toàn bộ ngữ cảnh** thay vì trong nguồn được trích dẫn, nó so sánh con số như chuỗi con (\"3\" được tìm thấy bên trong \"30\"), và nó chỉ giữ một dòng cho mỗi nguồn, dù bài 3.1 cho hai chunk của một nguồn cùng một số trích dẫn."),
        challenge("chal_fix_py_rag_332"),
        callout("tip", "Phép kiểm tra từ vựng là mức sàn, không phải thẩm phán",
            "So sánh các con số giữa một khẳng định và nguồn nó trích dẫn bắt được những câu trả lời sai đắt giá nhất - số ngày, giá, giới hạn, mã lỗi - trong vài micro giây, và không ai thuyết phục nó đổi kết quả được. Nó không phán xét được cách diễn đạt lại hay lập luận; với những thứ đó, hãy thêm một judge LLM hoặc con người review trên một mẫu, dựng trên cùng golden set. Chạy phép kiểm tra rẻ trên mọi câu trả lời và phép kiểm tra đắt trên một mẫu."),

        h2("7. Lỗi thường gặp khi câu trả lời sai"),
        bullets([
            "**Bắt đầu từ retriever.** Cách nhận ra: bản sửa đầu tiên được đề xuất thay đổi k, kích thước chunk hoặc trọng số hợp nhất trước khi ai đó kiểm tra xem chunk liên quan đã được truy xuất chưa.",
            "**Đọc output của retriever thay vì prompt.** Cách nhận ra: cuộc điều tra trích chunk từ index, không phải ngữ cảnh đã đóng gói mà model nhận được. Hãy log chính xác ngữ cảnh cùng với mọi câu trả lời.",
            "**Tin vào metric truy xuất cho một vấn đề end-to-end.** Cách nhận ra: recall@k đi ngang trong khi chất lượng câu trả lời giảm. Hãy đo từng giai đoạn: recall@k, context recall, mức hỗ trợ của trích dẫn, độ đúng của câu trả lời.",
            "**Cắt chunk để lấp đầy ngân sách.** Cách nhận ra: các dòng được đóng gói không kết thúc ở ranh giới câu, hoặc một chunk bị cắt chiếm một số trích dẫn.",
            "**Chốt chặn kiểm tra toàn bộ ngữ cảnh.** Cách nhận ra: tỷ lệ đạt của bước kiểm tra trích dẫn tăng khi chất lượng giảm. Hãy kiểm tra mỗi khẳng định với nguồn nó trích dẫn, và chỉ nguồn đó.",
        ]),

        h2("8. Tóm tắt"),
        numbered([
            "Đi dọc pipeline theo thứ tự - được truy xuất, được đóng gói nguyên vẹn, được trả lời từ nguồn được trích dẫn - và sửa giai đoạn đầu tiên mà chunk đúng bị mất.",
            "recall@k được đo trước khi đóng gói; một packer sắp xếp lại, bỏ hay cắt chunk sẽ làm hỏng câu trả lời trong khi recall không đổi. Hãy đo cả context recall và độ đúng của câu trả lời.",
            "Một bước kiểm tra trích dẫn phải so sánh mỗi khẳng định với nguồn nó trích dẫn, so nguyên cả con số; một bước tìm trong toàn bộ ngữ cảnh sẽ cho đạt chính câu trả lời sai mà nó được xây để bắt.",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm): viết báo cáo sự cố",
            "Viết báo cáo sự cố như bạn sẽ đăng trong kênh sự cố, tối đa mười hai dòng: khách hàng đã thấy gì, tác động (tỷ lệ câu trả lời về hoàn tiền và thanh toán bị ảnh hưởng, từ khi nào), giai đoạn mà chunk đúng bị mất và vì sao, vì sao recall@5 và bước kiểm tra trích dẫn không cảnh báo, bản sửa và cách nó được kiểm chứng, và hai việc tiếp theo sẽ bắt được sự cố kế tiếp sớm hơn (ví dụ context recall trong eval hằng tuần và một assertion về ranh giới câu trong các bài kiểm thử của packer). Mỗi khẳng định nên chỉ vào một bằng chứng, từ A đến E."),
    ],
});
