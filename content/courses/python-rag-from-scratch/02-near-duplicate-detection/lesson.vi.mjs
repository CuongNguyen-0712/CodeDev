// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, numbered, code, callout, image, challenge }) => ({
    title: "Phát hiện nội dung gần trùng lặp bằng shingle & Jaccard",
    description:
        "Ba bản sao của cùng một bài viết chiếm hết năm kết quả đầu của trợ lý. Bạn sẽ học vì sao hash chính xác bỏ sót các bản gần trùng lặp, shingle theo từ và độ tương đồng Jaccard đo phần chung ra sao, và sửa một bước khử trùng lặp đang để lọt bản sao và loại nhầm tài liệu.",

    scenario: {
        role: "Kỹ sư backend trong team trợ lý hỗ trợ",
        problem:
            "Kho kiến thức giờ được import từ ba công cụ: trung tâm trợ giúp, các bản xuất PDF và Confluence. Cùng một bài viết tới hai hoặc ba lần - một lần có footer \"Last updated\", một lần viết hoa khác đi. Retriever trả về 5 chunk đầu, và với 31% câu hỏi thì ít nhất hai trong số đó là bản sao của cùng một đoạn văn. Ngữ cảnh còn chỗ cho ít dữ kiện khác nhau hơn, và model tự lặp lại. Job import đã loại các bản trùng lặp chính xác bằng SHA-256 của văn bản; nó gần như chẳng loại được gì.",
    },

    content: [
        h2("1. Sự cố: hash chính xác bỏ sót gần như mọi bản sao"),
        p("Một hash thay đổi hoàn toàn khi một ký tự thay đổi. Hai bản sao của một bài viết khác nhau ở một dấu chấm cuối, một chữ hoa hay một footer có hash chẳng liên quan gì tới nhau, nên khử trùng lặp dựa trên hash chỉ bắt được các file giống nhau từng byte:"),
        code("python", `
import hashlib

def fingerprint(text: str) -> str:
    return hashlib.sha256(text.encode()).hexdigest()

fingerprint("Refunds are processed within 30 days.")   # 'c1f0...'
fingerprint("refunds are processed within 30 days")    # '7a9e...' - a different document?`, "import_kb.py"),
        p("Chuẩn hóa trước khi hash (chữ thường, bỏ dấu câu, gộp khoảng trắng) bắt thêm được vài bản sao, nhưng không bắt được footer hay một câu đã bị sửa. Thứ chúng ta cần là một **độ tương đồng**: hai tài liệu có chung bao nhiêu phần văn bản."),

        h2("2. Shingle và độ tương đồng Jaccard"),
        p("Một **shingle** là một chuỗi `k` token liên tiếp. Một tài liệu trở thành **tập hợp** các shingle của nó - thứ tự bên trong tập hợp không quan trọng, nhưng mỗi shingle giữ thứ tự từ cục bộ, nên \"reset your password\" và \"password your reset\" không có gì chung ở k = 3."),
        p("**Độ tương đồng Jaccard** của hai tập hợp là kích thước phần giao chia cho kích thước phần hợp: 1,0 cho hai tập giống hệt nhau, 0,0 khi không có gì chung. Một footer 4 từ thêm vài shingle vào một bản sao; phần hợp lớn lên một chút, phần giao vẫn lớn, và độ tương đồng vẫn nằm trên ngưỡng."),
        image("shingles-jaccard", {
            alt: "Hai bản sao của một bài viết về 2FA. Bản A có 21 shingle 3 từ, bản B có đúng 21 shingle đó cộng thêm 4 shingle từ một footer. Phần giao chứa 21 shingle, phần hợp 25, nên độ tương đồng Jaccard là 21 / 25 = 0,84, trên ngưỡng 0,8: B bị loại. Một mục FAQ ngắn trích 9 shingle của A có độ tương đồng 9 / 21 = 0,43 và được giữ lại.",
            caption: "Độ tương đồng là phần giao chia cho phần hợp. Một bản sao có footer vẫn nằm trên ngưỡng; một đoạn trích ngắn của bài viết thì không.",
        }),
        numbered([
            "**Tokenize theo cùng một cách cho mọi tài liệu:** chữ thường, giữ từ và số, bỏ dấu câu. Nếu không thì \"Refunds\" và \"refunds,\" là hai token khác nhau.",
            "**Dựng mọi shingle:** một văn bản n token có n - k + 1 shingle. Bỏ sót shingle cuối khiến các văn bản chỉ khác nhau ở từ cuối trông giống hệt nhau.",
            "**Văn bản ngắn:** một văn bản có ít hơn k token là một shingle (gồm mọi token của nó); một văn bản rỗng không có shingle nào, và hai tập rỗng được tính là giống hệt nhau.",
            "**Chia cho phần hợp.** Chia cho một phía là đo mức độ chứa trong (containment) - \"A có nằm trong B không?\" - và nó đánh dấu mọi đoạn trích ngắn của một bài viết dài là bản trùng lặp.",
        ]),
        callout("info", "Chọn k và ngưỡng",
            "Shingle theo từ với k = 3 đến 5 là mức thường dùng cho đoạn văn; k nhỏ hơn làm các văn bản không liên quan trông giống nhau, k lớn hơn làm các chỉnh sửa nhỏ trông lớn. Bắt đầu ngưỡng quanh 0,8, rồi xem các cặp ngay trên và ngay dưới ngưỡng trong dữ liệu của chính bạn trước khi tin nó."),

        h2("3. Bước khử trùng lặp"),
        p("Job import giữ bản sao đầu tiên nó thấy và loại một tài liệu tới sau khi tài liệu đó đủ giống một tài liệu **đã được giữ**. So sánh với cả các tài liệu đã bị loại sẽ để các bản trùng lặp nối chuỗi: B là bản sao của A và bị loại, C là bản sao của B nhưng khác rõ so với A - mà vẫn bị loại."),
        code("python", `
def dedupe(docs: list[dict], k: int, threshold: float) -> list[str]:
    kept: list[tuple[str, set[Shingle]]] = []
    for doc in docs:
        signature = shingles(doc["text"], k)
        if any(jaccard(signature, other) >= threshold for _, other in kept):
            continue                      # near-duplicate of a kept document
        kept.append((doc["id"], signature))
    return [doc_id for doc_id, _ in kept]`, "dedupe.py"),
        p("Vòng lặp thì ổn. Các helper nó gọi thì không: phiên bản trên production để lọt bản sao, loại các mục FAQ trích một bài viết, coi các văn bản chỉ khác nhau ở từ cuối là giống hệt nhau, và crash với một tài liệu rỗng. Hãy tìm và sửa ba helper đó."),
        challenge("chal_fix_py_rag_121", "Nhẩm thử từng helper trên một input rất nhỏ: tokens(\"Refunds, refunds!\") trả về gì, một văn bản 7 token có bao nhiêu shingle ở k = 3, và jaccard() của một tập 4 shingle nằm trong một tập 21 shingle bằng bao nhiêu?"),

        h2("4. Ở quy mô lớn: MinHash và LSH"),
        p("So sánh mỗi tài liệu mới với mọi tài liệu đã giữ là O(n²) - ổn với vài nghìn bài viết, quá chậm với hàng triệu trang web. Hai kỹ thuật chuẩn giữ nguyên ý tưởng đó và làm nó nhanh:"),
        bullets([
            "**MinHash** thay mỗi tập shingle bằng một chữ ký ngắn (ví dụ 128 con số). Tỷ lệ các vị trí mà hai chữ ký trùng nhau ước lượng độ tương đồng Jaccard của chúng, không cần phép toán tập hợp nào.",
            "**Locality-sensitive hashing (LSH)** chia chữ ký thành các dải (band) và chỉ so sánh những tài liệu va chạm ở ít nhất một dải, nên phần lớn các cặp không bao giờ bị so sánh.",
            "Các thư viện như `datasketch` cài đặt cả hai; ngưỡng bạn đã tinh chỉnh với Jaccard chính xác vẫn dùng được.",
        ]),
        callout("tip", "Khử trùng lặp cả chunk",
            "Chạy cùng phép kiểm tra đó trên các chunk sau khi tách. Boilerplate - thông báo cookie, thanh điều hướng, footer pháp lý - tạo ra các chunk gần giống hệt nhau trong hàng trăm tài liệu, và chúng chèn ép các câu trả lời thật y như các bài viết trùng lặp."),

        h2("5. Lỗi thường gặp"),
        bullets([
            "**Hash văn bản thô:** chỉ các bản sao giống nhau từng byte bị loại.",
            "**Tokenize không nhất quán** giữa các tài liệu, hoặc giữa lúc import và lúc truy vấn.",
            "**Containment thay cho Jaccard:** các đoạn trích ngắn và bản tóm tắt biến mất khỏi index.",
            "**Shingle lệch một đơn vị:** k token cuối của mọi tài liệu bị bỏ qua.",
            "**So sánh với tài liệu đã bị loại:** các bản trùng lặp nối chuỗi và loại cả những bài viết khác biệt.",
            "**Xóa âm thầm:** hãy log mọi id bị loại kèm id mà nó trùng lặp, để một ngưỡng sai có thể được nhận ra và hoàn tác.",
        ]),

        h2("6. Checklist"),
        bullets([
            "Tài liệu được chuẩn hóa (chữ hoa/thường, dấu câu, khoảng trắng) bằng một tokenizer dùng chung.",
            "Các bản gần trùng lặp được tìm bằng độ tương đồng Jaccard của shingle theo từ, không phải hash chính xác.",
            "Ngưỡng được kiểm tra với các cặp thật ở cả hai phía của nó.",
            "Một tài liệu chỉ được so sánh với các tài liệu đã được giữ; bản sao đầu tiên thắng.",
            "Các tài liệu bị loại được log kèm tài liệu mà chúng trùng lặp.",
            "Các kho tài liệu lớn dùng MinHash + LSH thay vì so sánh mọi cặp.",
        ]),
    ],
});
