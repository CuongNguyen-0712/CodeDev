// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Nhiều môi trường mà không cần copy-paste",
    description:
        "Thư mục staging và production của Rice Rocket khởi đầu là các bản sao rồi lệch dần khỏi nhau, và một lần thử gộp chúng bằng các biểu thức điều kiện trên terraform.workspace đã apply giá trị của staging lên production. Bạn sẽ học cách bố trí giữ cho các môi trường giống hệt nhau ngay từ cấu trúc - một root module, mỗi môi trường một state, các khác biệt nằm trong một map settings đọc qua var.env, for_each lấy tên làm key - rồi viết một cấu hình duy nhất thay cho cả hai thư mục.",

    scenario: {
        role: "Lập trình viên backend tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "Hai thư mục Terraform sao chép từ nhau, mỗi môi trường một cái, đã lặng lẽ thôi khớp nhau: production giữ backup database mà staging không có, và một log group thêm cho một service mới chỉ tồn tại ở staging. Cách sửa đầu tiên, CLI workspace của Terraform kèm các biểu thức điều kiện trên terraform.workspace, còn khiến mọi thứ tệ hơn: một plan dành cho staging đã chạy khi workspace production vẫn đang được chọn.",
    },

    content: [
        h2("Bối cảnh"),
        p("Repository có mỗi môi trường một thư mục, mỗi thư mục giữ bản sao riêng của cùng các resource:"),
        code("text", `
infra/
  staging/
    main.tf         # copied from production in March
  production/
    main.tf`, "tree"),
        code("bash", `
diff infra/staging/main.tf infra/production/main.tf
< resource "aws_cloudwatch_log_group" "courier_matcher" {
<   name              = "/rice-rocket-staging/courier-matcher"
<   retention_in_days = 7
< }
---
>   backup_retention_period = 14
>   deletion_protection     = true`, "terminal"),
        p("Để chặn sai lệch, một đồng đội gộp các thư mục thành một và chuyển môi trường bằng CLI workspace, rải các biểu thức điều kiện khắp file:"),
        code("hcl", `
resource "aws_db_instance" "main" {
  identifier              = "rice-rocket-\${terraform.workspace}"
  instance_class          = terraform.workspace == "production" ? "db.t4g.medium" : "db.t4g.micro"
  backup_retention_period = terraform.workspace == "production" ? 14 : 3
  deletion_protection     = terraform.workspace == "production"
  # ... nine more conditionals in other resources
}`, "infra/main.tf"),
        bullets([
            "Job CI không hề chạy `terraform workspace select`, nên mọi plan của CI chạy trong workspace `default` và plan một database tên `rice-rocket-default`.",
            "Trên một laptop, `terraform workspace show` vẫn báo `production` từ hôm trước, đúng lúc một kỹ sư apply thứ họ tin là một thay đổi cho staging.",
            "Mỗi khác biệt mới giữa các môi trường là thêm một biểu thức điều kiện đâu đó trong file, và không ai liệt kê được mọi khác biệt ở một chỗ.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Một root module, mỗi môi trường một state.** Cùng các file `.tf` plan mọi môi trường; mỗi môi trường giữ state riêng, được chọn bằng key của backend lúc `terraform init` (`-backend-config=...`) hoặc bằng một thư mục nhỏ theo từng môi trường chỉ đặt backend và gọi code dùng chung. Thứ tách các môi trường ra là state, không phải các bản sao của code.",
            "**Khác biệt là dữ liệu.** Hãy đặt mọi thứ khác nhau (kích cỡ, retention, các cờ bảo vệ) vào một map lấy môi trường làm key, `local.settings`, hoặc vào một file `environments/<env>.tfvars` cho mỗi môi trường. Đọc file đó, bạn thấy mọi khác biệt nằm cạnh nhau.",
            "**Một lần tra, một input.** `local.current = local.settings[var.env]` chọn settings của môi trường một lần; các resource đọc `local.current.instance_class`. Một key bị thiếu làm plan của môi trường đó thất bại ngay, thay vì lặng lẽ lấy giá trị của môi trường khác.",
            "**`var.env`, không phải `terraform.workspace`.** `terraform.workspace` là bất cứ workspace nào mà máy đang chạy plan đã chọn, thứ mà CI và các laptop không dùng chung. Một biến bắt buộc, có validation thì hiện rõ trong mọi lệnh và trong log CI. Chính tài liệu của HashiCorp khuyên không nên chỉ dựa vào CLI workspace để tách các môi trường cần thông tin xác thực hoặc kiểm soát truy cập khác nhau.",
            "**`for_each` lấy tên làm key cho các resource lặp lại.** `for_each` nhận một map hoặc một set các string (`toset(local.services)`), và mỗi instance được định địa chỉ bằng key của nó: `aws_cloudwatch_log_group.service[\"api\"]`. Thêm hoặc bớt một service chỉ chạm tới instance đó, khác với `count`, thứ có index bị dịch chuyển.",
        ]),

        h2("Áp dụng vào dự án"),
        p("Hai thư mục trở thành một cấu hình cộng với một file backend nhỏ cho mỗi môi trường:"),
        code("text", `
infra/
  main.tf                       # everything below
  backend.tf                    # backend "s3" { bucket, region, use_lockfile } - no key
  environments/
    staging.backend.hcl         # key = "staging/terraform.tfstate"
    production.backend.hcl      # key = "production/terraform.tfstate"`, "tree"),
        code("hcl", `
variable "env" {
  type        = string
  description = "Environment name: staging or production."
  validation {
    condition     = contains(["staging", "production"], var.env)
    error_message = "env must be staging or production."
  }
}

locals {
  settings = {
    staging = {
      instance_class          = "db.t4g.micro"
      backup_retention_period = 3
      deletion_protection     = false
      log_retention_days      = 7
    }
    production = {
      instance_class          = "db.t4g.medium"
      backup_retention_period = 14
      deletion_protection     = true
      log_retention_days      = 30
    }
  }
  current  = local.settings[var.env]
  name     = "rice-rocket-\${var.env}"
  services = ["api", "courier-matcher", "notifications"]
}

resource "aws_db_instance" "main" {
  identifier              = local.name
  engine                  = "postgres"
  engine_version          = "17"
  instance_class          = local.current.instance_class
  allocated_storage       = 20
  username                = "rocket"
  password                = var.db_password
  backup_retention_period = local.current.backup_retention_period
  deletion_protection     = local.current.deletion_protection
}

resource "aws_cloudwatch_log_group" "service" {
  for_each          = toset(local.services)
  name              = "/\${local.name}/\${each.key}"
  retention_in_days = local.current.log_retention_days
}`, "infra/main.tf"),
        p("CI suy ra file backend và biến từ một giá trị, nên state và settings luôn thuộc về cùng một môi trường:"),
        code("bash", `
ENV=production
terraform init -reconfigure -backend-config="environments/$ENV.backend.hcl"
terraform plan -input=false -var "env=$ENV" -out="$ENV.tfplan"`, "ci/plan.sh"),
        callout("info", "Các đối tượng hiện có giữ nguyên địa chỉ",
            "Các resource của thư mục production đã có state ở cùng những địa chỉ đó (`aws_db_instance.main`). Chuyển sang code dùng chung là một plan không có thay đổi nào một khi code khớp; ở chỗ địa chỉ thay đổi (một log group trở thành `service[\"api\"]`), một khối `moved` từ bài 5 đổi tên nó thay vì thay thế nó."),

        h2("Kiểm chứng"),
        code("bash", `
ENV=production ./ci/plan.sh
# No changes. Your infrastructure matches the configuration.

ENV=staging ./ci/plan.sh
#   ~ resource "aws_db_instance" "main" {
#       ~ backup_retention_period = 0 -> 3
#     }
#   + resource "aws_cloudwatch_log_group" "service" ["notifications"] { ... }
# Plan: 1 to add, 1 to change, 0 to destroy.

terraform plan -input=false -var "env=prod"
# Error: Invalid value for variable ... env must be staging or production.`, "terminal"),
        p("Plan của staging cho thấy sai lệch cũ đang được khép lại: backup được bật và log group còn thiếu được tạo. Hãy review nó như mọi thay đổi khác trước khi apply."),

        h2("Lỗi thường gặp"),
        bullets([
            "**Biến và backend không khớp nhau.** Plan với `-var env=production` trên state của staging sẽ muốn thay thế database staging (`identifier` của nó thay đổi) và tạo các log group của production. Phát hiện nó trong plan: những lần thay thế các đối tượng bạn không đụng tới. Hãy suy ra cả hai từ một giá trị trong CI, như `ci/plan.sh` làm.",
            "**`count` trên một danh sách service.** Gỡ `courier-matcher` khỏi giữa danh sách sẽ dịch `notifications` từ index 2 xuống 1, và plan hủy rồi tạo lại những log group bạn không thay đổi. Hãy dùng `for_each` với tên làm key.",
            "**Một khác biệt chỉ thêm cho một môi trường.** Một key mới chỉ có trong `settings.production` chỉ làm plan của staging thất bại, có khi nhiều tuần sau. Hãy plan mọi môi trường trên mọi pull request để lỗi lộ ra ngay trong lần review đã gây ra nó.",
        ]),

        p("Giờ hãy viết cấu hình duy nhất đó. Trình soạn thảo bắt đầu từ `infra/main.tf` nhưng thiếu các khối chính, mỗi chỗ được đánh dấu bằng một dòng `# [ ]`: bấm vào một mảnh để điền vào một dòng, hoặc kéo nó thả vào dòng đó. Một số mảnh cố tình lặp lại sai lầm của các thư mục sao chép và của lần thử dùng workspace. Chạy code plan file cho staging và production từ CI và từ một laptop đang ở sai workspace, rồi plan production trên state hiện tại của nó."),
        challenge("chal_coding_tf_162"),
    ],
});
