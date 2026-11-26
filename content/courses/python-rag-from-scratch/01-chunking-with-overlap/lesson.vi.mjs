// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, numbered, code, callout, image, challenge }) => ({
    title: "Chunking tài liệu có chồng lấp",
    description:
        "Trợ lý hỗ trợ trả lời \"có thể hoàn tiền trong vòng vài ngày\" vì con số nằm đúng trên ranh giới giữa hai chunk. Bạn sẽ học vì sao truy xuất làm việc trên chunk, kích thước window và độ chồng lấp đánh đổi recall với chi phí ra sao, và viết bộ chunker theo từ có chồng lấp mà phần còn lại của khóa học dựa vào.",

    scenario: {
        role: "Kỹ sư backend trong team trợ lý hỗ trợ",
        problem:
            "Trợ lý trả lời các câu hỏi về thanh toán từ 1.800 bài viết của trung tâm trợ giúp. Từ khi ra mắt, 14% câu trả lời về hoàn tiền bị sai hoặc mơ hồ: \"có thể hoàn tiền trong vòng vài ngày\", \"hãy liên hệ bộ phận hỗ trợ để biết thời hạn\". Các bài viết thì đúng. Job nạp dữ liệu cắt mỗi bài viết thành các đoạn cố định 1.000 ký tự trước khi embed chúng, và câu \"Refunds are processed within 30 days of the request\" bị cắt ngay sau \"within\" - retriever tìm thấy một nửa dữ kiện, và model đoán phần còn lại.",
    },

    content: [
        h2("1. Sự cố: nửa dữ kiện còn tệ hơn không có gì"),
        p("Retrieval-augmented generation (RAG) trả lời một câu hỏi qua hai bước: **truy xuất** các đoạn văn giống câu hỏi nhất, rồi **sinh** câu trả lời từ chúng. Không có gì được truy xuất ở mức tài liệu - tài liệu quá dài để embed tốt và quá dài để vừa một prompt - nên mỗi tài liệu trước hết được cắt thành các **chunk**. Mỗi chunk được embed và đánh index riêng, và chỉ có chunk mới tới được model."),
        p("Job nạp dữ liệu đã làm điều đơn giản nhất mà vẫn chạy được trong một buổi demo:"),
        code("python", `
def chunk_chars(text: str, size: int = 1000) -> list[str]:
    return [text[i:i + size] for i in range(0, len(text), size)]`, "ingest.py"),
        p("Ở quy mô lớn có ba thứ hỏng:"),
        bullets([
            "**Ranh giới cắt ngang dữ kiện.** Một window theo ký tự kết thúc ở đâu thì kết thúc ở đó: giữa một câu, một từ hay một con số. \"within 3\" | \"0 days\" là hai chunk vô dụng.",
            "**Ngữ cảnh ở ranh giới bị mất.** Một câu hỏi về phần cuối của một chunk thường cần phần đầu của chunk kế tiếp. Không có chồng lấp thì không chunk nào chứa cả hai.",
            "**Kích thước được đo bằng sai đơn vị.** Model embedding và prompt bị giới hạn theo token, mà token bám theo số từ sát hơn nhiều so với số ký tự - nhất là giữa các ngôn ngữ và với code.",
        ]),

        h2("2. Window và độ chồng lấp"),
        p("Một **sliding window** (cửa sổ trượt) trên các từ của tài liệu sửa được cả ba. Mỗi chunk chứa nhiều nhất `size` từ, và hai chunk liên tiếp dùng chung `overlap` từ, nên mỗi chunk bắt đầu sau chunk trước `size - overlap` từ:"),
        image("sliding-word-windows", {
            alt: "Mười từ a đến j được chia thành các window 4 từ với độ chồng lấp 1: chunk 1 là a b c d, chunk 2 là d e f g, chunk 3 là g h i j. Các từ dùng chung d và g mỗi từ nằm trong hai chunk. Window thứ ba chạm tới từ cuối cùng nên chunker dừng lại.",
            caption: "Window 4 từ, chồng lấp 1: mỗi từ ở ranh giới nằm trong hai chunk, và chunker dừng ở window chạm tới cuối.",
        }),
        p("Trước khi viết nó, hãy kiểm tra xem bạn có đoán được một cấu hình thực tế tạo ra gì không:"),
        challenge("chal_quiz_py_rag_111"),

        h2("3. Chọn kích thước và độ chồng lấp"),
        p("Không có thiết lập nào dùng được cho mọi nơi, nhưng các đánh đổi thì đoán trước được:"),
        bullets([
            "**Chunk nhỏ (50-150 từ)** khớp tốt với câu hỏi cụ thể và giữ prompt nhỏ, nhưng mỗi chunk mang ít ngữ cảnh - câu trả lời cần hai đoạn văn thì cần hai kết quả.",
            "**Chunk lớn (300-800 từ)** mang nhiều ngữ cảnh, nhưng embedding của chúng lấy trung bình nhiều chủ đề nên khớp với câu hỏi cụ thể kém hơn, và mỗi kết quả tốn nhiều token của prompt hơn.",
            "**Chồng lấp 10-20% kích thước** là điểm khởi đầu thường dùng. Nó tốn thêm khoảng `overlap / (size - overlap)` chunk: chồng lấp 50 từ trên window 200 từ phải embed thêm một phần ba số chunk.",
            "**Nằm dưới giới hạn của model embedding** và có khoảng dự trữ: model 512 token với chunk 350 từ tiếng Anh thì thoải mái; cũng những chunk đó nhưng là code hoặc tiếng Việt thì không.",
        ]),
        callout("info", "Hãy đo, đừng đoán",
            "Kích thước chunk là một tham số bạn tinh chỉnh bằng eval set, không phải một hằng số chép từ một bài blog. Bài 3.2 xây các metric recall@k và MRR cho bạn biết 200/50 có thắng 400/80 trên chính các câu hỏi của bạn hay không."),

        h2("4. Bộ chunker"),
        p("Window theo từ rất dễ viết gần đúng. Những quy tắc quan trọng:"),
        numbered([
            "**Tách theo mọi khoảng trắng** bằng `str.split()` (không tham số): tab, ký tự xuống dòng và chuỗi dấu cách đều ngăn cách các từ, và khoảng trắng ở đầu hay cuối không sinh ra từ rỗng. Nối các từ của một chunk bằng một dấu cách.",
            "**Validate window.** `overlap >= size` sẽ không bao giờ tiến lên; độ chồng lấp âm sẽ âm thầm bỏ qua các từ giữa các chunk. Cả hai đều là lỗi cấu hình: raise `ValueError` ngay lập tức.",
            "**Dừng ở cuối.** Vòng lặp kết thúc ngay khi một window chạm tới từ cuối cùng. Bước mù quáng bằng `range(0, len(words), step)` sẽ thêm một chunk thừa ở cuối chỉ gồm những từ chunk trước đã có - một bản trùng lặp thắng khi điểm truy xuất bằng nhau và lãng phí ngữ cảnh.",
        ]),
        code("python", `
def chunk_words(text: str, size: int, overlap: int) -> list[str]:
    # 1. validate size and overlap
    # 2. words = text.split()
    # 3. slide a window of \`size\` words, \`size - overlap\` words at a time,
    #    and stop at the window that reaches the last word
    ...`, "chunker.py"),
        p("Thử thách chạy hàm của bạn bằng Python 3.14 trong runner. Mỗi bài kiểm thử đưa vào một ca dưới dạng JSON qua standard input; runner nhỏ ở cuối file gọi hàm của bạn và in kết quả. Dùng **Chạy code** để thử các ca kiểm thử mẫu - không có gì được ghi lại cho tới khi bạn bấm **Nộp bài**."),
        challenge("chal_coding_py_rag_112", "Giữ một chỉ số `start` và một vòng lặp `while`: thêm window vào kết quả, break nếu `start + size >= len(words)`, nếu không thì dịch `start` tới thêm `size - overlap`. Kiểm tra các tham số trước khi đụng tới văn bản."),

        h2("5. Vượt ra ngoài window cố định"),
        p("Window theo từ là baseline mà mọi hệ thống RAG nên vượt qua. Các cải tiến phổ biến, cái nào cũng đo được bằng các metric ở bài 3.2:"),
        bullets([
            "**Tách theo cấu trúc:** cắt ở tiêu đề và đoạn văn trước, rồi áp dụng window bên trong các mục dài, để một chunk hiếm khi vắt qua hai chủ đề.",
            "**Bám theo câu:** dời mỗi ranh giới tới điểm kết thúc câu gần nhất, để không chunk nào bắt đầu hay kết thúc giữa câu.",
            "**Metadata trên mọi chunk:** giữ id tài liệu, tiêu đề, mục và vị trí. Bài 3.1 dùng nguồn để dựng trích dẫn, và một tiêu đề gắn vào đầu văn bản của chunk thường cải thiện truy xuất nhiều hơn mọi chỉnh sửa về kích thước.",
            "**Token thay cho từ:** khi bạn biết model embedding, hãy đếm bằng tokenizer của nó. Thuật toán vẫn vậy - chỉ đơn vị thay đổi.",
        ]),
        callout("tip", "itertools.batched không phải là chunker",
            "Python 3.12+ có itertools.batched(words, n), sinh ra các nhóm cố định n phần tử - không có chồng lấp. Nó ổn để gom lô các request embedding, không phải để dựng chunk."),

        h2("6. Lỗi thường gặp"),
        bullets([
            "**Window theo ký tự** cắt đôi từ và con số; hãy đếm từ hoặc token.",
            "**Chunk trùng lặp thừa ở cuối** do một vòng lặp không dừng ở cuối.",
            "**Tham số không được validate:** một độ chồng lấp lấy từ file cấu hình lớn hơn kích thước sẽ làm treo job hoặc bỏ sót văn bản.",
            "**Chunk lại mà không embed lại:** id của chunk thay đổi khi tham số thay đổi; hãy dựng lại index, đừng bao giờ trộn chunk từ hai cấu hình.",
            "**Đánh mất nguồn:** một chunk không có id tài liệu thì không thể được trích dẫn, lọc hay xóa khi bài viết được cập nhật.",
        ]),

        h2("7. Checklist"),
        bullets([
            "Chunk được đo bằng từ hoặc token, dưới giới hạn của model embedding và có khoảng dự trữ.",
            "Các chunk liên tiếp chồng lấp nhau (bắt đầu với 10-20%), và chunker dừng ở window chạm tới cuối.",
            "Các tổ hợp kích thước/độ chồng lấp không hợp lệ thất bại nhanh với một lỗi rõ ràng.",
            "Mọi chunk giữ id tài liệu, tiêu đề và vị trí của nó.",
            "Kích thước và độ chồng lấp được chọn bằng eval set, và toàn bộ index được dựng lại khi chúng thay đổi.",
        ]),
    ],
});
