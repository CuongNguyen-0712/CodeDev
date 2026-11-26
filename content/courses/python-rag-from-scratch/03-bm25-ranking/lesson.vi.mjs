// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, numbered, code, callout, image, challenge }) => ({
    title: "Xếp hạng bằng BM25",
    description:
        "\"How do I cancel my subscription?\" trả về bản Terms of Service 5.000 từ thay vì câu trả lời 80 từ. Bạn sẽ học vì sao đếm term thô lại thưởng cho các trang dài và lặp lại, IDF, độ bão hòa và chuẩn hóa độ dài của BM25 sửa điều đó ra sao, và cài đặt bộ xếp hạng mà các công cụ tìm kiếm theo từ khóa vẫn đang dùng.",

    scenario: {
        role: "Kỹ sư backend trong team trợ lý hỗ trợ",
        problem:
            "Retriever đầu tiên xếp hạng chunk bằng TF-IDF thuần: số lần xuất hiện của mỗi từ trong truy vấn nhân với inverse document frequency của nó. Với \"how do I cancel my subscription\", kết quả đầu là một chunk của Terms of Service nói \"subscription\" 40 lần; bài viết 80 từ \"Cancel your subscription in Settings\" xếp thứ chín và không bao giờ tới được model. Một trang marketing lặp lại \"account security\" trong mọi câu xếp trên cả bài hướng dẫn 2FA thật sự.",
    },

    content: [
        h2("1. Sự cố: đếm từ thưởng nhầm trang"),
        p("TF-IDF thô cộng `count(term) × log(N / df)` cho mọi term của truy vấn. Hai đặc tính khiến nó thất bại trên nội dung trợ giúp thực tế:"),
        bullets([
            "**Không có bão hòa.** Lần xuất hiện thứ 40 của \"subscription\" cộng thêm nhiều như lần đầu, nên văn bản pháp lý hay marketing dài lặp lại một từ sẽ thắng một câu trả lời ngắn chỉ nói từ đó hai lần.",
            "**Không chuẩn hóa độ dài.** Một trang 5.000 từ chứa gần như mọi từ vài lần. Chỉ cần dài là đủ để khớp mọi thứ một chút.",
            "**log(N / df) bằng 0 với một từ có trong mọi tài liệu,** và không xác định với một từ không có trong tài liệu nào - ổn trên giấy, mong manh trong code.",
        ]),
        p("BM25 (\"best match 25\", từ hệ thống Okapi) là cách sửa chuẩn. Nó vẫn là cách xếp hạng mặc định trong Elasticsearch, OpenSearch và Lucene, và là nửa từ khóa của gần như mọi retriever RAG hybrid."),

        h2("2. Công thức, từng phần một"),
        code("text", `
score(D, Q) = Σ over distinct query terms t present in D of

    IDF(t) · f(t, D) · (k1 + 1)
             ─────────────────────────────────────────
             f(t, D) + k1 · (1 − b + b · |D| / avgdl)

IDF(t) = ln( (N − n(t) + 0.5) / (n(t) + 0.5) + 1 )`, "bm25.txt"),
        bullets([
            "`f(t, D)`: số lần t xuất hiện trong tài liệu D; `|D|`: số token trong D; `avgdl`: số token trung bình mỗi tài liệu; `N`: số tài liệu; `n(t)`: số tài liệu chứa t.",
            "**IDF** thưởng cho các term hiếm. Phần `+ 1` bên trong logarit (biến thể của Lucene) giữ nó dương ngay cả với một term có trong mọi tài liệu; công thức Robertson gốc thì âm ở đó và để các từ phổ biến *hạ thấp* điểm.",
            "**k1 (≈ 1,2-2,0)** đặt mức bão hòa: phần tần suất term tiến tới `k1 + 1` dù f lớn đến đâu. Lần nhắc thứ hai có ý nghĩa, lần thứ hai mươi thì gần như không. Với k1 = 0, một term chỉ được tính theo việc có mặt hay không.",
            "**b (≈ 0,75)** đặt mức chuẩn hóa độ dài: một tài liệu dài hơn trung bình cần nhiều lần xuất hiện hơn để có cùng điểm. b = 0 bỏ qua độ dài; b = 1 áp dụng nó hoàn toàn.",
        ]),
        image("bm25-saturation-length", {
            alt: "Bên trái: phần tần suất term của BM25 tăng dốc ở những lần xuất hiện đầu rồi phẳng dần về k1 + 1 = 2,5, trong khi TF-IDF thô cứ tăng theo đường thẳng. Bên phải: với cùng 2 lần xuất hiện, một bài viết 60 từ có điểm cao hơn một trang 600 từ khi b = 0,75, và cả hai có điểm bằng nhau khi b = 0.",
            caption: "Bão hòa (k1) đặt trần cho những gì sự lặp lại kiếm được; chuẩn hóa độ dài (b) làm cùng số lần nhắc có giá trị hơn trong một tài liệu ngắn.",
        }),
        challenge("chal_quiz_py_rag_211"),

        h2("3. Cài đặt nó"),
        p("Tính một lần mọi thứ không phụ thuộc vào tài liệu: token của từng tài liệu, độ dài trung bình, và IDF của mỗi term khác nhau trong truy vấn. Rồi chấm điểm mỗi tài liệu trong một lượt:"),
        numbered([
            "**Tokenize một lần** bằng cùng quy tắc với phần còn lại của pipeline - từ và số viết thường - và giữ các danh sách token.",
            "**Khử trùng lặp truy vấn** mà vẫn giữ thứ tự: `list(dict.fromkeys(tokens(query)))`. \"reset RESET password\" là truy vấn `reset password`, không phải một phiếu bầu cho reset.",
            "**Document frequency** lấy từ các tập token, nên một term lặp lại bên trong một tài liệu chỉ được tính một lần trong `n(t)`.",
            "**Bỏ qua các term tài liệu không có** (f = 0 không đóng góp gì), chỉ giữ điểm > 0, sắp xếp theo điểm giảm dần - phép sort của Python là ổn định, nên các điểm bằng nhau giữ thứ tự của kho tài liệu - và chỉ làm tròn khi bạn trả về.",
        ]),
        code("python", `
from collections import Counter

def bm25_rank(docs, query, k, k1=1.5, b=0.75):
    doc_tokens = [tokens(d["text"]) for d in docs]
    avgdl = ...                       # guard: empty corpus or only empty docs -> []
    terms = list(dict.fromkeys(tokens(query)))
    idf = {t: ... for t in terms}
    for doc, toks in zip(docs, doc_tokens):
        tf = Counter(toks)
        ...`, "bm25.py"),
        challenge("chal_coding_py_rag_212", "Tính trước idf và avgdl bên ngoài vòng lặp. Với mỗi tài liệu, hệ số độ dài `k1 * (1 - b + b * len(toks) / avgdl)` là như nhau cho mọi term. Sắp xếp theo điểm chính xác và làm tròn ở bước cuối cùng, để các điểm bằng nhau là bằng nhau thật."),

        h2("4. BM25 trong một RAG pipeline"),
        bullets([
            "**Định danh chính xác thắng.** Mã lỗi (`E1042`), SKU, tên API và số phiên bản là các token hiếm có IDF cao. Model embedding thường làm nhòe chúng; BM25 khớp chúng chính xác. Bài 2.2 kết hợp cả hai.",
            "**Cách tokenize quyết định recall.** Không có stemming thì \"refunds\" không khớp \"refund\". Hãy thêm một stemmer hoặc lemmatizer cho từng ngôn ngữ, nhưng áp dụng cùng một cái cho cả tài liệu lẫn truy vấn.",
            "**Trọng số theo field.** Khớp tiêu đề thường đáng giá hơn khớp phần thân: chấm điểm từng field riêng rồi cộng chúng với trọng số (BM25F).",
            "**Ở quy mô lớn hãy dùng index.** Vòng lặp ở đây quét mọi tài liệu; Lucene, Tantivy hay full-text search của Postgres giữ các posting list nên chỉ những tài liệu chứa một term của truy vấn mới bị đụng tới.",
        ]),
        callout("info", "Điểm xếp hạng không phải là xác suất",
            "Điểm BM25 4,5 không \"tốt hơn\" độ tương đồng embedding 0,82 - chúng nằm trên các thang đo khác nhau, và điểm BM25 cũng không so sánh được giữa các truy vấn. Đừng bao giờ cộng điểm thô từ các retriever khác nhau; bài 2.2 hợp nhất các bảng xếp hạng thay vào đó."),

        h2("5. Lỗi thường gặp"),
        bullets([
            "**Tần suất term thô** không có bão hòa: sự lặp lại và boilerplate thắng.",
            "**Không chuẩn hóa độ dài:** các trang dài khớp mọi thứ.",
            "**IDF không có +1:** các term phổ biến nhận trọng số âm và có thể đẩy tài liệu liên quan xuống dưới 0.",
            "**Đếm các term lặp lại trong truy vấn** hai lần, nên một từ bị gõ đúp do lỗi đánh máy lấn át tất cả.",
            "**Tokenize khác nhau** cho tài liệu và truy vấn.",
            "**Làm tròn trước khi sắp xếp** biến các điểm gần bằng nhau thành bằng nhau và khiến thứ tự phụ thuộc vào vị trí trong input.",
        ]),

        h2("6. Checklist"),
        bullets([
            "Truy xuất theo từ khóa dùng BM25 (bắt đầu với k1 ≈ 1,5, b ≈ 0,75), không phải TF-IDF thô.",
            "IDF dùng biến thể +1 nên không bao giờ âm.",
            "Tài liệu và truy vấn dùng chung một tokenizer; các term của truy vấn được khử trùng lặp.",
            "Chỉ các điểm dương được trả về, sắp xếp theo điểm chính xác với thứ tự ổn định khi bằng điểm.",
            "k1 và b được tinh chỉnh trên một eval set (bài 3.2), không phải theo cảm tính.",
        ]),
    ],
});
