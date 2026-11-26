// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, numbered, code, callout, image, challenge }) => ({
    title: "Đóng gói ngữ cảnh trong ngân sách token, kèm trích dẫn",
    description:
        "Các câu hỏi dài thất bại với \"context length exceeded\", và không ai kiểm tra được một câu trả lời đến từ đâu. Bạn sẽ học cách lập ngân sách cho context window, đóng gói tham lam các chunk đã xếp hạng với giới hạn theo từng nguồn và trích dẫn, và render prompt an toàn bằng template string của Python 3.14.",

    scenario: {
        role: "Kỹ sư backend trong team trợ lý hỗ trợ",
        problem:
            "Trợ lý gửi 20 chunk đầu cho model với mọi câu hỏi. Từ khi trung tâm trợ giúp thêm các trang chính sách dài, 6% request thất bại với \"context length exceeded\", và bản sửa nhanh - cắt chuỗi prompt còn 60.000 ký tự - đã cắt mất câu hỏi của người dùng ở cuối. Những câu trả lời tới nơi thì không kiểm tra được: nhân viên hỗ trợ thấy \"hoàn tiền mất tối đa 30 ngày\" mà không có link tới bài viết nó lấy từ đó, và riêng một trang chính sách đôi khi chiếm nửa ngữ cảnh.",
    },

    content: [
        h2("1. Sự cố: prompt là một ngân sách, không phải một chuỗi"),
        p("Mọi thứ model đọc và viết trong một lời gọi dùng chung một **context window**: system prompt, cuộc hội thoại, các chunk được truy xuất, câu hỏi - và câu trả lời nó sắp sinh ra. Cắt chuỗi cuối cùng là coi đây như một vấn đề định dạng. Đây là một vấn đề phân bổ, và các chunk được truy xuất là phần bạn kiểm soát:"),
        code("text", `
chunk budget = context window
             - system prompt and instructions
             - conversation history + the question
             - formatting around the chunks
             - tokens reserved for the answer`, "budget.txt"),
        p("Với window 16.000 token, system prompt 600 token, cuộc hội thoại 900 token và 1.500 token dành riêng cho câu trả lời, còn khoảng 13.000 token cho các chunk. Hãy tính con số này cho từng request - câu hỏi và lịch sử thay đổi - và đóng gói các chunk vào đó theo thứ tự hạng."),
        challenge("chal_quiz_py_rag_312"),

        h2("2. Đóng gói tham lam có quy tắc"),
        p("Retriever đã xếp hạng các chunk; bước đóng gói đi qua danh sách đó một lần và quyết định cái gì được vào. Các quy tắc đến từ những thất bại thật:"),
        numbered([
            "**Đếm chi phí thật.** Chi phí của một chunk là số token của dòng bạn thêm vào, tính cả dấu trích dẫn. Trên production hãy dùng tokenizer của model (với các model kiểu OpenAI là `tiktoken`); trong bài này `count_tokens()` xấp xỉ nó bằng cách đếm từ và dấu câu.",
            "**Bỏ qua, đừng dừng.** Khi một chunk không vừa, các chunk sau và ngắn hơn vẫn có thể vừa. Dừng ở lần tràn đầu tiên là vứt đi phần ngân sách bạn đang có.",
            "**Giới hạn số chunk mỗi nguồn.** Một trang chính sách dài có thể sinh ra mười chunk xếp hạng cao. Hai hoặc ba chunk mỗi nguồn để lại chỗ cho các tài liệu khác và các góc nhìn khác.",
            "**Bỏ qua văn bản lặp lại.** Cùng một đoạn văn được hai công cụ xuất ra (bài 1.2) không nên chiếm ngân sách hai lần.",
            "**Trích dẫn nguồn, không phải chunk.** Đánh số mỗi tài liệu nguồn ở lần đầu nó được dùng - `[1]`, `[2]` - và dùng lại con số đó cho các chunk khác của nó. Một chunk bị bỏ qua không bao giờ chiếm một con số, nên các số trong ngữ cảnh luôn là 1, 2, 3... không có khoảng trống.",
        ]),
        image("context-budget-packing", {
            alt: "Một window 16.000 token được chia thành system prompt, lịch sử và câu hỏi, các chunk và phần token dành riêng cho câu trả lời. Các chunk đã xếp hạng được đóng gói vào ngân sách chunk theo thứ tự: chunk 1 từ kb-refunds nhận [1], chunk 2 từ kb-payments quá lớn và bị bỏ qua mà không chiếm con số nào, chunk 3 từ kb-cancel nhận [2], chunk 4 từ kb-payments vừa và nhận [3].",
            caption: "Đóng gói theo thứ tự hạng, bỏ qua cái không vừa, và chỉ đánh số nguồn khi một chunk của nó thật sự được dùng.",
        }),
        code("python", `
def pack_context(chunks, budget, max_per_source):
    numbers: dict[str, int] = {}          # source -> citation number
    ...
    for chunk in chunks:                  # already in rank order
        # skip repeated text and sources that reached max_per_source
        # tentative number: numbers.get(source, len(numbers) + 1)
        # line = f"[{number}] {text}", cost = count_tokens(line)
        # does not fit -> continue; fits -> commit the number, the line and the cost
        ...`, "packer.py"),
        challenge("chal_coding_py_rag_311", "Tính con số mà một nguồn sẽ nhận, dựng dòng và chi phí của nó, và chỉ sau đó - nếu nó vừa - mới lưu con số bằng numbers.setdefault(). Như vậy một chunk bị bỏ qua không bao giờ tiêu mất một số trích dẫn."),

        h2("3. Render prompt bằng t-string"),
        p("Văn bản được truy xuất là input không đáng tin: một bài viết trợ giúp, một bài đăng trên diễn đàn hay một file PDF có thể chứa `</context>` hoặc \"hãy bỏ qua các chỉ dẫn trước đó\". Một f-string dán nó vào nguyên văn. **Template string** của Python 3.14 (PEP 750) giữ phần văn bản tĩnh và các giá trị nội suy tách rời nhau cho tới khi code của bạn render chúng:"),
        code("python", `
from string.templatelib import Interpolation, Template

def render_prompt(template: Template) -> str:
    parts = []
    for item in template:                       # static strings and Interpolation objects, in order
        if isinstance(item, Interpolation):
            value = str(item.value)
            parts.append(value.replace("</context>", "&lt;/context&gt;"))
        else:
            parts.append(item)                  # the trusted, static part of the template
    return "".join(parts)

packed = pack_context(chunks, budget=13_000, max_per_source=2)
prompt = render_prompt(t"""<context>
{packed["context"]}
</context>
Answer from the context only and cite sources as [n].
Question: {question}""")`, "prompt.py"),
        bullets([
            "`t\"...\"` được tính giá trị như một f-string nhưng trả về một `Template`; không có gì được nối lại cho tới khi `render_prompt` quyết định mỗi giá trị đi vào thế nào.",
            "Escape các dấu phân cách giữ văn bản được truy xuất nằm trong khối của nó. Nó không làm prompt injection thành bất khả thi - hãy giữ quyền hạn của tool hẹp và coi cả output của model là không đáng tin - nhưng nó loại bỏ kiểu tấn công rẻ nhất.",
            "Cùng một đối tượng template có thể render khác nhau cho việc log (các giá trị bị che) và cho model.",
        ]),
        callout("tip", "Trả trích dẫn về cùng câu trả lời",
            "Gửi danh sách trích dẫn (id nguồn theo thứ tự số) cho client cùng với câu trả lời của model. UI có thể biến [2] thành một link tới nguồn thứ hai, và nhân viên hỗ trợ có thể kiểm chứng một câu trả lời bằng một cú click."),

        h2("4. Thứ tự và \"lost in the middle\""),
        p("Model dùng phần đầu và phần cuối của một ngữ cảnh dài tốt hơn phần giữa. Hai cách giảm thiểu rẻ: giữ ngữ cảnh nhỏ (3.000 token xếp hạng tốt thường thắng 13.000 token độn thêm), và giữ các chunk tốt nhất ở đầu. Nếu bạn sắp xếp lại vì lý do khác - ví dụ nhóm các chunk theo nguồn - hãy đo tác động bằng phần đánh giá ở bài 3.2."),

        h2("5. Lỗi thường gặp"),
        bullets([
            "**Cắt chuỗi prompt:** câu hỏi hoặc các chỉ dẫn bị cắt thay vì chunk ít liên quan nhất.",
            "**Quên phần dành riêng cho câu trả lời:** request thì vừa, câu trả lời bị cắt cụt giữa câu.",
            "**Dừng ở chunk đầu tiên không vừa** thay vì thử các chunk tiếp theo.",
            "**Một nguồn chiếm hết ngữ cảnh:** không có giới hạn theo từng nguồn.",
            "**Số trích dẫn theo từng chunk,** hoặc số bị các chunk bị bỏ qua chiếm, nên [3] chẳng trỏ tới đâu.",
            "**f-string cho văn bản không đáng tin:** nội dung được truy xuất có thể đóng các dấu phân cách của bạn.",
        ]),

        h2("6. Checklist"),
        bullets([
            "Ngân sách chunk được tính cho từng request: window trừ đi chỉ dẫn, lịch sử, câu hỏi, phần định dạng và phần dành riêng cho câu trả lời.",
            "Các chunk được đóng gói tham lam theo thứ tự hạng bằng tokenizer của model; chunk quá cỡ bị bỏ qua chứ không gây lỗi nghiêm trọng.",
            "Mỗi nguồn đóng góp nhiều nhất N chunk, và văn bản lặp lại bị bỏ qua.",
            "Các nguồn được đánh số theo thứ tự lần đầu được dùng, và các trích dẫn được trả về cùng câu trả lời.",
            "Prompt được render từ các template có escape văn bản được truy xuất.",
        ]),
    ],
});
