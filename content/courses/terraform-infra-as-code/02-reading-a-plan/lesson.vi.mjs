// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Đọc plan trước khi apply",
    description:
        "Một người review đã phê duyệt một plan thay thế database staging của Rice Rocket vì thay đổi đó \"chỉ là cái tên\", còn mọi plan cho production cứ cố thu nhỏ phần lưu trữ mà RDS đã tăng lên. Bạn sẽ học cách đọc một plan - các ký hiệu, những lần thay thế bắt buộc, giá trị chưa biết và dòng tóm tắt - rồi bảo vệ database bằng các quy tắc lifecycle để những plan nguy hiểm tự dừng lại.",

    scenario: {
        role: "Lập trình viên backend tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "PostgreSQL được quản lý của mỗi môi trường giờ đã nằm trong Terraform, và CI đăng `terraform plan` lên mọi pull request. Trong một tuần có hai plan gặp vấn đề: một plan suýt thay thế database staging, và plan của production hiện một thay đổi không ai thực hiện.",
    },

    content: [
        h2("Bối cảnh"),
        p("Một pull request có tiêu đề \"rename the database to our naming convention\" (đổi tên database theo quy ước đặt tên của chúng ta) sửa một dòng, từ `identifier = \"rr-staging-db\"` thành `identifier = local.name`. CI đăng plan này, một người review phê duyệt, và lệnh apply chạy:"),
        code("text", `
  # aws_db_instance.main must be replaced
-/+ resource "aws_db_instance" "main" {
      ~ address    = "rr-staging-db.c9x2k1.ap-southeast-1.rds.amazonaws.com" -> (known after apply)
      ~ endpoint   = "rr-staging-db.c9x2k1.ap-southeast-1.rds.amazonaws.com:5432" -> (known after apply)
      ~ id         = "db-STAGING7Q2" -> (known after apply)
      ~ identifier = "rr-staging-db" -> "rice-rocket-staging" # forces replacement
        # (11 unchanged attributes hidden)
    }

Plan: 1 to add, 0 to change, 1 to destroy.`, "terraform plan"),
        p("Lần apply chỉ dừng lại vì instance đã được bật deletion protection trong console: AWS từ chối lệnh xóa. Ở production, RDS storage autoscaling đã tăng ổ đĩa từ 20 lên 32 GiB, và từ đó mọi plan đều hiện `~ allocated_storage = 32 -> 20`, một thay đổi thất bại ở mọi lần apply vì phần lưu trữ của RDS không thể thu nhỏ."),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Một plan là một danh sách lời gọi API.** Terraform refresh từng đối tượng trong state từ cloud, so sánh với cấu hình, rồi đề xuất các hành động. Không có gì thay đổi cho đến khi apply; lúc đó mỗi hành động là một lời gọi create, update hoặc delete thật.",
            "**Đọc ký hiệu trước.** `+` tạo, `~` cập nhật tại chỗ, `-` hủy, `-/+` hủy rồi tạo (thay thế), `+/-` tạo cái mới trước, rồi hủy cái cũ (`create_before_destroy`), `<=` đọc một data source.",
            "**`# forces replacement` chỉ ra nguyên nhân.** Một số attribute không thể thay đổi qua API (`identifier`, `engine` và `username` của một RDS instance, `bucket` của một S3 bucket); đổi một cái là thay thế cả đối tượng. Với database, bị thay thế nghĩa là trống rỗng.",
            "**`(known after apply)` không phải là lỗi.** Các giá trị do provider gán (`id`, `arn`, `endpoint`) chưa được biết cho đến khi đối tượng tồn tại. Khi thay thế, chúng lại trở thành chưa biết: đó là một dấu hiệu nữa cho thấy đối tượng sẽ là đối tượng mới.",
            "**Dòng tóm tắt là cổng chặn.** `Plan: X to add, Y to change, Z to destroy.` Số destroy khác 0 trên một resource có trạng thái cần được xem lại lần hai, lần nào cũng vậy.",
            "**`lifecycle` ghi lại điều người review không được bỏ sót.** `prevent_destroy = true` biến mọi plan hủy hoặc thay thế đối tượng thành một lỗi. `ignore_changes = [allocated_storage]` để một attribute lại cho bên quản lý nó sau khi tạo (ở đây là RDS autoscaling). `create_before_destroy` đảo thứ tự của một lần thay thế cho những đối tượng có thể tồn tại hai bản cùng lúc.",
            "**Plan đã lưu.** `terraform plan -out tfplan` ghi plan ra file; `terraform apply tfplan` chạy đúng plan đó và từ chối nếu state đã thay đổi từ lúc ấy. `terraform show -json tfplan` cho CI một danh sách hành động máy đọc được để kiểm tra.",
        ]),

        h2("Áp dụng vào dự án"),
        p("Hãy ghi điều team đã học được vào ngay trong resource. `deletion_protection` là chốt chặn của AWS; `prevent_destroy` là của Terraform, và nó kích hoạt ở thời điểm plan, trước khi ai đó phải đọc kỹ:"),
        code("hcl", `
variable "db_instance_class" {
  type    = string
  default = "db.t4g.micro"
}

locals {
  name = "rice-rocket-\${var.env}"
}

resource "aws_db_instance" "main" {
  identifier     = local.name
  engine         = "postgres"
  engine_version = "17"

  instance_class        = var.db_instance_class
  allocated_storage     = 20
  max_allocated_storage = 100   # RDS storage autoscaling may grow it up to here

  username                    = "rocket"
  manage_master_user_password = true   # the password lives in Secrets Manager, not in state

  deletion_protection       = true
  skip_final_snapshot       = false
  final_snapshot_identifier = "\${local.name}-final"

  lifecycle {
    prevent_destroy = true
    ignore_changes  = [allocated_storage]
  }
}`, "infra/database.tf"),
        p("Instance của staging vẫn mang tên đặt trong console là `rr-staging-db`, nên với file này plan của nó dừng lại bằng một lỗi thay vì thay thế instance. Đó chính là mục đích: đổi tên một database là một migration (snapshot, khôi phục dưới tên mới, chuyển ứng dụng sang), được lên kế hoạch có chủ đích, không phải một thay đổi một dòng. Khi bạn thật sự muốn thay thế, hãy nói rõ ra: `terraform apply -replace=aws_db_instance.main`, sau khi gỡ `prevent_destroy` trong cùng thay đổi đã được review đó."),
        callout("info", "Một phép kiểm tra CI trên plan, không chỉ con người",
            "`terraform show -json tfplan` liệt kê mọi thay đổi resource kèm mảng `actions` của nó. Một step CI nhỏ thất bại khi bất kỳ `aws_db_instance` nào có `delete` trong actions sẽ bắt được plan đó ngay cả khi người review đang vội."),

        h2("Kiểm chứng"),
        code("bash", `
terraform plan -var env=production -out tfplan
# aws_db_instance.main: Refreshing state... [id=db-PRODUCTION7Q2]
# No changes. Your infrastructure matches the configuration.

terraform plan -var env=production -var db_instance_class=db.t4g.medium -out tfplan
#   ~ instance_class = "db.t4g.micro" -> "db.t4g.medium"
# Plan: 0 to add, 1 to change, 0 to destroy.
terraform show -json tfplan | jq -r '.resource_changes[] | "\\(.address) \\(.change.actions | join(","))"'
# aws_db_instance.main update
terraform apply tfplan

# A plan that would replace the database now stops:
# Error: Instance cannot be destroyed
#   Resource aws_db_instance.main has lifecycle.prevent_destroy set, but the plan calls for this
#   resource to be destroyed.`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**`ignore_changes` trên sai attribute.** Thêm `instance_class` \"cho plan yên lặng\" nghĩa là một lần nâng class sau này trong code bị âm thầm bỏ qua. Phát hiện nó khi một thay đổi bạn thực hiện lại hiện `No changes`; chỉ liệt kê những attribute do thứ khác quản lý.",
            "**Phê duyệt `-/+` vì diff trông nhỏ.** Một dòng có `# forces replacement` là một lệnh xóa. Hãy đọc dòng tóm tắt trước diff, và tìm `must be replaced` trong plan.",
            "**Apply một plan mới thay vì plan đã được review.** `terraform apply` không kèm file plan sẽ plan lại, nên thứ được chạy có thể khác thứ đã được phê duyệt nếu main đã đi tiếp. Các job release apply file `tfplan` đã lưu.",
        ]),

        challenge("chal_quiz_tf_121"),
        p("Giờ hãy bảo vệ database. Trình soạn thảo bắt đầu từ `infra/database.tf` nhưng thiếu các dòng chính, mỗi chỗ được đánh dấu bằng một dòng `# [ ]`: bấm vào một mảnh để điền vào một dòng, hoặc kéo nó thả vào dòng đó. Một số mảnh cố tình làm yên lặng nhầm plan. Chạy code plan file với state đã ghi nhận và instance thật, gồm cả phần lưu trữ RDS đã tăng lên và tên staging cũ."),
        challenge("chal_coding_tf_122"),
    ],
});
