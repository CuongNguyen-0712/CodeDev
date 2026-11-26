// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, numbered, code, callout, image, challenge }) => ({
    title: "Hybrid search với Reciprocal Rank Fusion",
    description:
        "Vector search không tìm được \"error E1042\"; BM25 không tìm được \"I can't sign in\" khi bài viết ghi \"login failure\". Bạn sẽ học vì sao cộng điểm thô từ hai retriever thì thất bại, và hợp nhất các bảng xếp hạng của chúng bằng Reciprocal Rank Fusion có trọng số.",

    scenario: {
        role: "Kỹ sư backend trong team trợ lý hỗ trợ",
        problem:
            "Team đã chuyển trợ lý từ BM25 sang embedding và các câu hỏi được diễn đạt lại tốt lên nhiều. Các câu hỏi cần khớp chính xác thì tệ đi: \"sync error E1042\" giờ trả về ba bài viết chung chung về sync, và trang mô tả E1042 xếp thứ 14 - model embedding coi mã lỗi đó là nhiễu. Bản sửa đầu tiên cộng hai điểm lại với nhau, cosine similarity (0 đến 1) cộng BM25 (0 đến khoảng 25). Với mọi truy vấn chứa một từ phổ biến, giờ một mình BM25 quyết định thứ tự.",
    },

    content: [
        h2("1. Sự cố: hai retriever, hai điểm mù"),
        p("Truy xuất theo từ khóa và theo vector thất bại theo hai cách ngược nhau:"),
        bullets([
            "**BM25** khớp token. Nó tìm đúng `E1042`, `SAML`, `v2.3.1` và tên sản phẩm, nhưng \"can't sign in\" không khớp một bài viết có tiêu đề \"Login failures\".",
            "**Embedding** khớp ý nghĩa. Cách diễn đạt khác và ngôn ngữ khác đều được, nhưng các định danh hiếm bị nhòe thành bất cứ thứ gì model đã học về những chuỗi trông giống vậy.",
        ]),
        p("Chạy cả hai và hợp nhất kết quả - **hybrid search** - lấy lại phần lớn những gì từng cái bỏ sót. Phần khó là bước hợp nhất. Điểm từ các retriever khác nhau nằm trên các thang đo khác nhau: cosine similarity nằm giữa -1 và 1 và dồn về gần đỉnh, BM25 không bị chặn và phụ thuộc vào truy vấn. Cộng chúng lại là để thang đo lớn hơn thắng; chuẩn hóa mỗi danh sách về 0-1 giúp được một chút, nhưng một giá trị ngoại lai vẫn ép dẹp mọi thứ còn lại."),

        h2("2. Reciprocal Rank Fusion"),
        p("Reciprocal Rank Fusion (RRF) bỏ qua điểm và chỉ dùng **vị trí**. Một tài liệu ở hạng r trong một danh sách nhận `1 / (k + r)`; điểm hợp nhất của nó là tổng trên mọi danh sách chứa nó:"),
        code("text", `
score(d) = Σ over rankings i that contain d of  w_i / (k + rank_i(d))      k = 60, rank starts at 1`, "rrf.txt"),
        image("rrf-fusion", {
            alt: "BM25 xếp hạng kb-e1042, kb-errors, blog-launch. Vector search xếp hạng kb-sync, kb-errors, kb-e1042. RRF với k = 60 cho kb-e1042 1/61 + 1/63 = 0,032266, kb-errors 1/62 + 1/62 = 0,032258, kb-sync 1/61 = 0,016393 và blog-launch 1/63 = 0,015873, nên các tài liệu mà cả hai retriever tìm thấy đứng đầu.",
            caption: "Tài liệu mà cả hai retriever tìm thấy nổi lên đầu; một vị trí thứ nhất trong chỉ một danh sách đáng giá khoảng một nửa.",
        }),
        bullets([
            "**k làm mượt đường cong.** Với k = 60, khác biệt giữa hạng 1 và hạng 2 là nhỏ (1/61 so với 1/62), nên sự đồng thuận giữa các retriever quan trọng hơn việc thắng ở một trong số chúng. Một k nhỏ (chẳng hạn 1) thưởng cho đầu mỗi danh sách mạnh hơn nhiều.",
            "**Tài liệu vắng mặt không nhận được gì** từ một danh sách - không có hình phạt, chỉ là không có đóng góp. Hãy truy xuất top 50-100 từ mỗi retriever để \"vắng mặt\" thật sự có nghĩa là \"không liên quan\".",
            "**Trọng số** thể hiện mức tin cậy: `w = 2` cho danh sách từ khóa ở một bộ phận hỗ trợ đầy mã lỗi, hoặc cho danh sách vector trên một trang đa ngôn ngữ. Hãy tinh chỉnh chúng trên eval set của bạn (bài 3.2).",
        ]),

        h2("3. Cài đặt nó"),
        numbered([
            "**Hạng bắt đầu từ 1.** `enumerate(ranking, start=1)` - với hạng bắt đầu từ 0, tài liệu đầu của mỗi danh sách nhận `1/60` thay vì `1/61`, và mọi điểm đều lệch.",
            "**Id lặp lại được tính một lần mỗi danh sách,** ở vị trí đầu tiên (tốt nhất) của nó. Một retriever có bug, hoặc hai chunk của cùng một tài liệu được ánh xạ về id của nó, không được bỏ phiếu hai lần. Các vị trí không được đánh số lại: tài liệu đứng sau một bản trùng lặp giữ nguyên hạng của nó.",
            "**Trọng số:** mặc định là 1 cho mỗi danh sách, và từ chối một danh sách trọng số có độ dài không khớp với các bảng xếp hạng thay vì âm thầm zip nó cho ngắn lại.",
            "**Thứ tự tất định khi bằng điểm:** các danh sách đối xứng cho điểm bằng nhau chính xác. Sắp xếp theo điểm giảm dần, rồi theo id, để cùng một input luôn cho ra cùng một thứ tự (và cùng một prompt, và cùng một cache key).",
        ]),
        code("python", `
def rrf(rankings, top, k=60, weights=None):
    weights = ...                        # default 1 each; ValueError on a length mismatch
    scores: dict[str, float] = {}
    for ranking, weight in zip(rankings, weights):
        seen = set()
        for rank, doc_id in enumerate(ranking, start=1):
            ...
    ordered = sorted(scores.items(), key=lambda item: (-item[1], item[0]))
    ...`, "fusion.py"),
        challenge("chal_coding_py_rag_221", "Giữ một set `seen` cho mỗi bảng xếp hạng để xử lý id lặp lại. Sắp xếp bằng key `(-score, id)` và chỉ làm tròn khi bạn dựng kết quả."),

        h2("4. Hybrid search trên production"),
        bullets([
            "**Chạy các retriever song song** và đặt timeout cho từng cái; nếu một cái thất bại, hãy hợp nhất những gì bạn có (RRF chạy được với số danh sách bất kỳ).",
            "**Hợp nhất trước khi rerank.** Một reranker cross-encoder chính xác nhưng chậm; RRF thu hẹp 200 ứng viên xuống 20 cái đáng rerank với chi phí rẻ.",
            "**Hỗ trợ sẵn có:** Elasticsearch/OpenSearch, Weaviate, Qdrant và các stack dựa trên Postgres (pgvector + full-text) đều có RRF hoặc cho bạn chạy cả hai truy vấn rồi hợp nhất trong ứng dụng - chính là hàm bạn vừa viết.",
            "**Log hạng theo từng retriever** cạnh hạng sau hợp nhất. Khi một câu trả lời sai, bạn thấy được retriever nào đã bỏ sót tài liệu.",
        ]),
        callout("info", "Sao không chuẩn hóa điểm luôn?",
            "Chuẩn hóa min-max ánh xạ mỗi danh sách về 0-1, nhưng kết quả phụ thuộc vào tài liệu tốt nhất và tệ nhất của riêng truy vấn đó: một kết quả BM25 khớp gần hoàn hảo đẩy mọi kết quả từ khóa khác về phía 0. Hạng không có giá trị ngoại lai như vậy, đó là lý do RRF là mặc định vững chắc còn hợp nhất dựa trên điểm là phương án thay thế cần tinh chỉnh."),

        h2("5. Lỗi thường gặp"),
        bullets([
            "**Cộng điểm thô** từ các retriever có thang đo khác nhau.",
            "**Hạng bắt đầu từ 0** làm lệch mọi điểm.",
            "**Bản trùng lặp bỏ phiếu hai lần** trong một danh sách.",
            "**Truy xuất quá ít ứng viên** mỗi danh sách (top 5), nên tài liệu liên quan bị \"vắng mặt\" thay vì xếp thấp.",
            "**Thứ tự không ổn định khi bằng điểm,** khiến prompt, cache và các lần đánh giá bị flaky.",
        ]),

        h2("6. Checklist"),
        bullets([
            "Câu hỏi được trả lời từ cả một retriever từ khóa (BM25) lẫn một retriever vector.",
            "Các bảng xếp hạng của chúng được hợp nhất bằng RRF (bắt đầu với k = 60), không bao giờ bằng cách cộng điểm thô.",
            "Hạng bắt đầu từ 1, bản trùng lặp được tính một lần, và các điểm bằng nhau được phân định bằng id.",
            "Trọng số của retriever và k được tinh chỉnh bằng recall@k / MRR trên một eval set.",
            "Hạng theo từng retriever được log cho mọi câu trả lời.",
        ]),
    ],
});
