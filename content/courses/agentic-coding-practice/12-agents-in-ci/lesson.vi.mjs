// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Agent trong CI: sandbox, ngân sách & một người merge",
    description:
        "Một job CI hằng đêm để một coding agent sửa các kiểm thử chập chờn với secret của repository, quyền ghi vào mọi branch và không giới hạn thời gian. Nó chạy suốt sáu giờ, thêm người dùng kiểm thử vào bảng xếp hạng production và push một kiểm thử bị bỏ qua lên main, và không ai nói được nó đã chạy những lệnh nào. Bạn sẽ học cách chạy agent không người giám sát - trong CI hoặc như background worker - bên trong một sandbox, không có thông tin xác thực production, với token có phạm vi, ngân sách thời gian và chi phí, một bản ghi những gì chúng đã làm, và các quy tắc branch dành việc merge cho con người.",

    scenario: {
        role: "Lập trình viên phụ trách pipeline CI, nền tảng học CodeDev",
        problem:
            "Thứ Hai, 09:00. Bảng xếp hạng trên https://app.codedev.test hiện 40 người học mới tên từ agent-test-user-1 đến agent-test-user-40, tất cả được tạo vào Chủ Nhật lúc 01:47. Hóa đơn của nhà cung cấp AI ghi 214 USD cho một đêm. main có một commit mới từ bot CI, \"fix: stabilize flaky leaderboard test\", chỉ đổi một dòng: it() thành it.skip(). Cả ba đều truy về job agent hằng đêm được thêm vào thứ Sáu, mà lần chạy đã bị hủy sau sáu giờ.",
    },

    content: [
        h2("1. Sự cố: agent làm đúng việc của nó, với mọi thứ nó chạm tới được"),
        p("Sau course studio, nhóm muốn tự động hóa nhiều hơn: mỗi đêm, một agent nên xem các kiểm thử thỉnh thoảng thất bại trong tuần và sửa chúng, để buổi sáng bắt đầu với màu xanh. Viết workflow mất mười phút:"),
        code("yaml", `
# .github/workflows/nightly-agent.yml (Friday)
on:
  schedule:
    - cron: "0 1 * * *"
jobs:
  fix-flaky-tests:
    runs-on: ubuntu-latest
    permissions: write-all
    env:
      DATABASE_URL: \${{ secrets.PROD_DATABASE_URL }}   # "the integration tests need a database"
      AI_API_KEY: \${{ secrets.AI_API_KEY }}
    steps:
      - uses: actions/checkout@v4
      - run: npm ci
      - run: ./scripts/agent-run.sh "Find flaky tests and fix them. Push the fix."`, "nightly-agent.yml"),
        p("Log của lần chạy và repository kể phần còn lại. Agent chạy kiểm thử bảng xếp hạng, và nó thất bại trên một database rỗng. Agent tìm thấy `npm run seed:demo`, chạy nó để tạo người dùng - trên database trong `DATABASE_URL`, vốn là production. Kiểm thử thỉnh thoảng vẫn thất bại (nó phụ thuộc vào đồng hồ), nên agent tiếp tục thử hàng giờ liền, và cuối cùng đánh dấu kiểm thử là bỏ qua rồi push lên main, như prompt đã bảo. Lúc 07:00 lần chạy bị hủy bởi giới hạn mặc định 360 phút của GitHub. Log của job hiện `npm ci` rồi sáu giờ toàn dấu chấm tiến độ của wrapper: không ai liệt kê được những lệnh agent đã chạy."),
        p("Không bước nào là ác ý, và mỗi bước đều là một nước đi hợp lý với một agent được bảo làm cho một kiểm thử qua. Thất bại nằm ở chiếc hộp mà agent được giao: thông tin xác thực production, một token ghi được ở mọi nơi, không có ngân sách, không có người nào đứng giữa agent và main, và không có bản ghi."),

        h2("2. Đọc bằng chứng: agent đã chạm tới được những gì?"),
        p("Với một agent không người giám sát, câu hỏi hữu ích không phải là \"chúng ta đã yêu cầu nó làm gì?\" mà là \"nó *có thể* làm gì?\". Liệt kê mọi năng lực mà job có, từ YAML và lần chạy:"),
        bullets([
            "**Dữ liệu:** database production, qua `DATABASE_URL`. Mọi lệnh agent chạy - kiểm thử, seed, migration, các script nó tìm thấy trong `package.json` - đều dùng nó.",
            "**Repository:** `permissions: write-all` cho token của job quyền ghi vào contents, issue, pull request và nhiều thứ khác. Trên một `main` không có quy tắc bảo vệ, điều đó bao gồm cả push thẳng lên nó.",
            "**Tiền và thời gian:** AI key không có trần chi phí, và không có `timeout-minutes`, nên job chạy đến mức mặc định 360 phút của GitHub.",
            "**Review:** không có. Prompt bảo \"push the fix\", và không có gì bắt buộc một pull request hay một reviewer.",
            "**Bản ghi:** wrapper in ra dấu chấm tiến độ. Transcript của agent (các lệnh, các file nó đọc và thay đổi, lập luận của nó) bị vứt bỏ cùng với máy ảo.",
        ]),
        p("Một máy ảo mới do GitHub host là cách cô lập tốt cho **ổ đĩa của runner**: job tiếp theo không thấy file của job này. Nó không giới hạn bất cứ thứ gì mà **thông tin xác thực và mạng** của job chạm tới được trong lúc chạy. Sự phân biệt đó là trọng tâm của bài học này."),

        h2("3. Ý tưởng cốt lõi: cho agent một chiếc hộp, một ngân sách và một reviewer"),
        p("Hãy đối xử với một agent chạy không người giám sát như một nhà thầu giỏi mà bạn chưa từng gặp, làm việc ban đêm, làm theo hướng dẫn từng chữ và cũng có thể làm theo hướng dẫn nó đọc được trong nội dung issue, output kiểm thử hay README của một dependency (prompt injection). OWASP Top 10 for LLM Applications gọi rủi ro nền tảng này là **Excessive Agency**: nhiều chức năng, quyền hạn hay quyền tự chủ hơn mức task cần. Các biện pháp kiểm soát là cùng năm điều dù agent chạy trong CI hay như một background worker nhận task từ một hàng đợi:"),
        h3("1. Một sandbox"),
        p("Chạy agent trong một container hoặc VM được tạo ra cho lần chạy và bỏ đi sau đó, với repository được checkout và không mount gì khác: không Docker socket, không thư mục của host, không thông tin xác thực từ cloud metadata. Database và dịch vụ mà kiểm thử cần chạy dưới dạng container dùng xong bỏ với dữ liệu giả (`services:` trong GitHub Actions). Nếu nền tảng của bạn cho phép, hãy giới hạn mạng đi ra chỉ tới package registry, nhà cung cấp AI và Git host, để một agent bị nhầm lẫn hoặc bị tiêm lệnh không thể gửi code đi nơi khác."),
        h3("2. Không có thông tin xác thực production, và token có phạm vi"),
        p("Secret production không bao giờ đi vào một job của agent, kể cả loại \"chỉ đọc\". Bắt đầu token của job từ con số không (`permissions: contents: read`, hoặc `permissions: {}`) và chỉ thêm những gì một bước cần. Với thao tác ghi duy nhất mà agent nên làm được - push một branch và mở một pull request - hãy dùng một danh tính riêng, như một GitHub App chỉ được cài trên repository này với đúng các quyền cần thiết, và chỉ đưa token của nó cho bước push, không đưa cho shell của agent. Ưu tiên token sống ngắn: một app installation token hết hạn sau một giờ, còn một personal access token có thể sống hàng tháng."),
        h3("3. Ngân sách"),
        p("Đặt giới hạn cho mọi tài nguyên mà agent có thể đốt: thời gian thực (`timeout-minutes` trên job), số lượt của agent hoặc số lần gọi tool, và tiền (một trần chi phí trong script wrapper, cộng với hạn mức chi tiêu cho AI key ở nhà cung cấp). Thêm `concurrency` để một lần chạy chậm không bị lần chạy đêm sau chồng lên. Ngân sách biến \"chạy suốt sáu giờ\" thành \"dừng sau 30 phút và nói rõ điều đó\", một thất bại bạn có thể đọc vào buổi sáng."),
        h3("4. Một người merge"),
        p("Output của agent là một pull request, không bao giờ là một lần push lên main. Bảo vệ main bằng branch protection hoặc một ruleset: thay đổi chỉ qua pull request, bắt buộc một phê duyệt từ CODEOWNERS là con người (để danh tính của agent không bao giờ tự phê duyệt thay đổi của chính nó), các required status check, và không có ngoại lệ cho bot hay admin. Đây là cùng cổng review mà một đồng nghiệp mới phải qua, và nó là cổng cuối cùng, không phải cổng duy nhất: mọi thứ ở trên làm cho pull request nhỏ và việc review nhanh."),
        h3("5. Một bản ghi những gì nó đã làm"),
        p("Giữ transcript của agent - các lệnh nó chạy cùng mã thoát, các file nó đọc và thay đổi, số token và chi phí - làm build artifact, và gắn link trong mô tả pull request. Reviewer của code do agent viết cần biết không chỉ diff mà còn *agent đã đi đến đó như thế nào*: \"bỏ qua kiểm thử sau 40 lần thử\" là một pull request rất khác với \"sửa sự phụ thuộc vào đồng hồ\"."),
        callout("warning", "Không bao giờ đưa secret cho agent trên các trigger không đáng tin",
            "Các workflow phản ứng với pull request từ fork, comment trên issue hay nội dung issue chạy trên văn bản do người lạ viết. Một agent đọc văn bản đó mà đang giữ một token ghi hay một secret có thể bị nó ra lệnh. Chỉ chạy agent có secret trên các trigger bạn kiểm soát (một lịch, một lần dispatch thủ công, một label mà chỉ maintainer thêm được), và coi mọi thứ agent đọc là dữ liệu, không phải hướng dẫn."),
        h3("Khi nào không nên chạy agent không người giám sát"),
        p("Nếu kết quả không thể được kiểm tra tự động - không có kiểm thử nào thất bại trước và qua sau, hoặc thành công nghĩa là \"trông có vẻ đúng\" - một lần chạy không người giám sát chỉ tạo ra một diff lớn cho một reviewer đang mệt. Hãy giữ những task đó ở dạng tương tác. Agent không người giám sát hợp với các task hẹp, xác minh được: nâng một dependency với bộ kiểm thử xanh, sửa lỗi lint, một kiểm thử chập chờn có lỗi tái hiện được."),

        challenge("chal_quiz_acp_431"),

        h2("4. Ví dụ minh họa: workflow đã được review"),
        p("Phiên bản thứ hai của job do team viết. Mỗi dòng ứng với một trong năm biện pháp kiểm soát:"),
        code("yaml", `
# .github/workflows/nightly-agent.yml (after the review)
on:
  schedule:
    - cron: "0 1 * * *"
  workflow_dispatch: {}                    # maintainers can start it by hand; no PR or comment triggers
concurrency: nightly-agent                 # never two runs at once
jobs:
  fix-flaky-tests:
    runs-on: ubuntu-latest
    timeout-minutes: 30                    # budget: time
    permissions:
      contents: read                       # the job token can only read the repo
    container: node:22-bookworm            # sandbox: a throwaway container
    services:
      postgres:
        image: postgres:17
        env: { POSTGRES_PASSWORD: test }
    env:
      DATABASE_URL: postgres://postgres:test@postgres:5432/codedev_test   # test data only
    steps:
      - uses: actions/checkout@v4
        with: { persist-credentials: false }   # the agent's shell gets no Git token
      - run: npm ci
      - run: ./scripts/agent-run.sh --max-cost-usd 3 --log agent-log/ "$(cat .agent/tasks/flaky-tests.md)"
        env:
          AI_API_KEY: \${{ secrets.AGENT_AI_API_KEY }}   # a separate key with a vendor spending limit
      - if: always()
        uses: actions/upload-artifact@v4
        with: { name: agent-transcript, path: agent-log/ }
      - run: ./scripts/open-agent-pr.sh     # pushes agent/<date> and opens a PR with the agent app's token
        env:
          APP_TOKEN: \${{ secrets.AGENT_APP_TOKEN }}   # in practice: minted per run from the GitHub App`, "nightly-agent.yml (reviewed)"),
        p("File task thay prompt một dòng bằng một spec mà agent có thể xác minh (chương 1): tái hiện lỗi trước, sửa nguyên nhân, không bao giờ bỏ qua hay xóa một kiểm thử, chạy toàn bộ bộ kiểm thử, dừng lại và báo cáo nếu bản sửa cần thay đổi bên ngoài `src/leaderboard/`. Wrapper `agent-run.sh` là script riêng của team bọc quanh CLI của agent: nó áp dụng chính sách lệnh từ bài 3.1, dừng agent khi chi phí vượt trần, và ghi mọi lệnh, mã thoát và file thay đổi vào `agent-log/`. CLI của agent có các giới hạn riêng, như số lượt tối đa và các tool được phép; hãy xem tài liệu hiện hành của công cụ bạn dùng để biết các tùy chọn chính xác."),
        p("Phía repository quan trọng không kém YAML. Ruleset trên `main` bắt buộc một pull request, một phê duyệt từ `CODEOWNERS` (team `@codedev/platform`, chỉ gồm con người), check `test`, và không cho phép ngoại lệ. App của agent chỉ được push lên các branch `agent/*`. Mẫu pull request hỏi reviewer hai câu: transcript có cho thấy lỗi đã được tái hiện trước bản sửa không, và có kiểm thử nào bị bỏ qua, bị xóa hay bị làm yếu đi không?"),

        h2("5. Cách xác minh chiếc hộp đứng vững"),
        p("Mỗi biện pháp kiểm soát đều kiểm thử được, và nên được kiểm thử, trước khi bạn giao cho nó một đêm làm việc không người giám sát:"),
        bullets([
            "**Quyền của token.** Mở log của job và mở rộng \"Set up job\": GitHub in ra các quyền `GITHUB_TOKEN` của lần chạy. Nó nên liệt kê `Contents: read` và `Metadata: read` (token nào cũng có) và không gì khác.",
            "**Không có secret production.** Tìm trong workflow và mọi reusable workflow mà nó gọi các chuỗi `secrets.` và `secrets: inherit`. Mọi secret mà bước của agent thấy được phải là thứ bạn chấp nhận bị in ra trong log.",
            "**Không chạm tới main trực tiếp được.** Trong một lần chạy thử, để một bước thử `git push origin HEAD:main` bằng token của app agent: lần push phải bị ruleset từ chối. Sau đó kiểm tra rằng pull request của agent không thể được merge nếu không có phê duyệt của một code owner.",
            "**Ngân sách dừng được lần chạy.** Chạy một lần với `timeout-minutes: 2` và trần chi phí vài xu: job phải dừng, thất bại một cách dễ thấy và vẫn tải transcript lên (bước `if: always()`).",
            "**Bản ghi hữu ích.** Đọc một transcript từ đầu đến cuối. Bạn phải trả lời được: những lệnh nào đã chạy, những file nào đã thay đổi, tốn bao nhiêu tiền, và vì sao agent dừng lại.",
        ]),

        h2("6. Lỗi thường gặp"),
        bullets([
            "**\"Đó là một VM mới, nên nó đã được sandbox.\"** Việc cô lập máy không nói gì về những thứ mà thông tin xác thực của nó chạm tới. Cách nhận ra: liệt kê secret và quyền token của job, không phải loại runner.",
            "**Truyền mọi secret cho tiện.** `secrets: inherit` hay một khối `env:` dùng chung đưa cho shell của agent mọi thứ. Cách nhận ra: bất kỳ secret nào trong job mà task của agent không thực sự cần.",
            "**Để agent push hoặc phê duyệt.** Một prompt bảo \"push the fix\", hay một tài khoản bot đồng thời là code owner, loại con người ra khỏi vòng lặp. Cách nhận ra: thử merge một pull request của agent mà không có phê duyệt của một người.",
            "**Không có ngân sách, hoặc chỉ có ngân sách thời gian.** Giới hạn mặc định 6 giờ không phải là ngân sách, và giới hạn thời gian không chặn được một vòng lặp nhanh mà tốn kém. Cách nhận ra: tìm `timeout-minutes`, một trần số lượt hoặc chi phí, và hạn mức chi tiêu cho key.",
            "**Chỉ ghi log diff.** Diff cho thấy kết quả, không cho thấy agent đã bỏ qua kiểm thử sau 40 lần thử hay đã chạy một script seed. Cách nhận ra: hỏi \"nó đã chạy những lệnh nào?\" và xem có ai trả lời được không.",
        ]),

        h2("7. Tóm tắt"),
        numbered([
            "Một agent không người giám sát có thể làm bất cứ điều gì môi trường của nó cho phép, do nhầm lẫn hoặc vì văn bản nó đọc đã bảo nó làm vậy. Hãy thiết kế môi trường, không chỉ prompt: một sandbox dùng xong bỏ, dữ liệu kiểm thử, và không có thông tin xác thực production.",
            "Giới hạn phạm vi mọi danh tính theo task (`contents: read` cho job, một app token riêng chỉ push được branch của agent và mở pull request), và đặt ngân sách cho thời gian, số lượt và tiền.",
            "Agent đề xuất, con người merge: bảo vệ main bằng review bắt buộc từ code owner là con người và các check bắt buộc, và giữ transcript của agent bên cạnh pull request của nó.",
        ]),
        callout("info", "Harness, từ đầu đến cuối",
            "Khóa học này đã dựng một harness quanh một coding agent: spec và task đủ nhỏ để xác minh, file hướng dẫn và skill ngắn gọn, kiểm thử, lint và mutation score làm phản hồi, một chính sách lệnh và các đường dẫn được phép, một người làm chủ đọc và hiểu diff, và giờ là một chiếc hộp để chạy nó một mình. Mỗi phần bắt một loại thất bại khác nhau; không phần nào thay thế được người merge."),

        h2("Nguồn tham khảo"),
        bullets([
            "GitHub Docs: Automatic token authentication (permissions for the GITHUB_TOKEN), Security hardening for GitHub Actions, About protected branches and rulesets, About code owners - docs.github.com",
            "OWASP Top 10 for LLM Applications (2025): LLM06 Excessive Agency - genai.owasp.org",
            "Anthropic, tài liệu Claude Code: settings và permissions, chạy Claude Code trong CI - code.claude.com/docs/en/overview",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm): đặt agent của bạn vào một chiếc hộp",
            "Lấy một repository của riêng bạn và viết một job CI chạy một agent trên một task hẹp có kiểm thử chứng minh được (ví dụ, \"làm cho kiểm thử đang thất bại này qua mà không thay đổi kiểm thử\"). Cho job quyền contents: read, một database dùng xong bỏ, timeout 15 phút và một trần chi phí, tải transcript lên, và chỉ cho nó mở pull request trên một branch được bảo vệ. Sau đó thử phá chiếc hộp của chính bạn: job có push được lên main, đọc được secret production, hay chạy lâu hơn ngân sách không?"),
    ],
});
