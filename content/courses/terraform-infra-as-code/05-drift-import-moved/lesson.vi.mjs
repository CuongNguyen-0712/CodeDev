// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Sai lệch, import và refactor với khối moved",
    description:
        "Pull request refactor của Rice Rocket plan hủy hai bucket đầy file upload, tạo lại một log group đã tồn tại và hoàn tác một thay đổi retention được cố ý thực hiện trong console. Bạn sẽ học cách Terraform phân biệt sai lệch với chủ đích, cách khối import nhận về những đối tượng tạo bằng tay và cách khối moved đổi tên resource mà không chạm vào chúng, rồi sửa pull request để plan của nó không thay đổi gì có thật.",

    scenario: {
        role: "Lập trình viên backend tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "Bucket web và bucket admin là hai resource riêng, log group của worker được tạo bằng tay trong một sự cố, và ai đó đã nâng retention của log api từ 30 lên 90 ngày trong console. Một pull request dọn dẹp gộp các bucket thành một resource for_each và thêm log group của worker. Plan của nó trong CI là plan nguy hiểm nhất team từng thấy.",
    },

    content: [
        h2("Bối cảnh"),
        p("Plan mà CI đăng lên pull request:"),
        code("text", `
Note: Objects have changed outside of Terraform
  # aws_cloudwatch_log_group.api has changed
  ~ retention_in_days = 30 -> 90

  # aws_cloudwatch_log_group.api will be updated in-place
  ~ retention_in_days = 90 -> 30
  # aws_cloudwatch_log_group.worker will be created
  # aws_s3_bucket.admin will be destroyed
  # aws_s3_bucket.web will be destroyed
  # aws_s3_bucket.site["admin"] will be created
  # aws_s3_bucket.site["web"] will be created

Plan: 3 to add, 1 to change, 2 to destroy.`, "terraform plan -var env=production"),
        bullets([
            "Cả hai bucket sẽ bị hủy rồi tạo lại trống rỗng: lần refactor đã đổi địa chỉ của chúng, và Terraform theo dõi đối tượng theo địa chỉ.",
            "Log group của worker tồn tại trong AWS nhưng không có trong state nào, nên Terraform plan tạo nó; AWS hẳn sẽ từ chối vì tên đã có người dùng.",
            "Thay đổi lên 90 ngày trong console là có chủ đích, vậy mà plan sẽ lặng lẽ đặt lại 30.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Sai lệch là thực tế thay đổi sau lưng Terraform.** Mọi plan đều refresh trước và báo \"Objects have changed outside of Terraform\" (các đối tượng đã thay đổi bên ngoài Terraform), rồi plan bất cứ điều gì đưa thực tế về lại đúng cấu hình. `terraform plan -refresh-only` chỉ hiện phần sai lệch; `terraform apply -refresh-only` ghi nhận nó vào state và không thay đổi gì trong AWS.",
            "**Quyết định, rồi ghi lại.** Với mỗi giá trị bị sai lệch, hoặc nhận nó về (đưa `retention_in_days = 90` vào code) hoặc để lần apply kế tiếp đảo ngược nó. Để mặc đó cũng là một quyết định: lần apply không liên quan kế tiếp sẽ quyết định thay bạn.",
            "**Khối `import` nhận về các đối tượng đã tồn tại.** `import { to = aws_cloudwatch_log_group.worker  id = \"/rice-rocket-production/worker\" }` cùng một khối `resource` tương ứng khiến plan hiện `will be imported` thay vì `will be created`. Định dạng id tùy theo từng loại resource (của log group là tên của nó, của S3 bucket là tên bucket). Khối import xuất hiện từ Terraform 1.5; các phiên bản gần đây chấp nhận biểu thức trong `id`. `terraform plan -generate-config-out=generated.tf` soạn nháp khối resource từ đối tượng thật.",
            "**Khối `moved` đổi tên mà không chạm vào.** `moved { from = aws_s3_bucket.web  to = aws_s3_bucket.site[\"web\"] }` viết lại địa chỉ trong state ngay trong lúc plan. Nó dùng được cho việc đổi tên, chuyển đổi count/for_each và chuyển vào hoặc ra khỏi module.",
            "**Giữ các khối moved và import cho đến khi mọi state đã apply chúng.** Mỗi môi trường (và mỗi team dùng một module dùng chung) có state riêng; một khối bị gỡ trước khi staging apply nó sẽ biến plan của staging trở lại thành destroy rồi create. Một khối `removed` (Terraform 1.7 trở lên) quên một đối tượng mà không hủy nó.",
        ]),

        h2("Áp dụng vào dự án"),
        code("hcl", `
locals {
  name  = "rice-rocket-\${var.env}"
  sites = toset(["web", "admin"])
}

resource "aws_s3_bucket" "site" {
  for_each = local.sites
  bucket   = "\${local.name}-\${each.key}"
}

moved {
  from = aws_s3_bucket.web
  to   = aws_s3_bucket.site["web"]
}

moved {
  from = aws_s3_bucket.admin
  to   = aws_s3_bucket.site["admin"]
}

import {
  to = aws_cloudwatch_log_group.worker
  id = "/\${local.name}/worker"
}

resource "aws_cloudwatch_log_group" "worker" {
  name              = "/\${local.name}/worker"
  retention_in_days = 14
}

resource "aws_cloudwatch_log_group" "api" {
  name              = "/\${local.name}/api"
  retention_in_days = 90   # raised in the console on 2026-10-28, adopted here
}`, "infra/sites.tf"),
        callout("info", "Ghi lý do ngay cạnh phần sai lệch được nhận về",
            "Một comment một dòng ghi ngày và lý do biến một thay đổi trong console thành một quyết định đã được review. Người kế tiếp thấy 90 ngày sẽ biết đó là chủ đích, và pull request để lại dấu vết."),

        h2("Kiểm chứng"),
        code("bash", `
terraform plan -refresh-only -var env=production   # see the drift alone first
terraform plan -var env=production
#   # aws_cloudwatch_log_group.worker will be imported
#   # aws_s3_bucket.web has moved to aws_s3_bucket.site["web"]
#   # aws_s3_bucket.admin has moved to aws_s3_bucket.site["admin"]
# Plan: 1 to import, 0 to add, 0 to change, 0 to destroy.
terraform plan -var env=staging                    # every environment, before merging
terraform state list | grep aws_s3_bucket          # after apply: only the site["..."] addresses`, "terminal"),
        p("Một pull request refactor chỉ sẵn sàng khi plan của mọi môi trường ghi 0 to add, 0 to change và 0 to destroy (không tính import). Bất cứ điều gì khác là một thay đổi thật đang nấp trong một lần dọn dẹp."),

        h2("Lỗi thường gặp"),
        bullets([
            "**Một khối moved sai key.** `to = aws_s3_bucket.site[\"www\"]` trỏ tới một instance mà cấu hình không có, nên bucket web thật rốt cuộc vẫn bị plan để hủy. Hãy đọc từng dòng `has moved to` và kiểm tra rằng không còn `will be destroyed` nào.",
            "**Hiểu `-refresh-only` là \"sửa sai lệch\".** Nó chấp nhận thực tế vào state; nó không bao giờ thay đổi AWS. Hãy tìm plan thông thường theo sau đang muốn đảo ngược giá trị đó.",
            "**Id import sai định dạng.** Một số loại cần tên, loại khác cần ARN hoặc một id ghép; id sai làm plan thất bại với lỗi không tìm thấy đối tượng. Hãy xem mục Import ở cuối tài liệu provider của resource đó.",
        ]),

        challenge("chal_quiz_tf_151"),
        p("Giờ hãy sửa pull request. Trình soạn thảo chứa file đã sửa nhưng thiếu các khối chính, mỗi chỗ được đánh dấu bằng một dòng `# [ ]`: bấm vào một mảnh để điền vào một dòng, hoặc kéo nó thả vào dòng đó. Một số mảnh cố tình lặp lại sai lầm của pull request. Chạy code plan file với state đã ghi nhận của production, các đối tượng thật (có thay đổi trong console) và log group tạo bằng tay, rồi với staging và với state sau lần apply."),
        challenge("chal_coding_tf_152"),
    ],
});
