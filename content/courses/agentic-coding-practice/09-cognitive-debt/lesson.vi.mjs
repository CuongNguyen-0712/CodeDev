// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Nợ nhận thức: làm chủ code bạn không tự viết",
    description:
        "Chuỗi ngày học của người học ở Việt Nam bị đứt, và không ai trong team giải thích được phần code chuỗi ngày học mà một agent đã viết suốt ba tháng - nên bản sửa mất hai ngày prompt đi prompt lại. Bạn sẽ học nợ nhận thức là gì, cách nhận ra nó trước khi một sự cố làm điều đó, các thói quen giữ nó ở mức thấp (giải thích lại trước khi merge, diff nhỏ, ghi chú thiết kế, luân phiên reviewer, logic cốt lõi mà con người hiểu) và vài con số dễ lấy cho thấy nó có đang tăng lên hay không.",

    scenario: {
        role: "Lập trình viên backend trực on-call, nền tảng học CodeDev",
        problem:
            "Thứ Hai ngày 12 tháng 10, bộ phận hỗ trợ nhận 140 ticket trong bốn giờ: người học ở Việt Nam bị mất chuỗi ngày học dù họ học mỗi ngày. Code chuỗi ngày học trong src/progress/streak/ gần như được một coding agent viết hoàn toàn trong ba tháng, mọi PR đều đã qua review và module có độ bao phủ kiểm thử 92%. Lập trình viên on-call không giải thích được normalizeDay() làm gì, hai lập trình viên đã merge các PR của nó cũng vậy. Họ nhờ agent sửa bốn lần; mỗi bản sửa lại làm một kiểm thử khác chuyển đỏ. Cuối cùng một lập trình viên đọc module từ đầu đến cuối, tìm ra lỗi sai dấu trong độ lệch múi giờ và sửa nó trong sáu dòng - hai ngày sau ticket đầu tiên.",
    },

    content: [
        h2("1. Sự cố: kiểm thử xanh, nhưng không ai hiểu"),
        p("Bản thân lỗi thì nhỏ. Người học lưu độ lệch múi giờ của họ theo số phút về phía đông của UTC (`420` cho Việt Nam, UTC+7), và code chuỗi ngày học chuyển timestamp của mỗi phiên học thành một ngày lịch địa phương trước khi đếm các ngày liên tiếp. Đây là hàm mà lập trình viên on-call tìm thấy:"),
        code("typescript", `
// src/progress/streak/normalizeDay.ts (written by the agent in July)
export function normalizeDay(ts: string, tzOffsetMin: number): string {
    const d = new Date(ts);
    d.setUTCMinutes(d.getUTCMinutes() - tzOffsetMin); // align to the learner's day
    return d.toISOString().slice(0, 10);
}`, "normalizeDay.ts"),
        p("Comment nghe có vẻ đúng, và kiểm thử đều xanh: chúng chỉ dùng độ lệch `0`, nơi dấu không quan trọng. Với `420`, hàm dịch thời gian bảy giờ theo chiều sai, nên một phiên học lúc 08:00 ngày 12 tháng 10 ở Hà Nội (01:00 UTC) bị tính vào ngày 11 tháng 10. Người học nào học buổi sáng một ngày và buổi tối hôm trước sẽ có hai phiên trong cùng một \"ngày\" và một khoảng trống ở chỗ khác, và chuỗi ngày học bị đặt lại."),
        p("Câu chuyện không nằm ở lỗi. Những lỗi như thế này cũng xảy ra trong code do con người viết. Câu chuyện nằm ở hai ngày đó: **không ai trong nhóm có mô hình tư duy về module này**, nên công cụ duy nhất còn lại là hỏi lại agent, và agent cũng không có mô hình nào."),

        h2("2. Đọc bằng chứng: lịch sử nói gì"),
        p("Buổi review sau sự cố xem xét module đã được xây dựng thế nào, không chỉ xem lỗi. Ba lệnh và dữ liệu review của Git host là đủ:"),
        code("bash", `
$ git log --since="2026-07-01" --format="%an" -- src/progress/streak | sort | uniq -c
     38 codedev-agent[bot]
      3 dev-a
      2 dev-b

$ git log --since="2026-07-01" --shortstat --format="" -- src/progress/streak | awk '{f+=$1; i+=$4} END {print f" file changes, "i" insertions"}'
212 file changes, 5934 insertions

$ grep -rn "tzOffsetMin" tests/progress | grep -v ", 0)" | wc -l
0`, "terminal"),
        bullets([
            "38 trên 43 commit đến từ agent; 5 commit của con người là đổi tên và cấu hình. Không ai từng viết hay viết lại bất kỳ logic nào trong module.",
            "Dữ liệu review của Git host cho thấy 11 PR vào module với trung vị 540 dòng thay đổi và thời gian review trung vị 6 phút, và không có comment review nào dài hơn một câu.",
            "Không kiểm thử nào dùng độ lệch khác 0. Độ bao phủ tính các dòng là đã được bao phủ; không ai hỏi hàm nên trả về gì cho Hà Nội.",
            "Ghi chú on-call: \"asked agent to fix streak reset\" bốn lần, mỗi lần theo sau là \"test X now red, reverted\".",
        ]),

        h2("3. Nợ nhận thức: khoảng cách giữa code và team"),
        p("**Nợ kỹ thuật** là code khó thay đổi hơn mức đáng có. **Nợ nhận thức** là code mà những người chịu trách nhiệm về nó không hiểu: khoảng cách giữa những gì hệ thống làm và những gì nhóm có thể giải thích về nó. Hai thứ thường đi cùng nhau, nhưng nợ nhận thức có thể nằm trong code sạch, được kiểm thử tốt - như ở đây - và nó được trả theo cùng một cách, kèm lãi, vào lúc tệ nhất: trong một sự cố, một buổi review bảo mật hoặc một thay đổi không ai ước lượng được."),
        p("Coding agent không phát minh ra điều này. Code chép từ một diễn đàn, module của một đồng nghiệp đã nghỉ việc hay một SDK lớn của nhà cung cấp đều tạo ra nó. Agent khiến việc tạo ra nó ở quy mô lớn trở nên rẻ hơn: chúng sinh ra code hợp lý, chạy được nhanh hơn tốc độ một team có thể tiếp thu, và phê duyệt một PR xanh tạo cảm giác như đã hiểu nó. Thoughtworks Technology Radar (Vol. 34) là một trong những nơi đã lưu ý đến rủi ro này của phát triển có AI hỗ trợ; thuật ngữ này còn mới, nên các định nghĩa có thể khác nhau."),
        h3("Khi nào không hiểu mọi thứ cũng không sao"),
        p("Làm chủ code không có nghĩa là mọi lập trình viên hiểu mọi dòng. Một số code có thể là hộp đen với rủi ro thấp: client được sinh từ một API schema bạn kiểm soát, boilerplate có hợp đồng rõ ràng và kiểm thử ở ranh giới của nó, một script dùng một lần, một prototype bạn sẽ xóa. Hãy dành sự hiểu biết cho nơi mà một sự cố sẽ gây tổn hại: tiền và giá, quyền hạn, chấm điểm và tiến độ, mọi thứ chạm tới dữ liệu cá nhân. Module chuỗi ngày học là logic cốt lõi - nó quyết định những gì người học thấy là thành tích của mình - và nó đã bị đối xử như boilerplate."),

        h2("4. Dấu hiệu bạn đang tích lũy nó"),
        bullets([
            "**Không ai giải thích được diff.** Hỏi tác giả của một PR đã merge xem một nhánh của code hoạt động thế nào. \"Agent làm đấy, kiểm thử qua mà\" chính là dấu hiệu. Cách nhận ra: trong review, hỏi một câu \"chuyện gì xảy ra nếu...\" cho mỗi PR và xem nó có được trả lời mà không cần chạy gì không.",
            "**Mọi lỗi đều quay về agent.** Sự cố trong một module được sửa bằng cách prompt lại, không phải bằng cách đọc. Cách nhận ra: ghi chú on-call hoặc mô tả PR lặp đi lặp lại \"asked the agent to fix\" cho cùng một khu vực.",
            "**Review nhanh và im lặng.** Diff lớn được phê duyệt trong vài phút mà không có comment. Cách nhận ra: thời gian review trung vị so với kích thước diff trung vị, theo từng module, từ Git host của bạn.",
            "**Tác giả duy nhất là agent và người merge.** Không người nào viết hay viết lại logic trong module suốt nhiều tháng. Cách nhận ra: `git log --format=\"%an\"` cho thư mục đó.",
            "**Kiểm thử mã hóa những gì code làm, không phải những gì nó nên làm.** Được sinh ra cùng với code, chúng qua ngay từ khi được viết ra và bỏ sót những trường hợp không ai nghĩ tới (ở đây: mọi độ lệch khác 0). Cách nhận ra: grep trong kiểm thử các đầu vào quan trọng ở production.",
        ]),

        h2("5. Thói quen giữ nó ở mức thấp"),
        numbered([
            "**Giải thích lại trước khi merge.** Tác giả giải thích thay đổi bằng lời của chính mình, và reviewer yêu cầu họ dự đoán kết quả của một hai đầu vào trước khi chạy bất cứ thứ gì. Một dự đoán sai không phải thất bại của tác giả; đó là một lỗ hổng được tìm ra trước khi production tìm ra nó.",
            "**Diff nhỏ.** Giới hạn phạm vi của bài 8 cũng là giới hạn của sự hiểu: không ai tiếp thu được 540 dòng logic trong một lần review. Tách theo hành vi, và để các thay đổi cơ học trong PR riêng.",
            "**Ghi chú thiết kế.** Ba đến mười dòng cho mỗi thay đổi không tầm thường: vấn đề gì, cách tiếp cận nào, điều gì đã bị loại bỏ, bất biến nào phải giữ (\"một phiên học được tính vào ngày lịch địa phương của người học\"). Do con người viết, không phải sinh ra: viết nó chính là cách họ phát hiện mình đã hiểu hay chưa.",
            "**Luân phiên reviewer.** Nếu cùng một người review một module mọi lần, sự hiểu biết của họ là điểm lỗi duy nhất của cả team. Luân phiên lan tỏa mô hình về code sang nhiều người hơn.",
            "**Giữ logic cốt lõi ở mức con người hiểu được.** Với những phần rủi ro, một người viết hoặc viết lại phần lõi và để agent giúp với kiểm thử, trường hợp biên và phần kết nối xung quanh - hoặc viết lại code của agent cho đến khi họ giải thích được từng dòng. Chậm hơn vào ngày làm, nhưng nhanh hơn nhiều vào ngày có sự cố.",
        ]),
        h3("Ví dụ minh họa: một lần giải thích lại lẽ ra đã bắt được lỗi"),
        p("Reviewer của PR hồi tháng 7 chọn một đầu vào thực tế và yêu cầu tác giả dự đoán kết quả, bằng văn bản, trước khi ai đó chạy nó:"),
        code("text", `
Reviewer: A learner in Hanoi (tzOffsetMin = 420) submits at 2026-10-12T01:00:00Z.
          Which day does normalizeDay return?
Author:   01:00 UTC is 08:00 in Hanoi, so "2026-10-12".
Reviewer: Let's run it.
          > normalizeDay("2026-10-12T01:00:00Z", 420)
          '2026-10-11'
Author:   Then the subtraction goes the wrong way: the offset is minutes EAST of UTC,
          so local time is UTC + offset.`, "PR review thread"),
        p("Năm phút, và buổi review kết thúc với một kiểm thử ghim chặt hành vi cho một độ lệch khác 0 và một bản sửa mà tác giả giải thích được:"),
        code("typescript", `
// src/progress/streak/normalizeDay.ts
// Local calendar day of a session. tzOffsetMin = minutes EAST of UTC (Hanoi = 420).
export function normalizeDay(ts: string, tzOffsetMin: number): string {
    return new Date(Date.parse(ts) + tzOffsetMin * 60_000).toISOString().slice(0, 10);
}

// tests/progress/normalizeDay.test.ts
import { expect, it } from "vitest";
import { normalizeDay } from "../../src/progress/streak/normalizeDay";

it.each([
    ["2026-10-12T01:00:00Z", 420, "2026-10-12"],   // 08:00 Hanoi
    ["2026-10-11T17:30:00Z", 420, "2026-10-12"],   // 00:30 Hanoi, just after midnight
    ["2026-10-12T03:00:00Z", -300, "2026-10-11"],  // 22:00 the day before in UTC-5
])("normalizeDay(%s, %i) is %s", (ts, offset, day) => {
    expect(normalizeDay(ts, offset)).toBe(day);
});`, "normalizeDay.ts"),
        p("Làm cho thói quen dễ duy trì bằng một mục trong mẫu pull request, để nó là một phần của mọi PR của agent thay vì một quy tắc mọi người chỉ nhớ vào những ngày đẹp trời:"),
        code("text", `
## Explain-back (agent-assisted PRs)
- In my own words, this change ...
- The invariant it must keep: ...
- Reviewer's question and my prediction (written before running): ...
- What I would check first if this breaks in production: ...`, ".github/pull_request_template.md"),

        h2("6. Đo nó một chút"),
        p("Bạn không thể đo trực tiếp sự hiểu biết, và một dashboard hai mươi chỉ số sẽ tự trở thành một món nợ. Vài con số rẻ, xem mỗi tháng một lần cho mỗi module cốt lõi, là đủ để thấy xu hướng:"),
        bullets([
            "**Tỷ lệ giải thích lại đúng.** Trong các PR mà reviewer yêu cầu dự đoán, bao nhiêu lần dự đoán đúng? Ban đầu thấp cũng không sao - nghĩa là thói quen đang tìm ra lỗ hổng - nhưng nó nên tăng lên.",
            "**Số tác giả và reviewer là con người trong 90 ngày.** Từ `git log` và Git host: bao nhiêu người khác nhau đã viết hoặc review logic trong module. Một hoặc không người là một bus factor, dù độ bao phủ nói gì đi nữa.",
            "**Đọc-và-sửa so với prompt lại.** Với các sự cố trong module, bản sửa được tìm ra bằng cách đọc code hay bằng cách hỏi agent cho đến khi một kiểm thử chuyển xanh? Ghi chú on-call cho bạn câu trả lời trong một phút.",
            "**Review lớn mà nhanh.** Các PR vượt giới hạn diff của bạn được phê duyệt trong dưới mười phút. Một con số đếm, không phải mục tiêu - mỗi PR như vậy đáng được xem lại lần nữa.",
        ]),
        callout("warning", "Đừng biến các con số thành mục tiêu",
            "Chỉ số về khối lượng là dễ thu thập nhất và ít hữu ích nhất ở đây. \"Số dòng agent viết mỗi tuần\" giảm khi mọi người ngừng dùng agent, không phải khi họ hiểu nhiều hơn; độ bao phủ tăng khi kiểm thử được sinh ra cùng với code. Hãy đo xem mọi người có giải thích và sửa được code hay không, không phải có bao nhiêu code."),

        challenge("chal_quiz_acp_331"),

        h2("7. Lỗi thường gặp"),
        bullets([
            "**Coi độ bao phủ là sự hiểu biết.** Độ bao phủ 92% mà không ai giải thích được module. Cách nhận ra: hỏi xem kiểm thử assert gì cho các đầu vào quan trọng ở production; được bao phủ không giống với được kiểm tra.",
            "**Cấm agent sau sự cố.** Món nợ đến từ cách code được chấp nhận, không phải từ ai đã gõ nó. Cách nhận ra: cùng một pattern - diff lớn, review im lặng - quay lại với code từ những nguồn khác.",
            "**Giải thích lại cho có.** Tác giả dán bản tóm tắt thay đổi do chính agent viết. Cách nhận ra: yêu cầu một dự đoán cho một đầu vào mới trước khi chạy bất cứ thứ gì; một bản tóm tắt không trả lời được điều đó.",
            "**Chỉ một người duy nhất từng review module.** Sự hiểu biết có tồn tại, nhưng chỉ trong một cái đầu. Cách nhận ra: liệt kê reviewer theo thư mục trong 90 ngày gần nhất.",
            "**Sửa bằng cách prompt lại cho đến khi xanh.** Mỗi lần thử thay đổi code không ai hiểu để thỏa mãn các kiểm thử không mô tả yêu cầu. Cách nhận ra: một PR sửa lỗi mà tác giả không nói được dòng nào sai và vì sao.",
        ]),

        h2("8. Tóm tắt"),
        bullets([
            "Nợ nhận thức là code mà team chịu trách nhiệm về nó không giải thích được. Agent khiến việc tích lũy nó trở nên rẻ, kiểm thử xanh che giấu nó, và các sự cố thu nó kèm lãi.",
            "Hãy để ý các dấu hiệu: diff không ai giải thích được, lỗi chỉ agent mới sửa, PR lớn được review trong vài phút, module không có tác giả là con người.",
            "Giữ nó ở mức thấp bằng việc giải thích lại trước khi merge, diff nhỏ, ghi chú thiết kế ngắn, luân phiên reviewer và logic cốt lõi con người hiểu được - và theo dõi vài con số về việc giải thích và sửa, không phải về khối lượng.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Thoughtworks Technology Radar, Vol. 34 - thoughtworks.com/radar (tìm trong ấn bản này các mục về cognitive debt và AI-assisted development)",
            "Anthropic, tài liệu Claude Code: overview và best practices - code.claude.com/docs/en/overview",
            "Peter Naur, \"Programming as Theory Building\" (1985): thiết kế của một chương trình sống trong đầu những người đã xây dựng nó",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Chọn một module cốt lõi trong một dự án bạn làm mà một agent đã giúp xây dựng. Không mở code, hãy ghi ra cách nó xử lý hai trường hợp biên mà bạn cho là quan trọng; rồi đọc code và chạy nó với các đầu vào đó. Chỗ nào bạn sai, hãy viết một kiểm thử và một ghi chú thiết kế ba dòng. Sau đó chạy git log --format=\"%an\" trên thư mục và đếm số tác giả là con người của phần logic trong đó."),
    ],
});
