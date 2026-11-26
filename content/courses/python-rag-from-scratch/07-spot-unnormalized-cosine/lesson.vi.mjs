// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Tìm lỗi của AI: cosine similarity không chuẩn hóa",
    description:
        "Một trợ lý AI đã viết phần vector search, gọi nó là cosine similarity, và xếp hạng bằng tích vô hướng thô. Nó qua được review vì mọi vector trong bài kiểm thử đều có độ dài 1 - cho tới khi job import PDF lưu các vector dài và chính sách hoàn tiền 4.000 từ bắt đầu thắng mọi truy vấn. Bạn sẽ học tích vô hướng thật sự đo cái gì, khi nào dùng nó thì ổn, và cách bắt lỗi thiếu chuẩn hóa bằng một bài kiểm thử nhân một vector lên.",

    scenario: {
        role: "Kỹ sư backend trong team trợ lý hỗ trợ",
        problem:
            "Tuần trước một trợ lý AI đã viết vector_search() cho retriever hybrid (bài 2.2) từ một yêu cầu ngắn: xếp hạng chunk theo cosine similarity. Nó qua được review và các bài kiểm thử của nó. Hôm thứ Hai job import PDF chạy chính thức, và nhân viên hỗ trợ bắt đầu chuyển tiếp những câu trả lời trích chính sách hoàn tiền cho các câu hỏi về lỗi sync, 2FA và hóa đơn. Danh sách vector trong log truy xuất có cùng hai trang PDF ở hạng 1 và 2 cho gần như mọi truy vấn, với điểm 4,92 và 2,40 - cho một độ tương đồng lẽ ra phải nằm giữa -1 và 1.",
    },

    content: [
        h2("1. Sự cố: những điểm số không thể là cosine"),
        p("Team log mọi lần truy xuất kèm hạng theo từng retriever (bài 2.2). Với câu hỏi \"sync error E1042\", phía vector của log trông như sau:"),
        code("text", `
query: "sync error E1042"            query_norm=1.000
rank  chunk                    score   norm    words  source
1     pdf-refund-policy#p3     4.9200  7.643   4,112  pdf import (sum of 41 paragraphs)
2     pdf-terms#p7             2.4000  4.031  2,380  pdf import (sum of 23 paragraphs)
3     kb-e1042#1               1.0000  1.000     180  embeddings API
4     kb-sync#2                0.9600  1.000     210  embeddings API`, "retrieval log, vector retriever"),
        p("Hai dữ kiện trong log này đủ để nghi ngờ code trước cả khi đọc nó. Cosine similarity bị chặn bởi -1 và 1, mà 4,92 thì nằm ngoài khoảng đó. Và thứ hạng đi theo cột **norm** - độ dài của mỗi vector - gần như chính xác. Job import PDF dựng một vector cho mỗi trang bằng cách cộng các vector của những đoạn văn trong trang, nên một trang 41 đoạn văn có vector dài tới gấp 41 lần vector của một đoạn (ở đây là 7,6 lần, vì các đoạn của nó chỉ về các hướng khác nhau), chỉ về một hướng trung bình. Có thứ gì đó trong phần search để độ dài đó quyết định."),

        h2("2. Yêu cầu và câu trả lời của AI"),
        p("Đây là yêu cầu team đã gửi, nguyên văn từng chữ:"),
        code("text", `
Write vector_search(query, chunks, top) for our support assistant. Rank the chunks by cosine
similarity between their embedding and the query embedding and return the best \`top\` as
{"id", "score"}, with the score rounded to 4 decimals. Highest score first, ties by id.
A chunk whose vector is all zeros has no direction: skip it. If the query vector is all zeros,
return an empty list.`, "request to the AI assistant"),
        p("Và đây là code được trả về. Hãy đọc nó như một người review, trước khi bạn đọc tiếp:"),
        code("python", `
def dot(a: list[float], b: list[float]) -> float:
    return sum(x * y for x, y in zip(a, b))


def vector_search(query: list[float], chunks: list[dict], top: int) -> list[dict]:
    if not any(query):
        return []
    scored = []
    for chunk in chunks:
        vector = chunk["vector"]
        if not any(vector):
            continue  # a zero vector has no direction
        # cosine similarity of the two embeddings: higher means more similar
        score = round(dot(query, vector), 4)
        scored.append({"id": chunk["id"], "score": score})
    scored.sort(key=lambda item: (-item["score"], item["id"]))
    return scored[:top]`, "search.py (as merged)"),
        p("Mọi thứ yêu cầu nêu rõ đều có: các vector toàn số 0 bị bỏ qua, truy vấn toàn số 0 thì trả về rỗng, điểm bằng nhau được phân định bằng id, điểm được làm tròn. Comment ghi là cosine similarity. Công thức thì không phải cosine similarity - và đó đúng là kiểu lỗi sống sót qua review, vì người review kiểm tra các yêu cầu được liệt kê và tin vào comment ở cái yêu cầu trông hiển nhiên."),

        h2("3. Tích vô hướng đo cái gì"),
        p("Với hai vector q và v:"),
        code("text", `
dot(q, v)    = q1*v1 + q2*v2 + ... + qn*vn
             = |q| * |v| * cos(angle between q and v)

cosine(q, v) = dot(q, v) / (|q| * |v|)          |v| = sqrt(v1² + ... + vn²)`, "dot-vs-cosine.txt"),
        bullets([
            "**Cosine** chỉ phụ thuộc vào góc: cùng hướng là 1, không liên quan (trực giao) là 0, ngược hướng là -1. Nhân một trong hai vector lên 10 lần không thay đổi gì.",
            "**Tích vô hướng** là cosine nhân với cả hai độ dài. Nhân một vector của chunk lên 10 lần sẽ nhân điểm của nó lên 10 lần. Với truy vấn thì vô hại - mọi chunk đều được nhân với cùng một |q| - nhưng độ dài của các chunk khác nhau, nên chúng sắp xếp lại kết quả.",
            "**Vector dài từ đâu ra:** sum pooling (cộng các vector của token hay đoạn văn, như job import PDF), trộn vector từ hai model hoặc hai pipeline trong một index, hoặc một model chưa bao giờ được huấn luyện để sinh vector đơn vị. Văn bản dài có xu hướng nhận vector dài, nên thiên lệch nghiêng về các chunk dài - những chunk tốn nhiều token nhất trong prompt.",
        ]),
        h3("Khi nào tích vô hướng là lựa chọn đúng"),
        p("Xếp hạng bằng tích vô hướng tự nó không phải là bug. Nhiều API embedding trả về vector đã được chuẩn hóa về độ dài 1, và khi đó tích vô hướng **bằng** cosine mà lại rẻ hơn: không phải tính căn bậc hai cho từng chunk. Thiết kế thường gặp là chuẩn hóa mỗi vector một lần khi lưu và dùng tích vô hướng (một index inner-product) lúc truy vấn. Một số model truy xuất cũng được chủ ý huấn luyện cho tích vô hướng, và độ dài vector của chúng mang thông tin model đã học; chuyển chúng sang cosine có thể làm kết quả tệ đi. Quy tắc là: dùng độ tương đồng mà model đã được huấn luyện cùng, và biết norm của những gì nằm trong index của bạn."),
        challenge("chal_quiz_py_rag_231"),

        h2("4. Vì sao các bài kiểm thử không bắt được nó"),
        p("Các bài kiểm thử đi kèm code của AI dựng vector theo cách API embedding làm - độ dài đơn vị. Với vector đơn vị, công thức có bug và công thức đúng trả về cùng những con số, nên mọi assertion đều đạt. Các bài kiểm thử chỉ xác nhận rằng code nhất quán với chính nó trên đúng loại input mà bug vô hình."),
        p("Một bài kiểm thử bắt được bug này phải phá vỡ giả định mà code âm thầm dựa vào. Hai cách rẻ:"),
        numbered([
            "**Bất biến theo tỷ lệ:** nhân một vector của chunk lên 10 lần. Điểm và hạng của nó không được thay đổi. Với tích vô hướng, điểm bị nhân lên 10 lần.",
            "**Khoảng giá trị:** mọi điểm phải nằm giữa -1 và 1 (cho phép một dung sai rất nhỏ cho sai số dấu phẩy động). Điểm 4,92 thất bại ngay.",
        ]),
        code("python", `
CHUNKS = [{"id": "kb-e1042", "vector": [0.6, 0.8, 0.0]},
          {"id": "pdf-policy", "vector": [0.42, 0.30, 0.51]}]


def test_scaling_a_chunk_vector_changes_nothing():
    query = [0.6, 0.8, 0.0]
    before = vector_search(query, CHUNKS, top=2)
    scaled = [CHUNKS[0], {"id": "pdf-policy", "vector": [x * 10 for x in CHUNKS[1]["vector"]]}]
    assert vector_search(query, scaled, top=2) == before


def test_scores_are_cosines():
    for hit in vector_search([3.0, 4.0, 0.0], CHUNKS, top=10):
        assert -1.0 - 1e-9 <= hit["score"] <= 1.0 + 1e-9`, "test_search.py"),
        callout("tip", "Viết bài kiểm thử cho thuộc tính, không phải cho ví dụ",
            "\"Cosine similarity\" là một lời hứa về tính bất biến - chỉ có góc được tính. Các bài kiểm thử phát biểu lời hứa đó (nhân một vector lên, kiểm tra khoảng giá trị, đổi chỗ các tham số) bắt được cả họ bug. Các bài kiểm thử chép một ví dụ từ tài liệu chỉ bắt được ví dụ đó, và một AI đã viết code cũng sẽ vui vẻ viết luôn ví dụ đó."),

        h2("5. Sửa nó"),
        p("Bản sửa chia cho cả hai độ dài và giữ mọi quy tắc yêu cầu đã liệt kê. Thư viện chuẩn của Python có thứ bạn cần: `math.hypot(*v)` tính độ dài Euclid của một vector có số chiều bất kỳ, và `math.sumprod(a, b)` (Python 3.12+) tính tích vô hướng với độ chính xác dấu phẩy động tốt hơn một lệnh `sum` thuần:"),
        code("python", `
import math

length = math.hypot(*[3.0, 4.0])                        # 5.0
dot = math.sumprod([3.0, 4.0], [0.6, 0.8])              # 5.0
cosine = dot / (length * math.hypot(*[0.6, 0.8]))       # 1.0 - same direction`, "cosine.py"),
        bullets([
            "**Chia cho cả hai norm.** Chỉ chia cho độ dài của truy vấn là chỉ đổi tỷ lệ mọi điểm theo cùng một hệ số: thứ hạng vẫn sai. Chỉ chia cho độ dài của chunk sửa được thứ hạng nhưng điểm không còn là cosine, nên mọi ngưỡng (\"chỉ trả lời nếu điểm tốt nhất trên 0,75\") sẽ hỏng với các truy vấn không phải vector đơn vị.",
            "**Giữ các phép kiểm tra vector 0 trước khi chia.** Một vector toàn số 0 không có hướng; chia cho độ dài của nó raise `ZeroDivisionError`.",
            "**Làm tròn, rồi sắp xếp.** Hai vector cùng hướng và khác độ dài phải có điểm bằng nhau tuyệt đối; làm tròn trước khiến nhiễu dấu phẩy động ở các chữ số cuối không còn ý nghĩa, và id quyết định.",
        ]),
        p("Giờ hãy sửa code của AI. Các ca kiểm thử công khai đã đạt sẵn trên nó - chúng dùng vector đơn vị, như các bài gốc. Các ca kiểm thử ẩn thì không:"),
        challenge("chal_fix_py_rag_232"),

        h2("6. Cách kiểm chứng trên production"),
        bullets([
            "**Kiểm tra norm của index.** Một truy vấn trên các vector đã lưu - giá trị nhỏ nhất, lớn nhất và vài percentile của độ dài - cho bạn biết tích vô hướng và cosine có thể bất đồng hay không. Nếu bạn chuẩn hóa lúc ghi, hãy assert `abs(norm - 1) < 1e-3` trong job nạp dữ liệu để một pipeline mới không thể lén đưa vector dài vào.",
            "**Đọc log truy xuất để tìm các điểm bất khả thi.** Điểm cosine trên 1, và thứ hạng đi theo độ dài vector hay độ dài chunk, là dấu vết đặc trưng của bug này.",
            "**So sánh trên golden set.** Chạy recall@5 và MRR@5 (bài 3.2) trước và sau bản sửa, và xem các câu hỏi đã thay đổi: những câu hỏi về mã lỗi như \"sync error E1042\" phải lấy lại được bài viết của chúng.",
            "**Biết toán tử của vector store bạn dùng.** pgvector chẳng hạn có các toán tử riêng cho khoảng cách cosine (`<=>`) và inner product âm (`<#>`); inner product trên vector chưa chuẩn hóa có cùng thiên lệch như code của AI.",
        ]),

        h2("7. Lỗi thường gặp"),
        bullets([
            "**Gọi tích vô hướng là \"cosine\".** Cách nhận ra: điểm trên 1 trong log, hoặc một công thức tính điểm không có phép chia.",
            "**Chỉ chuẩn hóa truy vấn.** Cách nhận ra: điểm nhỏ đi, thứ hạng không đổi - nhân một vector của chunk lên 10 lần trong một bài kiểm thử và hạng của nó vẫn dịch chuyển.",
            "**Chỉ kiểm thử với vector đơn vị.** Cách nhận ra: mọi vector trong bài kiểm thử đến từ API embedding hoặc được viết tay với độ dài 1. Hãy thêm một vector dài và một truy vấn không phải vector đơn vị.",
            "**Trộn các nguồn vector trong một index.** Cách nhận ra: cột norm trong log có hai cụm (1,0 cho API, 4-8 cho job import PDF). Hãy chuẩn hóa lúc ghi, hoặc giữ một model và một phương pháp pooling cho mỗi index.",
            "**Chia cho độ dài bằng 0.** Cách nhận ra: `ZeroDivisionError` trên các embedding rỗng hoặc bị lỗi. Hãy bỏ qua các vector toàn số 0, và log chúng - một embedding toàn số 0 thường nghĩa là lời gọi embedding đã thất bại.",
        ]),

        h2("8. Tóm tắt"),
        numbered([
            "Tích vô hướng là |q| * |v| * cos: khi các vector đã lưu có độ dài khác nhau, độ dài quyết định thứ hạng, và các chunk dài thắng.",
            "Nó đúng, và rẻ hơn, khi mọi vector có độ dài đơn vị - vậy hãy chuẩn hóa một lần lúc ghi, hoặc chia cho cả hai norm lúc truy vấn.",
            "Các bài kiểm thử làm từ vector đơn vị không thể thấy bug này; hãy kiểm thử thuộc tính (nhân một vector lên, kiểm tra khoảng -1..1) và kiểm tra norm của index.",
        ]),
    ],
});
