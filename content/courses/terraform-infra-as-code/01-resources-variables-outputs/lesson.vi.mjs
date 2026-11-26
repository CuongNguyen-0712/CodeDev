// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Resource, biến và output",
    description:
        "Bucket uploads và log group của api ở Rice Rocket được tạo bằng cách bấm trong AWS console, mỗi môi trường một lần, và hai bản không còn khớp nhau. Bạn sẽ học các thành phần của một cấu hình Terraform - provider, resource, tham chiếu, biến có validation, locals và output - rồi mô tả cả hai môi trường từ một file.",

    scenario: {
        role: "Lập trình viên backend tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "api lưu biên nhận và ảnh của tài xế trong một S3 bucket và ghi log vào CloudWatch. Cả hai được tạo bằng tay ở staging rồi lại ở production. Hóa ra bucket của production tắt versioning và log của nó được giữ mãi mãi, còn log của staging chỉ giữ một ngày, và không ai nói được thiết lập nào mới là chủ đích.",
    },

    content: [
        h2("Bối cảnh"),
        p("Đây là những gì `aws` báo về hai môi trường trong tuần team quyết định thôi bấm tay:"),
        code("text", `
$ aws s3api get-bucket-versioning --bucket rice-rocket-staging-uploads
{ "Status": "Enabled" }
$ aws s3api get-bucket-versioning --bucket rr-prod-uploads
{}
$ aws logs describe-log-groups --log-group-name-prefix /rice-rocket --query 'logGroups[].[logGroupName,retentionInDays]'
[["/rice-rocket-staging/api", 1], ["/rr/api-prod", null]]`, "terminal"),
        bullets([
            "Hai kiểu đặt tên (`rice-rocket-staging-*`, `rr-prod-*`), nên các script phải đoán tên theo từng môi trường.",
            "Versioning bật ở staging, tắt ở production: một biên nhận bị xóa ở production là mất hẳn.",
            "Log giữ 1 ngày ở staging (quá ngắn để debug một sự cố cuối tuần) và mãi mãi ở production (hóa đơn cứ tăng dần).",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Provider nói chuyện với một API.** `required_providers` ghim provider nào và phiên bản nào (`hashicorp/aws ~> 6.0`); một khối `provider \"aws\"` cấu hình nó (region). `terraform init` tải nó về và ghi phiên bản chính xác vào `.terraform.lock.hcl` (hãy commit file đó).",
            "**Một resource là một đối tượng thật.** `resource \"aws_s3_bucket\" \"uploads\" { ... }` khai báo một bucket; địa chỉ của nó là `aws_s3_bucket.uploads`. Các argument bạn đặt đã được biết ở thời điểm plan; các attribute do provider điền vào (`id`, `arn`) hiện là `(known after apply)` cho đến khi đối tượng tồn tại.",
            "**Tham chiếu dựng nên đồ thị.** `bucket = aws_s3_bucket.uploads.id` khiến resource versioning phụ thuộc vào bucket, nên Terraform tạo bucket trước và thiết lập luôn đi theo đúng bucket mà môi trường này có. Tự tay viết tên ra sẽ làm đứt mối liên kết đó.",
            "**Biến là các input.** `variable \"env\"` có `type` và một khối `validation` sẽ từ chối giá trị sai trước khi bất cứ thứ gì được plan. Biến không có `default` là bắt buộc: `-var`, một file `.tfvars` hoặc `TF_VAR_env` phải đặt nó.",
            "**Locals đặt tên cho một biểu thức một lần.** `local.name = \"rice-rocket-${var.env}\"` và một map tag giữ cho tên và tag giống hệt nhau ở mọi nơi; một biểu thức điều kiện (`var.env == \"production\" ? 30 : 7`) diễn đạt số ít khác biệt thật sự.",
            "**Output là thứ các công cụ khác đọc.** `terraform output -raw uploads_bucket` đưa tên bucket cho pipeline deploy mà không phải đoán.",
        ]),

        h2("Áp dụng vào dự án"),
        p("Một file cho cả hai môi trường; môi trường là một input:"),
        code("hcl", `
terraform {
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
  }
}

provider "aws" {
  region = "ap-southeast-1"
}

variable "env" {
  type        = string
  description = "Environment name: staging or production."
  validation {
    condition     = contains(["staging", "production"], var.env)
    error_message = "env must be staging or production."
  }
}

locals {
  name = "rice-rocket-\${var.env}"
  tags = { Project = "rice-rocket", Environment = var.env, ManagedBy = "terraform" }
}

resource "aws_s3_bucket" "uploads" {
  bucket = "\${local.name}-uploads"
  tags   = local.tags
}

resource "aws_s3_bucket_versioning" "uploads" {
  bucket = aws_s3_bucket.uploads.id
  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_s3_bucket_public_access_block" "uploads" {
  bucket                  = aws_s3_bucket.uploads.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_cloudwatch_log_group" "api" {
  name              = "/\${local.name}/api"
  retention_in_days = var.env == "production" ? 30 : 7
  tags              = local.tags
}

output "uploads_bucket" {
  value = aws_s3_bucket.uploads.bucket
}`, "infra/main.tf"),
        callout("info", "Các bucket đã tồn tại",
            "Các đối tượng của production đã tồn tại dưới những tên khác. Bài này tạo các đối tượng mới, đặt tên nhất quán; bài 5 chỉ cách đưa những đối tượng đã tồn tại về dưới Terraform bằng các khối `import`."),

        h2("Kiểm chứng"),
        code("bash", `
cd infra
terraform init                      # downloads hashicorp/aws, writes .terraform.lock.hcl
terraform fmt -check && terraform validate
# Success! The configuration is valid.
terraform plan -var env=staging
#   # aws_s3_bucket.uploads will be created
#   + resource "aws_s3_bucket" "uploads" {
#       + arn    = (known after apply)
#       + bucket = "rice-rocket-staging-uploads"
#       ...
# Plan: 4 to add, 0 to change, 0 to destroy.
terraform plan -var env=prod
# Error: Invalid value for variable ... env must be staging or production.`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**Viết thẳng tên ra thay vì tham chiếu.** `bucket = \"rice-rocket-staging-uploads\"` trong resource versioning chạy được ở staging và âm thầm cấu hình sai bucket (hoặc không bucket nào) ở production. Hãy tìm trong file những tên viết thẳng cũng xuất hiện làm argument của resource; hãy tham chiếu tới resource.",
            "**Provider không được ghim.** Không có ràng buộc phiên bản và một lock file đã commit, một phiên bản major mới của provider sẽ tới ở lần `init` kế tiếp và plan thay đổi vô cớ. Hãy giữ `~> 6.0` và commit `.terraform.lock.hcl`.",
            "**Secret trong biến và output.** Mật khẩu database truyền vào dưới dạng biến sẽ nằm trong file state và trong output của plan, trừ khi biến đó và mọi output dùng nó được đánh dấu `sensitive = true`; ngay cả khi đó nó vẫn được lưu trong state, vì vậy bài 3 mã hóa và siết chặt quyền truy cập state.",
        ]),

        challenge("chal_quiz_tf_111"),
        p("Giờ hãy mô tả bucket và log. Trình soạn thảo bắt đầu từ `infra/main.tf` nhưng thiếu các khối chính, mỗi chỗ được đánh dấu bằng một dòng `# [ ]`: bấm vào một mảnh để điền vào một dòng, hoặc kéo nó thả vào dòng đó. Một số mảnh cố tình lặp lại thói quen của thời bấm console. Chạy code plan file cho staging và production, rồi thêm một lần nữa trên một state staging đã có."),
        challenge("chal_coding_tf_112"),
    ],
});
