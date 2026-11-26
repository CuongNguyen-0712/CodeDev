// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Remote state và locking",
    description:
        "Rice Rocket để terraform.tfstate trong git cho đến khi hai lần apply cùng lúc làm mất một bucket khỏi state và một đợt review bảo mật tìm thấy mật khẩu database trong lịch sử. Bạn sẽ học state chứa gì, một backend S3 có mã hóa và lock file giữ cho mỗi lúc chỉ một bên ghi như thế nào, vì sao khối backend không nhận biến, rồi sửa cấu hình backend.",

    scenario: {
        role: "Lập trình viên backend tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "Giờ đã có kỹ sư thứ hai cùng thay đổi hạ tầng, và CI plan mọi pull request. File state ánh xạ các resource của Terraform tới các đối tượng AWS thật lại là một file trong repository, được sao chép về mọi laptop.",
    },

    content: [
        h2("Bối cảnh"),
        p("Mai và Tuấn mỗi người pull main, thêm một resource rồi chạy `terraform apply` trong cùng một phút, cả hai đều dựa trên `infra/terraform.tfstate` lấy từ git:"),
        code("text", `
mai:  + aws_s3_bucket.web                     Apply complete! Resources: 1 added.
tuan: + aws_cloudwatch_log_group.worker       Apply complete! Resources: 1 added.

$ git log --oneline -2 -- infra/terraform.tfstate
9f2c1d0 apply: worker log group      (tuan)
41ab7e3 apply: web bucket            (mai, merge conflict resolved with "take theirs")

$ terraform plan
  # aws_s3_bucket.web will be created
Plan: 1 to add, 0 to change, 0 to destroy.`, "terminal"),
        bullets([
            "Cả hai lần apply đều bắt đầu từ cùng một state; state của Tuấn, được commit sau cùng, không có ghi nhận nào về bucket của Mai. Bucket tồn tại trong AWS, và plan kế tiếp muốn tạo lại nó (rồi thất bại: tên đã có người dùng).",
            "Sau đó một đợt review bảo mật grep lịch sử: các phiên bản trước của state chứa attribute `password` của database dưới dạng plain text.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**State là bộ nhớ của Terraform.** Nó ánh xạ mỗi địa chỉ resource tới id của đối tượng thật và các attribute được biết gần nhất của nó, kể cả secret, bằng JSON thuần. Plan so sánh cấu hình với state; thứ gì thiếu trong state thì trông như mới.",
            "**Backend quyết định state nằm ở đâu.** Backend `s3` giữ một file state cho mỗi `key` trong một bucket. Hãy bật versioning cho bucket đó (để rollback một lần ghi state hỏng) và để nó private; đặt `encrypt = true` để object được mã hóa khi lưu trữ.",
            "**Mỗi lúc chỉ một bên ghi.** Khi có locking, plan và apply lấy một lock trên file state và nhả nó khi kết thúc; thao tác thứ hai thất bại với `Error acquiring the state lock` thay vì ghi đè lên thao tác đầu. Các bản release Terraform gần đây có thể lock bằng một lock file trong cùng bucket (`use_lockfile = true`, xuất hiện khoảng bản 1.10); kiểu locking cũ bằng bảng DynamoDB đã bị deprecated ở đó. Hãy xem release notes của phiên bản bạn ghim.",
            "**Không có biến trong backend.** Terraform cấu hình backend trước khi tính giá trị các biến, nên các argument của backend là giá trị viết thẳng. Những giá trị khác nhau theo môi trường (`key`) nằm trong một cấu hình từng phần: một file `.tfbackend` truyền vào bằng `terraform init -backend-config=...`.",
            "**Ghim công cụ.** `required_version` từ chối chạy với một Terraform nằm ngoài khoảng cho phép, trước khi bất cứ thứ gì chạm vào state; một CLI cũ trên laptop không thể ghi ra một state mà những người khác không còn đọc được.",
            "**Chuyển state.** `terraform init -migrate-state` sao chép state cục bộ hiện có sang backend mới; `terraform force-unlock <ID>` chỉ gỡ một lock khi đã biết chắc bên giữ nó đã chết.",
        ]),

        h2("Áp dụng vào dự án"),
        p("Bucket chứa state được tạo một lần, bằng tay hoặc từ một cấu hình riêng nhỏ xíu (bật versioning, chặn truy cập công khai). Sau đó khối backend giữ những gì mọi môi trường dùng chung, và hai file nhỏ giữ phần khác nhau:"),
        code("hcl", `
terraform {
  required_version = ">= 1.11.0, < 2.0.0"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
  }

  backend "s3" {
    bucket       = "rice-rocket-terraform-state"
    region       = "ap-southeast-1"
    encrypt      = true
    use_lockfile = true
  }
}`, "infra/backend.tf"),
        code("hcl", `
# backends/staging.s3.tfbackend
key = "staging/terraform.tfstate"

# backends/production.s3.tfbackend
key = "production/terraform.tfstate"`, "infra/backends/"),
        callout("warning", "Mật khẩu đã lộ thì vẫn là đã lộ",
            "Chuyển state ra khỏi git không xóa nó khỏi 41 commit đang chứa nó. Hãy rotate mật khẩu database, và thôi hẳn việc đưa nó vào state: `manage_master_user_password = true` (bài 2) để RDS giữ nó trong Secrets Manager."),

        h2("Kiểm chứng"),
        code("bash", `
cd infra
terraform init -backend-config=backends/staging.s3.tfbackend -migrate-state
# Successfully configured the backend "s3"! Terraform will automatically
# use this backend unless the backend configuration changes.
aws s3 ls s3://rice-rocket-terraform-state/staging/
# 2026-11-05 07:30:12      18734 terraform.tfstate
git rm --cached terraform.tfstate && echo "*.tfstate*" >> ../.gitignore

# While Mai's apply runs, Tuan's stops at once:
terraform apply tfplan
# Error: Error acquiring the state lock
# Lock Info:
#   Path:      rice-rocket-terraform-state/staging/terraform.tfstate
#   Operation: OperationTypeApply
#   Who:       mai@mai-laptop`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**Một key cho mọi môi trường.** Không có `-backend-config` theo từng môi trường, staging và production dùng chung một file state và mỗi plan muốn hủy resource của bên kia. Phát hiện nó bằng `terraform state list`: resource của cả hai môi trường nằm trong một danh sách.",
            "**Force-unlock một lock còn sống.** Một lock trông như bị kẹt thường là một lần apply chạy lâu. Hãy đọc `Who` và `Created` trong Lock Info và hỏi người đó (hoặc kiểm tra job CI) trước khi `force-unlock`.",
            "**Một bucket state đọc được.** Ai đọc được bucket thì đọc được mọi secret trong mọi file state. Phát hiện nó bằng bucket policy và IAM access analyzer; chỉ cấp quyền đọc cho role của CI và những người apply, không ai khác.",
        ]),

        challenge("chal_quiz_tf_131"),
        p("Giờ hãy sửa backend. Trình soạn thảo bắt đầu từ `infra/backend.tf` nhưng thiếu các dòng chính, mỗi chỗ được đánh dấu bằng một dòng `# [ ]`: bấm vào một mảnh để điền vào một dòng, hoặc kéo nó thả vào dòng đó. Một số mảnh cố tình là sai lầm của file cũ. Chạy code mô phỏng `terraform init` cho từng môi trường với file `.tfbackend` của nó, và hai lần apply bắt đầu cùng một thời điểm."),
        challenge("chal_coding_tf_132"),
    ],
});
