// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Xác minh artifact theo digest đã ký",
    description:
        "Production đã chạy một bundle web mà staging chưa từng kiểm thử: job deploy tải nó theo tên từ một bucket mà một workflow của pull request cũng ghi vào được. Bạn sẽ học một digest chứng minh được gì và không chứng minh được gì, vì sao một tag không phải là một phiên bản, chính xác thì cái gì được ký (một manifest chuẩn hóa), vì sao chữ ký phải được kiểm tra trước tiên và được so sánh trong thời gian hằng định, cách từ chối các file thừa chưa ký và các tham chiếu bằng tag, và Sigstore/cosign cùng SLSA provenance nằm ở đâu trong bức tranh.",

    scenario: {
        role: "Kỹ sư DevOps, nền tảng học CodeDev",
        problem:
            "Thứ Năm, một người học báo rằng trình phát bài học tại https://app.codedev.test nạp một script từ cdn-analytics.test, một domain CodeDev không dùng. Staging, vốn chạy cùng bản release 2026.10.3, thì không. Job deploy tải web.tar.gz từ bucket release theo tên file và chép nó lên CDN; manifest của bản release nằm cạnh đó có liệt kê các digest SHA-256, nhưng không có gì đọc chúng. Access log của bucket cho thấy web.tar.gz bị ghi đè 40 phút sau khi job release kết thúc, bởi service account của workflow preview chạy trên mọi pull request.",
    },

    content: [
        h2("1. Sự cố: đúng tên, sai byte"),
        p("Job deploy được viết từ sớm trong dự án, khi job release và job deploy là hai thứ duy nhất đụng tới bucket:"),
        code("bash", `
# deploy-web.sh (the version that ran)
gsutil cp "gs://codedev-releases/$RELEASE/web.tar.gz" .
tar -xzf web.tar.gz -C dist/
gsutil -m rsync -r dist/ gs://codedev-cdn/app/`, "deploy-web.sh"),
        p("Nhiều tháng sau, một workflow preview được thêm vào để mọi pull request có một URL preview. Để tiết kiệm thời gian, nó được cấp cùng service account với job release. Access log của bucket kể nốt phần còn lại:"),
        code("text", `
2026-10-23T08:02:11Z  release-job@codedev-ci   WRITE  codedev-releases/2026.10.3/web.tar.gz        size=4.1MB
2026-10-23T08:02:12Z  release-job@codedev-ci   WRITE  codedev-releases/2026.10.3/release-manifest.json
2026-10-23T08:43:57Z  release-job@codedev-ci   WRITE  codedev-releases/2026.10.3/web.tar.gz        size=4.1MB
                      (workflow: preview, ref: refs/pull/1902/merge)
2026-10-23T09:10:30Z  deploy-job@codedev-ci    READ   codedev-releases/2026.10.3/web.tar.gz`, "bucket access log"),
        p("Pull request 1902 đến từ một fork. Lần build preview của nó đã ghi `web.tar.gz` của riêng nó vào đường dẫn của bản release thật, do nhầm lẫn hay không thì chưa rõ. Job deploy xin \"file tên web.tar.gz trong thư mục 2026.10.3\" và nhận được nó. Không có gì trong pipeline hỏi câu hỏi duy nhất quan trọng: **đây có phải những byte mà job release đã build không?**"),

        h2("2. Tái hiện và đọc bằng chứng"),
        p("Hãy so sánh byte, không so sánh tên. Manifest do job release ghi vẫn giữ digest gốc, nên chỗ không khớp hiện ra chỉ với một lệnh:"),
        code("bash", `
$ jq -r '.digests["web.tar.gz"]' release-manifest.json
7d5e0c9a41f2...b0e4
$ sha256sum web.tar.gz
c41a9be20f6d...91aa  web.tar.gz`, "terminal"),
        p("Phép kiểm tra đó cũng dùng được cho container image, nơi vấn đề nằm ở tag. Một tag như `api:2026.10.3` là một cái tên dời được: bất kỳ ai push được lên repository đều có thể trỏ nó tới một image mới, và mỗi lệnh `kubectl set image` lại resolve nó một lần nữa. Digest mà một pod thực sự chạy nằm trong status của nó:"),
        code("bash", `
$ kubectl get pod -n production -l app=api \\
    -o jsonpath='{.items[0].status.containerStatuses[0].imageID}'
registry.codedev.test/api@sha256:9b07e1...c2a4

# what the tag points to right now (crane is one of several tools that can do this)
$ crane digest registry.codedev.test/api:2026.10.3
sha256:9b07e1...c2a4`, "terminal"),

        h2("3. Ý tưởng cốt lõi: digest nói cái gì, chữ ký nói ai"),
        h3("Digest đặt tên cho các byte"),
        p("Một digest SHA-256 là một dấu vân tay 32 byte của nội dung. Đổi một bit là digest đổi; trên thực tế không ai dựng được nội dung khác có cùng digest. Điều đó làm digest thành một **cái tên không thể bị dời**: `api@sha256:9b07e1...` luôn nghĩa là cùng một image, còn `api:2026.10.3` nghĩa là bất cứ thứ gì được push sau cùng. Hãy deploy theo digest, và ghi lại digest đã được kiểm thử."),
        p("Nhưng một digest chỉ chứng minh rằng file khớp với một digest được ghi ở đâu đó. Nếu kẻ tấn công thay được file, chúng thường thay được cả manifest nằm cạnh nó trong cùng bucket. Chính danh sách digest cũng phải được bảo vệ."),
        h3("Chữ ký nói ai đã viết các digest"),
        p("Job release ký manifest; job deploy xác minh chữ ký bằng một key mà workflow preview không dùng được. Lúc này thay `web.tar.gz` và sửa digest của nó là chưa đủ: chữ ký không còn khớp, và không có key ký thì không thể làm cho nó khớp. Thứ tự các phép kiểm tra suy ra từ đó: **xác minh chữ ký trước, và chỉ sau đó mới tin bất kỳ digest nào trong manifest**. Một cổng chặn so sánh digest trước, hoặc bỏ qua chữ ký khi thiếu trường đó, có thể bị vượt qua bằng cách xóa chữ ký."),
        h3("Ký đúng từng byte: một dạng chuẩn hóa"),
        p("Một chữ ký phủ lên các byte, không phủ lên ý nghĩa. `JSON.stringify` của một object không phải là một chuỗi byte ổn định: thứ tự key đi theo thứ tự chèn, khoảng trắng phụ thuộc vào bên ghi, và hai công cụ có thể serialize cùng một manifest theo cách khác nhau. Bên ký và bên xác minh phải dựng **đúng cùng một chuỗi** từ manifest. Câu trả lời thường gặp là một dạng chuẩn hóa nhỏ, ví dụ:"),
        code("text", `
codedev-manifest-v1
release:2026.10.3
api.tar.gz sha256:b0b487ba...6bd0
web.tar.gz sha256:e60232b3...10da
`, "canonical manifest (sorted by name, one line per artifact, a newline after every line)"),
        p("Một dạng chuẩn hóa cần những quy tắc khiến nó không thể hiểu theo hai cách: một prefix phiên bản, một thứ tự cố định, hex viết thường, và **những cái tên không thể chứa dấu phân cách**. Nếu một cái tên có thể chứa dấu cách hoặc ký tự xuống dòng, kẻ tấn công có thể viết một mục có tên trông như đoạn cuối của một dòng và đoạn đầu của dòng khác, và hai manifest khác nhau sẽ tạo ra cùng một chuỗi được ký. Hãy từ chối những cái tên như vậy thay vì escape chúng."),
        h3("So sánh MAC trong thời gian hằng định"),
        p("`a === b` trên hai chuỗi dừng ở ký tự khác nhau đầu tiên, nên càng nhiều ký tự đầu khớp thì nó càng chạy lâu hơn một chút. Với một MAC dùng key bí mật, kẻ tấn công đo được thời gian đó qua nhiều lần thử có thể dò ra một giá trị hợp lệ từng byte một. `crypto.timingSafeEqual` so sánh hai buffer trong khoảng thời gian không phụ thuộc vào chỗ chúng khác nhau. Nó throw khi độ dài khác nhau, nên hãy validate định dạng trước. Đây là pattern đó trên một bài toán khác, chữ ký của webhook:"),
        code("typescript", `
import { createHmac, timingSafeEqual } from "node:crypto";

// Header: "X-Signature: sha256=<64 hex>" over the raw request body.
function webhookValid(secret: string, rawBody: Buffer, header: string | undefined): boolean {
  const hex = header?.startsWith("sha256=") ? header.slice(7) : "";
  if (!/^[0-9a-fA-F]{64}$/.test(hex)) return false;        // also guarantees 32 bytes below
  const expected = createHmac("sha256", secret).update(rawBody).digest();
  return timingSafeEqual(expected, Buffer.from(hex, "hex"));
}`, "webhook.ts"),
        callout("warning", "HMAC trong bài học này, chữ ký thật ở production",
            "Thử thách mô phỏng chữ ký bằng HMAC-SHA256 và một key test để nó chạy được mà không cần mạng hay hạ tầng key. HMAC là đối xứng: ai xác minh được thì cũng ký được, nên trong một pipeline thật job deploy sẽ nắm quyền ký của job release. Các hệ thống production dùng chữ ký bất đối xứng: một key trong KMS, hoặc cosign của Sigstore, thứ ký được bằng một chứng chỉ ngắn hạn gắn với danh tính của workflow CI và ghi chữ ký vào một transparency log công khai. Các lệnh điển hình là `cosign sign <image>@sha256:...` trong job release và `cosign verify` kèm danh tính và OIDC issuer mong đợi trong job deploy; hãy xem tài liệu cosign để biết các flag của phiên bản bạn dùng. Các phép kiểm tra quanh chữ ký trong bài học này vẫn giữ nguyên."),
        h3("Xa hơn \"ai đã ký\": provenance"),
        p("Một chữ ký chứng minh rằng một bên giữ key đã bảo lãnh cho các digest. **SLSA provenance** (nguồn gốc) đi thêm một bước: một tuyên bố đã ký về cách artifact được build (builder nào, repository nguồn và commit nào, workflow nào), để phía deploy đòi hỏi được \"được build bởi workflow release của chúng ta từ branch main\" chứ không chỉ \"được ký bởi ai đó có key\". Trên npm, các package được publish từ những hệ thống CI được hỗ trợ có thể mang provenance, và các phiên bản npm gần đây kiểm tra chữ ký của registry cùng các provenance attestation của package đã cài bằng `npm audit signatures`. Mỗi công cụ xác minh điều gì thay đổi theo phiên bản; hãy đọc tài liệu của nó trước khi dựa vào nó."),
        callout("info", "Khi nào việc ký không giúp được gì",
            "Một chữ ký chứng minh ai đã bảo lãnh cho các byte, không chứng minh các byte đó an toàn: một lần build bị xâm nhập tự ký output của mình thì vẫn là đã ký. Nó cũng chẳng bảo vệ được gì nếu key ký nằm trong tầm với của những job chạy code không đáng tin, như các lần build pull request từ fork. Hãy giữ việc ký trong một job chỉ chạy trên các branch được bảo vệ, cấp cho các workflow của pull request thông tin xác thực riêng không có quyền ghi vào kho lưu release (bài 3.3), và đừng bao giờ ký lúc deploy thứ mà bạn không build."),
        challenge("chal_quiz_ssc_421"),

        h2("4. Ví dụ chi tiết: cổng chặn deploy"),
        p("Job deploy mới chạy một cổng chặn trước khi bất cứ thứ gì được chép lên CDN hay cluster. Theo thứ tự nó chạy:"),
        numbered([
            "**Dựng manifest chuẩn hóa.** Nếu không dựng được (bản release rỗng, một cái tên có dấu cách hoặc ký tự xuống dòng, một digest không phải 64 ký tự hex), hãy từ chối: một manifest mà bên ký không thể tạo ra thì không đáng đọc tiếp.",
            "**Xác minh chữ ký.** Sai định dạng, sai độ dài hoặc sai giá trị: từ chối với \"bad signature\" (chữ ký sai) và dừng lại. Đừng báo các digest không khớp bên cạnh nó; chúng đến từ một manifest bạn không thể tin.",
            "**Kiểm tra bản release.** Request phải deploy đúng bản release mà manifest được ký cho. Nếu không, một manifest cũ được ký đúng có thể bị replay cùng các artifact cũ, có lỗ hổng.",
            "**Kiểm tra mọi artifact trong bundle,** không chỉ những cái đang được deploy: hai file trùng tên (cái nào được deploy?), một file mà manifest không liệt kê (những file thừa chưa ký như một `postinstall.sh` không có lý do gì để nằm trong một bundle release), và một file có digest không khớp.",
            "**Kiểm tra mọi tham chiếu cần deploy.** Một tham chiếu bằng tag bị từ chối: cổng chặn không thể biết nó sẽ resolve ra những byte nào. Một tham chiếu bằng digest phải gọi tên một artifact trong manifest, mang đúng digest đã ký, và artifact đó phải thực sự có mặt.",
            "**Quyết định.** Không có lý do nào: deploy đúng các digest đã ký. Có bất kỳ lý do nào: từ chối, với mọi lý do được liệt kê, đã sắp xếp, để cùng một input luôn cho cùng một báo cáo và hai lần chạy so sánh được với nhau.",
        ]),
        p("Sau đó chính lần deploy chỉ tham chiếu tới digest:"),
        code("yaml", `
# deploy job (excerpt)
  - name: Verify the release
    id: verify                                  # writes api_digest to $GITHUB_OUTPUT on success
    run: node scripts/verify-release.mjs --manifest release-manifest.json --bundle dist/ --request deploy-request.json
  - name: Roll out the verified digest
    run: kubectl set image deploy/api api=registry.codedev.test/api@\${{ steps.verify.outputs.api_digest }}`, "deploy.yml"),
        p("Với sự cố này, cổng chặn từ chối bản release với một lỗi digest không khớp trên `web.tar.gz` và CDN tiếp tục phục vụ phiên bản trước. Bản sửa còn lại là quyền hạn: workflow preview nhận service account riêng không có quyền ghi vào `codedev-releases`, và bucket được bật object versioning để một lần ghi đè không xóa được bản gốc."),

        h2("5. Cách kiểm chứng cổng chặn"),
        bullets([
            "**Cố ý can thiệp.** Trong một môi trường test, đổi một byte của một artifact sau khi ký: cổng chặn phải từ chối với một lỗi digest không khớp. Sửa luôn digest trong manifest: lúc này nó phải từ chối với một lỗi chữ ký sai.",
            "**Gỡ trường chữ ký.** Một cổng chặn coi chữ ký bị thiếu là \"không có gì để kiểm tra\" sẽ cho qua cuộc tấn công ở mục 3. Bài kiểm thử phải mong đợi một lần từ chối.",
            "**Cho nó ăn các chữ ký sai định dạng.** Quá ngắn, không phải hex, hex viết hoa. Cổng chặn phải từ chối hoặc chấp nhận một cách gọn gàng và không bao giờ crash; một lần crash trong script deploy thường bị một lần thử lại bắt lấy rồi bỏ qua luôn step đó.",
            "**Ký lại bằng dạng chuẩn hóa từ một bản cài đặt thứ hai.** Nếu một script shell hoặc Python ký theo định dạng trong tài liệu tạo ra chữ ký mà cổng chặn của bạn chấp nhận, thì định dạng thực sự đã được đặc tả chứ không chỉ là \"code của chúng ta làm gì thì là thế\".",
            "**Kiểm tra thứ đang chạy.** Sau lần deploy, so sánh `imageID` của các pod và digest của các file trên CDN với manifest đã ký.",
        ]),

        h2("6. Lỗi thường gặp"),
        bullets([
            "**Tin digest từ một manifest chưa xác minh.** Cách nhận ra: vòng lặp digest chạy trước phép kiểm tra chữ ký, hoặc phép kiểm tra chữ ký nằm trong `if (manifest.signature)`.",
            "**Ký một bản serialize thay vì một dạng chuẩn hóa.** Cách nhận ra: `JSON.stringify(manifest)` ở phía ký, và việc xác minh thất bại sau khi có người format lại file.",
            "**So sánh một MAC bằng `===`, hoặc gọi `timingSafeEqual` trên input chưa kiểm tra.** Cách nhận ra: phép so sánh bằng chuỗi trên chữ ký, hoặc một `RangeError` trong log deploy khi một chữ ký bị cắt cụt.",
            "**Chỉ kiểm tra thứ đang được deploy.** Cách nhận ra: file thừa trong bundle không bao giờ gây ra thất bại. File thừa chưa ký chính là cách payload đi nhờ theo một bản release hợp lệ.",
            "**Deploy theo tag sau khi xác minh theo digest.** Cách nhận ra: cổng chặn kiểm tra `api@sha256:...` nhưng lần rollout lại ghi `api:2026.10.3`, thứ có thể trỏ sang chỗ khác chỉ một giây sau.",
        ]),
        p("Trong thử thách, bạn lắp ráp cổng chặn này: manifest chuẩn hóa, phép kiểm tra HMAC với một phép so sánh thời gian hằng định, rồi tới bản release, bundle và các tham chiếu, với một danh sách lý do đã sắp xếp. Hãy dùng đúng dạng chuẩn hóa trong đề bài của thử thách; các bài kiểm thử gồm một manifest có digest và chữ ký viết hoa, một chữ ký bị cắt cụt, một manifest bị can thiệp và một bản release lớn."),
        challenge("chal_coding_ssc_422"),

        h2("7. Tóm tắt"),
        numbered([
            "Một digest đặt tên cho đúng các byte còn một tag là một con trỏ dời được: hãy deploy và ghi lại digest, và so sánh thứ đang chạy với thứ đã được ký.",
            "Ký một dạng chuẩn hóa có quy tắc không thể hiểu theo hai cách, xác minh chữ ký trước khi tin bất kỳ digest nào, và so sánh MAC trong thời gian hằng định sau khi kiểm tra định dạng của chúng.",
            "Từ chối các file thừa chưa ký, mục trùng lặp, tham chiếu bằng tag và các bản release bị replay; ở production hãy dùng chữ ký bất đối xứng (Sigstore/cosign hoặc một key KMS) và, ở nơi có sẵn, provenance cho biết artifact được build như thế nào.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "SLSA specification (provenance và các build level) - slsa.dev",
            "Sigstore documentation: ký và xác minh bằng cosign - docs.sigstore.dev",
            "Node.js documentation: crypto.timingSafeEqual và crypto.createHmac - nodejs.org/api/crypto.html",
            "npm documentation: npm audit signatures và provenance - docs.npmjs.com",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Chọn một artifact mà pipeline của bạn deploy (một image, một bundle, một binary) và lần theo nó từ job build tới production. Ghi lại mọi nơi nó được tham chiếu bằng một cái tên dời được (một tag, một đường dẫn, \"latest\") và mọi danh tính ghi được vào đó. Sau đó thêm phép kiểm tra nhỏ nhất bịt được khoảng hở: ghi lại digest lúc build và so sánh nó lúc deploy. Nếu registry hoặc CI của bạn hỗ trợ ký hoặc attestation, hãy thử ký một image và xác minh nó trong một job riêng."),
    ],
});
