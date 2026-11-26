// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Module với input rõ ràng",
    description:
        "Bucket của site web và site admin ở Rice Rocket là những khối resource copy-paste đã lệch dần khỏi nhau, và module đầu tiên thay thế chúng lại nhận `type = any`, nên một lỗi gõ nhầm đã để một bucket ở trạng thái công khai. Bạn sẽ học module là gì, input có kiểu với giá trị mặc định tùy chọn, validation và output hẹp giúp việc gọi nó an toàn như thế nào, và vì sao một module tái sử dụng không cấu hình provider nào, rồi viết module static-site.",

    scenario: {
        role: "Lập trình viên backend tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "Site web tĩnh và site admin mỗi cái có một S3 bucket với versioning và một public access block. Các khối này được sao chép, một bản sửa cho bucket web không bao giờ tới được bucket admin, và lần thử đầu tiên làm một module dùng chung còn khiến mọi thứ tệ hơn: một tùy chọn viết sai chính tả bị âm thầm bỏ qua và bucket admin được plan mà không có public access block.",
    },

    content: [
        h2("Bối cảnh"),
        p("Module đầu tiên nhận một map có kiểu lỏng lẻo và tra các key của nó kèm giá trị mặc định:"),
        code("hcl", `
# modules/static-site/main.tf (first version)
variable "config" {
  type = any
}

resource "aws_s3_bucket_public_access_block" "this" {
  count  = lookup(var.config, "block_public_access", false) ? 1 : 0
  bucket = aws_s3_bucket.this.id
  # ...
}

# infra/sites.tf
module "admin" {
  source = "./modules/static-site"
  config = {
    name                = "admin"
    block_public_acess  = true    # typo
  }
}`, "two files"),
        code("text", `
$ terraform plan
  # module.admin.aws_s3_bucket.this will be created
  # module.admin.aws_s3_bucket_versioning.this[0] will be created
Plan: 2 to add, 0 to change, 0 to destroy.`, "terminal"),
        bullets([
            "Không lỗi, không cảnh báo: `block_public_acess` chỉ là một key nữa của map kiểu `any`, và `lookup` rơi về `false`.",
            "Giá trị không an toàn lại là giá trị mặc định, nên quên tùy chọn và viết sai nó trông y như nhau.",
            "Module còn có khối `provider \"aws\"` của riêng nó, thứ ghim mọi bên gọi vào một region.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Một module là một thư mục chứa các file .tf.** Các khối `variable` là input của nó, các resource của nó được tạo một lần cho mỗi lần gọi, và các khối `output` là tất cả những gì bên gọi đọc được (`module.admin.bucket_arn`). Địa chỉ resource có thêm tiền tố: `module.admin.aws_s3_bucket.this`.",
            "**Khai báo kiểu cho input.** `object({ versioning = optional(bool, true) })` kiểm tra mọi giá trị bên gọi truyền vào: một string ở chỗ cần bool làm plan thất bại. `optional(type, default)` cho phép bên gọi bỏ qua một attribute và nhận giá trị mặc định.",
            "**Để giá trị mặc định là lựa chọn an toàn.** Terraform bỏ đi những attribute mà một kiểu object không khai báo, dù có kiểu hay không, nên một key viết sai vẫn bị bỏ qua. Điều thay đổi là chuyện xảy ra sau đó: với `block_public_access = optional(bool, true)`, một lỗi gõ nhầm bị bỏ qua vẫn để bucket được bảo vệ.",
            "**Validate điều mà kiểu không diễn đạt được.** Một khối `validation` (`condition` + `error_message`) trên `name` từ chối chữ hoa hoặc dấu cách bằng một thông báo bên gọi hiểu được, trước mọi lời gọi API.",
            "**Output giá trị, không phải cả resource.** `value = aws_s3_bucket.this.arn` là một contract; `value = aws_s3_bucket.this` trao cho bên gọi mọi attribute, và họ bắt đầu phụ thuộc vào những chi tiết bên trong mà sau này bạn không đổi được.",
            "**Để provider cho bên gọi.** Một module tái sử dụng nhiều nhất chỉ khai báo `required_providers`, không bao giờ có khối `provider`: root module quyết định region và thông tin xác thực, rồi truyền chúng vào (hoặc một map `providers = { aws = aws.singapore }`).",
            "**Ghim phiên bản của các module dùng chung.** Một module từ registry nhận `version = \"~> 2.1\"`; một module từ git nhận `?ref=v2.1.0` trong `source` của nó. Các đường dẫn cục bộ `./modules/...` được quản lý phiên bản cùng repository.",
        ]),

        h2("Áp dụng vào dự án"),
        p("Module giữ một `name` đã validate, một object `options` có kiểu với giá trị mặc định an toàn, và hai output:"),
        code("hcl", `
variable "env" {
  type = string
}

variable "name" {
  type = string
  validation {
    condition     = length(var.name) > 0 && length(var.name) <= 20 && lower(var.name) == var.name && length(split(" ", var.name)) == 1
    error_message = "name must be 1-20 lowercase characters without spaces."
  }
}

variable "options" {
  type = object({
    versioning          = optional(bool, true)
    block_public_access = optional(bool, true)
  })
  default = {}
}

variable "tags" {
  type    = map(string)
  default = {}
}

resource "aws_s3_bucket" "this" {
  bucket = "rice-rocket-\${var.env}-\${var.name}"
  tags   = merge(var.tags, { Site = var.name })
}

resource "aws_s3_bucket_public_access_block" "this" {
  count                   = var.options.block_public_access ? 1 : 0
  bucket                  = aws_s3_bucket.this.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_versioning" "this" {
  count  = var.options.versioning ? 1 : 0
  bucket = aws_s3_bucket.this.id
  versioning_configuration {
    status = "Enabled"
  }
}

output "bucket" {
  value = aws_s3_bucket.this.bucket
}

output "bucket_arn" {
  value = aws_s3_bucket.this.arn
}`, "modules/static-site/main.tf"),
        p("Root module gọi nó một lần cho mỗi site và nắm provider:"),
        code("hcl", `
provider "aws" {
  region = "ap-southeast-1"
}

module "web" {
  source  = "./modules/static-site"
  env     = var.env
  name    = "web"
  options = { versioning = true }
  tags    = local.tags
}

module "admin" {
  source = "./modules/static-site"
  env    = var.env
  name   = "admin"
  tags   = local.tags
}

output "web_bucket_arn" {
  value = module.web.bucket_arn
}`, "infra/sites.tf"),
        callout("info", "Một file hay ba file",
            "Module thường được tách thành `variables.tf`, `main.tf` và `outputs.tf`. Terraform đọc mọi file .tf của thư mục như một cấu hình, nên việc tách chỉ dành cho con người; thử thách giữ chúng trong một file."),

        h2("Kiểm chứng"),
        code("bash", `
terraform init          # installs the local module next to the providers
terraform validate
# Success! The configuration is valid.
terraform plan -var env=staging
#   # module.admin.aws_s3_bucket.this will be created
#   # module.admin.aws_s3_bucket_public_access_block.this[0] will be created
#   # module.admin.aws_s3_bucket_versioning.this[0] will be created
#   # module.web.aws_s3_bucket.this will be created
#   ...
# Plan: 6 to add, 0 to change, 0 to destroy.
grep -rn 'provider "' modules/   # no output: the module configures no provider`, "terminal"),
        p("Hãy cố tình thử một kiểu sai (`options = { versioning = \"yes\" }`): plan dừng lại ở lần gọi đó với lỗi giá trị không hợp lệ cho `versioning` trước khi bất cứ thứ gì được tạo."),

        h2("Lỗi thường gặp"),
        bullets([
            "**Giá trị mặc định không an toàn.** Một lỗi gõ nhầm hoặc một tùy chọn bị thiếu sẽ rơi về giá trị mặc định, nên mặc định `false` cho một lớp bảo vệ là một lỗ hổng. Hãy đọc mọi giá trị mặc định của `optional(...)` và tự hỏi chuyện gì xảy ra khi bên gọi quên nó.",
            "**Chuyển resource hiện có vào một module.** Các địa chỉ thay đổi (`aws_s3_bucket.web` trở thành `module.web.aws_s3_bucket.this`) và plan hiện hủy rồi tạo lại. Hãy thêm các khối `moved` trước khi apply; bài 5 nói về chúng.",
            "**Output làm rò rỉ chi tiết bên trong.** Một output chứa cả resource cho bên gọi đọc bất cứ thứ gì; đổi tên một attribute bên trong module khi đó sẽ làm hỏng code của họ. Hãy grep `module.<name>.` ở các bên gọi trước khi thay đổi một output.",
        ]),

        p("Giờ hãy viết module. Trình soạn thảo bắt đầu từ `modules/static-site/main.tf` nhưng thiếu các khối chính, mỗi chỗ được đánh dấu bằng một dòng `# [ ]`: bấm vào một mảnh để điền vào một dòng, hoặc kéo nó thả vào dòng đó. Một số mảnh cố tình lặp lại sai lầm của module đầu tiên. Chạy code plan một root module gọi module của bạn cho site web và site admin, rồi thử một kiểu sai, một tên không hợp lệ và một site không có versioning."),
        challenge("chal_coding_tf_142"),
    ],
});
