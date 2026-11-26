// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Sửa lỗi: cảnh báo đánh thức cả nhóm vô cớ",
    description:
        "Cảnh báo nộp bài gọi người trực mỗi khi hơn 1% request của một phút thất bại: 14 lần gọi trong một tuần, lần nào cũng là một đợt tăng vọt đã qua trước khi ai kịp mở laptop, trong khi một release lặng lẽ làm 0,8% bài nộp thất bại suốt năm ngày và tiêu 30% error budget. Bạn sẽ đọc nhật ký pager đối chiếu với SLO, thấy vì sao nâng ngưỡng hay thêm for: 5m không sửa được cả hai vấn đề, thay rule bằng chính sách burn rate nhiều cửa sổ, và chứng minh nó trên các tuần đã ghi trước khi đưa lên production.",

    scenario: {
        role: "Lập trình viên backend, buổi retrospective on-call, nền tảng học CodeDev",
        problem:
            "Sáng thứ Hai, buổi bàn giao trực on-call hằng tuần. Tuần trước cảnh báo SubmitErrorRateHigh gọi người trực 14 lần, hai lần vào ban đêm; mỗi lần gọi tự tắt một phút sau, và kỹ sư trực ghi \"spike, no action\" cho từng lần. Không ai được gọi về release 2026.10.21-2 ra lúc 09:00 thứ Tư: từ đó bộ chấm bài timeout trên 0,8% bài nộp có hơn 40 ca kiểm thử, và người học gửi ticket \"bài nộp của tôi thất bại nhưng chạy trên máy thì đạt\" suốt cả tuần. Panel SLO của POST /submissions cho thấy còn 41% error budget 28 ngày vào thứ Hai và còn 10% vào tối Chủ nhật. Kỹ sư trực chỉ xin một điều: một cảnh báo gọi người trực khi người học bị ảnh hưởng và im lặng khi họ không bị.",
    },

    content: [
        h2("1. Sự cố: 14 lần gọi, không hành động nào, một rò rỉ thầm lặng"),
        p("Cảnh báo đã có từ khi endpoint nộp bài ra mắt. Nó ngắn và dễ đọc, đó là lý do không ai đặt câu hỏi về nó:"),
        code("yaml", `
# prometheus/rules/submit-alerts.yml (in production since 2025)
- alert: SubmitErrorRateHigh
  expr: |
    sum(rate(http_server_request_duration_seconds_count{
      http_request_method="POST", http_route="/submissions",
      http_response_status_code=~"5.."}[1m]))
    /
    sum(rate(http_server_request_duration_seconds_count{
      http_request_method="POST", http_route="/submissions"}[1m]))
    > 0.01
  labels:
    severity: page`, "submit-alerts.yml"),
        p("Đây là nhật ký pager tuần trước, từ thứ Hai 2026-10-19 đến Chủ nhật 2026-10-25, kèm ghi chú của người trực:"),
        code("text", `
fired             resolved          value   requests in that minute   note
Mon 10:12         Mon 10:13         3.1%    424                       spike, no action
Mon 22:40         Mon 22:41         3.0%    231                       spike, no action
Tue 03:05         Tue 03:06         3.1%    130                       spike, no action (woken up)
Tue 15:31         Tue 15:32         3.2%    568                       spike, no action
Wed 09:02         Wed 09:03         3.1%    352                       spike, no action
Wed 13:47         Wed 13:48         3.0%    560                       spike, no action
... 7 more, all resolved after 1 minute, all "spike, no action"
Sun 19:44         Sun 19:45         3.0%    428                       spike, no action

POST /submissions, error ratio (5xx + slower than 2 s) per day
Mon 0.09%   Tue 0.08%   Wed 0.66%   Thu 0.77%   Fri 0.80%   Sat 0.81%   Sun 0.79%
error budget left (28 days, 99.5%): Mon 41% ... Sun 10%`, "pager-log-week-43.txt"),
        p("Hai thất bại trong một tuần, theo hai hướng ngược nhau. Cảnh báo **quá nhạy**: nó gọi người trực 14 lần vì những sự kiện không cần làm gì. Và nó **mù**: thay đổi thực sự gây hại cho người học không bao giờ vượt vạch của nó, vì 0,8% nằm dưới 1% trong từng phút một, bất kể nó kéo dài bao nhiêu phút liên tiếp."),

        h2("2. Đọc bằng chứng: mỗi thất bại tốn bao nhiêu"),
        p("Hãy đưa cả hai về đơn vị mà SLO dùng, số request thất bại, và so chúng với budget khoảng 62.000 request thất bại mỗi 28 ngày (bài 10):"),
        bullets([
            "**14 đợt tăng vọt:** mỗi đợt làm thất bại từ 4 đến 18 request trong một phút duy nhất. Cộng lại là 165 request thất bại: khoảng 0,3% budget, rải ra trong một tuần. Đợt nào cũng có thật (một lần sandbox khởi động lại, một lần failover database chậm), và đợt nào cũng đã qua trước khi con người kịp hành động.",
            "**Rò rỉ chậm:** từ 09:00 thứ Tư, 0,8% request của mỗi phút thất bại. Trên khoảng 2,4 triệu request trong năm ngày, đó là khoảng 18.700 bài nộp thất bại: 30% của cả budget 28 ngày, gấp trăm lần cái giá của các đợt tăng vọt, mà không ai được gọi và không ticket nào được mở.",
            "**Các lần gọi ban đêm:** lúc 03:05 endpoint thấy khoảng 130 request một phút, nên 4 lần lỗi đã là 3%. Ở traffic thấp, một tỷ lệ của một phút phần lớn là nhiễu.",
        ]),
        p("Vậy là rule gọi người trực vì các sự kiện rẻ và phớt lờ sự kiện đắt. Đó không phải một ngưỡng cần tinh chỉnh; đó là câu hỏi sai. Một tỷ lệ lỗi của một phút hỏi \"phút này trông có tệ không?\". Câu hỏi một cảnh báo nên hỏi là \"**error budget có đang bị tiêu đủ nhanh để ai đó phải hành động không, và nó có còn đang xảy ra không?**\", đúng là thứ một rule burn rate đo."),
        callout("info", "Triệu chứng, không phải nguyên nhân",
            "Cảnh báo burn rate là cảnh báo theo triệu chứng: chúng kích hoạt khi người học bị ảnh hưởng, bất kể nguyên nhân. Hãy giữ vài cảnh báo theo nguyên nhân cho những vấn đề sẽ gây hại cho người học về sau nhưng hiện thì chưa (một ổ đĩa đầy 90%, một chứng chỉ hết hạn sau 7 ngày), và gửi chúng dưới dạng ticket, không phải lần gọi người trực."),

        h2("3. Vì sao các cách sửa nhanh không hiệu quả"),
        p("Trước khi buổi retro kết thúc, ba cách sửa nhanh được đề xuất. Hãy thử từng cách với cả hai thất bại của tuần:"),
        bullets([
            "**Nâng ngưỡng lên 5%.** Các đợt tăng vọt 3% thôi gọi người trực. Rò rỉ 0,8% còn nằm xa dưới vạch hơn nữa, và một lỗi một phần 4% có thật kéo dài cả buổi chiều giờ cũng thành vô hình. Nó đổi nhiễu lấy mù.",
            "**Thêm `for: 5m`.** Cảnh báo phải giữ đúng trong năm phút (năm lần đánh giá ở chu kỳ 1 phút) rồi mới kích hoạt, nên các đợt tăng vọt một phút thôi gọi người trực. Rò rỉ vẫn dưới 1% và vẫn vô hình, mọi sự cố ngừng dịch vụ thật gọi người trực chậm hơn năm phút, và một sự cố tụt xuống dưới 1% trong một phút sẽ bắt đầu lại năm phút chờ.",
            "**Dùng cửa sổ dài hơn, `[1h] > 0.01`.** Các đợt tăng vọt biến mất trong trung bình theo giờ. Rò rỉ (0,8%) vẫn không bao giờ vượt 1%, và sau một sự cố thật cảnh báo tiếp tục kích hoạt tới một giờ sau bản sửa, vì không có gì nói \"nó đã dừng\".",
        ]),
        p("Mỗi cách sửa vặn một núm của một rule chỉ có một cửa sổ và một ngưỡng. Tuần đó cần ít nhất hai hành vi khác nhau: một phản ứng nhanh, ồn ào với một burn lớn và một phản ứng chậm, lặng lẽ với một burn nhỏ. Đó là chính sách nhiều cửa sổ, nhiều burn rate ở bài 11."),
        callout("warning", "Khi nào không nên đổi cảnh báo",
            "Nếu các lần gọi người trực đều hành động được (mỗi lần là một sự cố thật mà ai đó đã sửa), cách sửa sẽ nằm ở service, không phải ở cảnh báo. Hãy đổi một cảnh báo vì bằng chứng về chính cảnh báo đó: lần gọi không có hành động, sự cố không có lần gọi. Đừng đổi nó vì một tuần toàn sự cố thật là khó chịu."),

        challenge("chal_quiz_otl_431"),

        h2("4. Cách sửa: thay rule bằng chính sách"),
        p("Bản thay thế theo chính sách khởi đầu mà SRE Workbook khuyến nghị, với SLO ở bài 10 (99,5% request nộp bài hợp lệ là tốt, 28 ngày trượt) và tối thiểu 100 request trong mỗi cửa sổ:"),
        code("text", `
rule      severity  burn rate > factor in BOTH windows    long window   short window
burn-1h   page      14.4                                 60 min        5 min
burn-6h   page      6                                    360 min       30 min
burn-3d   ticket    1                                    4,320 min     360 min

burn rate = (bad / total) / (1 - 0.995); a rule is checked only when both windows hold >= 100 requests`, "new-policy.txt"),
        p("Hãy kiểm tra chính sách với tuần đó trước khi viết bất kỳ dòng code nào:"),
        bullets([
            "**Một đợt tăng vọt một phút 3%** nâng tỷ lệ lỗi 1 giờ lên khoảng 3% / 60 = 0,05%. burn-1h cần 7,2% trên cả giờ: còn xa lắm. Không gọi người trực.",
            "**Rò rỉ 0,8%** là một burn rate 1,6. Quá chậm với cả hai rule gọi người trực, nhưng trên 1: khi rò rỉ đã phủ đủ phần của cửa sổ 3 ngày, và chừng nào 6 giờ gần nhất còn cho thấy nó, burn-3d mở một ticket. Đó là mức độ nghiêm trọng đúng: ở tốc độ này budget sẽ trụ được 17,5 ngày, nên có thời gian để sửa trong giờ làm việc, nhưng không có thời gian để phớt lờ.",
            "**Một đợt tăng vọt ban đêm** gồm 4 lần lỗi trên 130 request: cửa sổ 5 phút chứa khoảng 650 request và cửa sổ 1 giờ hầu như không nhúc nhích. Không gọi người trực. Trên một endpoint vắng hơn, với 15 request một phút, cửa sổ 5 phút sẽ chứa ít hơn 100 request, và burn-1h hoàn toàn không thể kích hoạt vì một nhúm lần lỗi.",
            "**Một sự cố ngừng dịch vụ thật** 30% trong 25 phút: burn-1h kích hoạt sau khoảng 15 phút và tắt trong vòng khoảng 5 phút sau khi phục hồi (bài 11).",
        ]),
        h3("Chứng minh trên các tuần đã ghi trước khi đưa lên production"),
        p("Một chính sách trông đúng trên giấy vẫn có thể làm bạn bất ngờ trên traffic thật. Recorder đã lưu sẵn số request nộp bài tốt và xấu theo từng phút, nên team phát lại các tuần trước qua rule cũ và rule mới rồi so output với những gì họ biết đã xảy ra. Một lần backtest trên bốn tuần trước tuần này trông như sau:"),
        code("text", `
$ npx tsx scripts/replay-alerts.ts --from 2026-09-21 --to 2026-10-18
weeks 39-42 (40,320 minutes)       old rule (1 min > 1%)    new policy
pages                              52                       2
tickets                            0                        1
known incidents paged              2 of 2                   2 of 2
pages with "no action" in the log  50                       0
median time to page, real outage   1 min                    11 min`, "backtest.txt"),
        p("Hãy đọc dòng cuối một cách trung thực: chính sách mới gọi người trực muộn hơn với một sự cố thật, khoảng mười phút với một lỗi 30-40%. Đó là cái giá của việc không gọi người trực vì các đợt tăng vọt, và đó là lý do cửa sổ ngắn 5 phút và hệ số 14,4 được chọn như vậy. Nếu mười phút là quá chậm với một endpoint, câu trả lời là một SLO chặt hơn hoặc một SLI có traffic cao hơn, không phải một ngưỡng một phút."),
        p("Sau đó các file rule thay đổi trong một pull request: cảnh báo cũ bị xóa (giữ cả hai nghĩa là nhiễu vẫn còn), các recording rule và cảnh báo burn rate ở bài 11 được thêm vào, và mỗi cảnh báo có một link runbook. `promtool test rules` chạy trong CI với một sự cố giả lập và một đợt tăng vọt giả lập, nên một chỉnh sửa về sau làm hỏng một trong hai hành vi sẽ làm build thất bại."),

        h2("5. Sửa công cụ phát lại"),
        p("Công cụ phát lại mà team dùng cho backtest vẫn cài đặt rule cũ. Logic thông báo của nó ổn; rule nó đánh giá thì không. Hãy sửa nó theo chính sách ở trên, và dùng các tuần đã ghi trong các bài kiểm thử (các đợt tăng vọt, một sự cố ngừng dịch vụ, một burn chậm, traffic thấp ban đêm) để kiểm tra rằng nó gọi người trực, mở ticket và im lặng đúng lúc."),

        challenge("chal_coding_otl_432"),

        h2("6. Cách kiểm chứng cảnh báo mới"),
        bullets([
            "**Backtest trước khi đưa lên production.** Phát lại ít nhất bốn tuần gần đây: mọi sự cố đã biết phải gọi người trực hoặc mở ticket, và mọi lần gọi phải là lần mà kỹ sư trực đồng ý là xứng đáng.",
            "**Đo cảnh báo, không chỉ service.** Theo dõi số lần gọi mỗi tuần, tỷ trọng lần gọi có hành động trong nhật ký, và thời gian từ lúc một sự cố đã biết bắt đầu đến lần gọi. Sau thay đổi, hai số đầu phải dịch nhiều và số thứ ba chỉ dịch một chút.",
            "**Tiêm một lỗi trên staging.** Một lỗi 30% với traffic giả lập trên mức tối thiểu phải gọi người trực trong khoảng 15 phút và tắt trong khoảng 5 phút sau khi bạn dừng nó; một phút lỗi đơn lẻ không được gọi người trực.",
            "**Theo dõi hàng đợi ticket.** Một rule ticket chỉ có tác dụng nếu có người đọc ticket. Hãy đặt ticket của burn-3d lên bảng của team với một người phụ trách, nếu không chúng im lặng chẳng khác gì không có cảnh báo.",
            "**Review sau hai tuần.** Đọc mọi lần gọi và mọi ticket của chính sách mới ở buổi bàn giao trực on-call kế tiếp, và giữ script backtest trong repository để thay đổi kế tiếp bắt đầu từ dữ liệu.",
        ]),

        h2("7. Lỗi thường gặp"),
        bullets([
            "**Tinh chỉnh ngưỡng của một rule tức thời.** Bất kỳ ngưỡng một cửa sổ nào cũng đổi nhiễu lấy mù. Cách nhận ra: ngưỡng đã bị đổi nhiều lần và team vẫn phàn nàn về cả các lần gọi lẫn các sự cố bị bỏ lỡ.",
            "**Dùng `for:` làm cách sửa nhiễu.** Nó giấu các đợt tăng vọt và làm chậm mọi lần gọi thật mà không bắt được các burn chậm. Cách nhận ra: `for: 5m` hoặc dài hơn trên một cảnh báo gọi người trực có biểu thức dùng cửa sổ một phút.",
            "**Giữ cảnh báo cũ \"phòng khi cần\".** Cả hai rule đều kích hoạt, nhiễu vẫn còn, và không ai tin cái nào. Cách nhận ra: hai cảnh báo trên cùng endpoint và SLI với cửa sổ khác nhau và cùng mức độ nghiêm trọng.",
            "**Gọi người trực theo rule chậm.** Một burn 1x trên 3 ngày lúc 03:00 không thể được sửa nhanh hơn so với lúc 09:00. Cách nhận ra: các lần gọi ban đêm từ burn-3d; hãy biến nó thành ticket.",
            "**Quên traffic thấp.** Không có số request tối thiểu, vài lần lỗi ban đêm vẫn gọi người trực. Cách nhận ra: những lần gọi ban đêm mà các cửa sổ chứa vài chục request.",
        ]),

        h2("8. Tóm tắt"),
        numbered([
            "Một cảnh báo là sai khi các lần gọi của nó không cần hành động nào hoặc các sự cố thật không gọi người trực; một ngưỡng một phút mắc cả hai, vì nó đo một phút thay vì error budget.",
            "Nâng ngưỡng, thêm for: hay kéo dài cửa sổ duy nhất, mỗi cách sửa được một phía và làm hỏng phía kia; chính sách nhiều cửa sổ, nhiều burn rate gọi người trực với các burn nhanh, mở ticket với các burn chậm và cần một số request tối thiểu.",
            "Phát lại các tuần đã ghi qua rule cũ và rule mới trước khi đưa lên production, xóa cảnh báo cũ, và đo chính cảnh báo: số lần gọi mỗi tuần, số hành động trên mỗi lần gọi, thời gian đến lần gọi với các sự cố thật.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Google SRE Workbook, chương \"Alerting on SLOs\": các phương án cảnh báo từ một ngưỡng duy nhất đến cảnh báo nhiều cửa sổ, nhiều burn rate, và các service có traffic thấp - sre.google/workbook/alerting-on-slos/",
            "Tài liệu Prometheus: alerting rules (mệnh đề for) và promtool test rules",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Chọn một cảnh báo khác mà team bạn (hoặc CodeDev) sở hữu. Export một tháng các lần kích hoạt của nó và gắn nhãn mỗi lần là \"có hành động\" hoặc \"không hành động\", liệt kê các sự cố của tháng đó mà nó không bắt được, và viết một đề xuất dài một trang: SLI và SLO nó nên theo, các rule burn rate, và lần backtest bạn sẽ chạy trước khi chuyển."),
    ],
});
