// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, numbered, code, callout, image, challenge }) => ({
    title: "Đo lường truy xuất: recall@k & MRR",
    description:
        "Một thay đổi kích thước chunk \"có vẻ tốt hơn\" trong một buổi demo và lặng lẽ làm hỏng một phần năm số câu trả lời về hoàn tiền. Bạn sẽ học cách dựng một golden set, tính đúng recall@k, MRR và hit rate, và chỉ cho mọi thay đổi về truy xuất đi qua dựa trên con số thay vì ấn tượng.",

    scenario: {
        role: "Kỹ sư backend trong team trợ lý hỗ trợ",
        problem:
            "Hai tuần trước team đã tăng kích thước chunk từ 200 lên 600 từ: năm câu hỏi demo trông tốt hơn, và nó được đưa lên production. Từ đó, lượt không thích ở các câu trả lời về hoàn tiền và thanh toán tăng từ 9% lên 21%. Không ai nói được kích thước chunk có gây ra chuyện đó không, vì không có đánh giá offline. Giờ đã có một script viết vội, nhưng các con số của nó vô lý: recall thay đổi khi k thay đổi dù không có gì mới được truy xuất, và thêm câu hỏi mới vào bộ câu hỏi kiểm thử làm mọi metric giảm.",
    },

    content: [
        h2("1. Sự cố: demo không phải là phép đo"),
        p("Năm câu hỏi chọn bằng tay không phân biệt được một cải thiện 3 điểm với một hồi quy 10 điểm, và người làm ra thay đổi sẽ chọn những câu hỏi mà thay đổi đó xử lý tốt. Truy xuất là phần của RAG dễ đo khách quan nhất, vì nó có đáp án đúng: **các chunk chứa câu trả lời có tới được prompt không?** Hãy đo điều đó, và phần lớn tranh luận về chất lượng trở thành một phép so sánh giữa hai con số."),

        h2("2. Golden set"),
        p("Golden set là một danh sách các câu hỏi thật, mỗi câu được gán nhãn bằng id của các tài liệu (hoặc chunk) trả lời nó:"),
        code("json", `
[
  { "query": "how long do refunds take", "relevant": ["kb-refunds", "kb-payments"] },
  { "query": "sync error E1042",         "relevant": ["kb-e1042"] },
  { "query": "reset 2fa",                "relevant": ["kb-2fa"] }
]`, "golden.json"),
        bullets([
            "**Câu hỏi thật:** lấy mẫu từ log (đã ẩn danh), không phải từ trí tưởng tượng của bạn. Hãy có cả câu ngắn, dài, sai chính tả và đa ngôn ngữ.",
            "**Gán nhãn tài liệu, không phải chunk,** khi chunking là thứ bạn muốn tinh chỉnh - nếu không thì mọi thay đổi về chunking sẽ làm các nhãn mất hiệu lực.",
            "**100-300 câu hỏi** làm các khác biệt vài điểm hiện ra; hãy tiếp tục mở rộng bộ này với mỗi báo cáo lỗi.",
            "**Câu hỏi chưa gán nhãn** (chưa có tài liệu liên quan) được giữ lại cho sau này nhưng loại khỏi các metric, nếu không chúng âm thầm nhận điểm 0.",
        ]),

        h2("3. Các metric"),
        p("Chạy retriever cho mọi câu hỏi, giữ các id đã xếp hạng mà nó trả về, và nhìn vào **top-k** - k kết quả đầu tiên, đúng như được trả về, vì đó là thứ prompt sẽ chứa:"),
        image("retrieval-metrics", {
            alt: "Truy vấn 'how long do refunds take' với các tài liệu liên quan kb-refunds và kb-payments. Retriever trả về kb-billing, kb-refunds, kb-plans, kb-payments. Ở k = 3, top-k chứa kb-refunds ở hạng 2: recall@3 = 1/2, reciprocal rank = 1/2, hit = 1. kb-payments ở hạng 4 nằm ngoài top-k và không nhận được gì.",
            caption: "Mọi thứ dưới hạng k đều vô hình với model, nên cũng vô hình với các metric.",
        }),
        bullets([
            "**recall@k** = số tài liệu liên quan tìm thấy trong top-k / số tài liệu liên quan. \"Chúng ta đã lấy được thứ câu trả lời cần chưa?\" Một id liên quan được tính một lần, kể cả khi retriever trả về nó hai lần.",
            "**MRR@k** (mean reciprocal rank) = trung bình của 1 / hạng của tài liệu liên quan đầu tiên trong top-k, 0 nếu không có. \"Kết quả hữu ích đầu tiên nằm cao đến đâu?\" - nó quan trọng vì model đọc phần đầu của ngữ cảnh tốt nhất.",
            "**hit rate@k** = tỷ lệ câu hỏi có ít nhất một tài liệu liên quan trong top-k. Con số dễ giải thích nhất cho người không phải kỹ sư.",
            "**Chỉ lấy trung bình trên các câu hỏi đã gán nhãn,** và báo cáo đó là bao nhiêu câu hỏi.",
        ]),
        callout("warning", "Recall không phải là precision",
            "Chia số tìm thấy cho k cho ra precision@k, một metric khác: nó giảm khi bạn tăng k dù không có gì mới được tìm thấy. Với RAG, recall@k là thứ cần theo dõi - một dữ kiện bị thiếu thì không thể được sinh ra, còn một chunk thừa chủ yếu chỉ tốn token."),
        p("Script của team tính cả ba - nhưng tính sai. Hãy sửa nó trước khi tin bất kỳ phép so sánh nào:"),
        challenge("chal_fix_py_rag_321", "Kiểm tra bằng tay từng metric trên ca kiểm thử mẫu đầu tiên: những id nào nằm trong top 3, có bao nhiêu id liên quan, và id liên quan đầu tiên xuất hiện ở hạng nào? Rồi xem vòng lặp chia cho cái gì, MRR quét danh sách nào, và những truy vấn nào được đếm trong n."),

        h2("4. Chặn thay đổi dựa trên con số"),
        numbered([
            "**Đóng băng golden set** cho một lần so sánh: cùng câu hỏi, cùng nhãn, cùng k.",
            "**Chạy baseline và ứng viên** (kích thước chunk cũ so với mới, BM25 so với hybrid, k1 = 1,2 so với 1,5) và tính các metric cho cả hai.",
            "**Xem khác biệt theo từng câu hỏi,** không chỉ các giá trị trung bình: những câu hỏi nào mất tài liệu liên quan của mình? Đó là danh sách hồi quy bạn cần đọc.",
            "**Đặt một quy tắc** trong CI hoặc trong checklist release - ví dụ \"recall@5 không được giảm quá 1 điểm, MRR@5 không quá 2\" - và ghi lại các con số cùng với thay đổi.",
        ]),
        code("python", `
baseline = evaluate(run(retriever_v1, golden), k=5)
candidate = evaluate(run(retriever_v2, golden), k=5)
assert candidate["recall_at_k"] >= baseline["recall_at_k"] - 0.01, (baseline, candidate)`, "eval_gate.py"),
        callout("info", "Sau đó hãy đánh giá câu trả lời",
            "Các metric truy xuất cho bạn biết ngữ cảnh đúng có tới nơi không. Còn model có dùng nó không - độ trung thực (faithfulness), trích dẫn đúng, từ chối khi ngữ cảnh không có câu trả lời - thì cần đánh giá ở mức câu trả lời (con người review hoặc một judge LLM có rubric), dựng trên cùng golden set đó."),

        h2("5. Lỗi thường gặp"),
        bullets([
            "**Precision được trình bày như recall:** chia cho k.",
            "**Nhìn quá top-k:** một tài liệu ở hạng 20 nhận điểm MRR@5 mà trên production nó không bao giờ có.",
            "**Bản trùng lặp bị đếm hai lần:** một retriever lặp lại một tài liệu trông tốt hơn một retriever không lặp.",
            "**Câu hỏi chưa gán nhãn bị tính là 0:** mọi metric giảm khi golden set lớn lên.",
            "**Đánh giá trên chính các câu hỏi demo** đã dẫn tới thay đổi.",
            "**Thay đổi nhãn và code trong cùng một lần so sánh.**",
        ]),

        h2("6. Checklist"),
        bullets([
            "Có một golden set gồm các câu hỏi thật đã gán nhãn, và nó lớn lên với mỗi thất bại được báo cáo.",
            "recall@k, MRR@k và hit rate@k được tính trên top-k đúng như được trả về, chỉ trên các câu hỏi đã gán nhãn.",
            "Mọi thay đổi về truy xuất (chunking, tham số BM25, trọng số hợp nhất, k) được so sánh với một baseline trước khi đưa lên production.",
            "Các hồi quy theo từng câu hỏi được review, không chỉ các giá trị trung bình.",
            "Đánh giá ở mức câu trả lời dựng trên cùng golden set đó.",
        ]),
    ],
});
