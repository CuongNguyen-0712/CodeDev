# Glossary (en → vi)

Use these Vietnamese terms in every `messages/vi/*.json` file so the same thing reads the same way everywhere.

| English | Tiếng Việt |
| --- | --- |
| course | khóa học |
| lesson | bài học |
| chapter / module | chương |
| challenge | thử thách |
| quiz | bài trắc nghiệm |
| coding challenge | bài tập lập trình |
| hint | gợi ý |
| test case | ca kiểm thử |
| roadmap | lộ trình |
| step (roadmap) | bước |
| leaderboard | bảng xếp hạng |
| points | điểm |
| level (learner) | cấp |
| level (course difficulty) | trình độ |
| enroll | đăng ký học |
| sign in | đăng nhập |
| sign up | đăng ký tài khoản |
| sign out | đăng xuất |
| free | miễn phí |
| instructor | giảng viên |
| progress | tiến độ |
| settings | cài đặt |
| profile | hồ sơ |
| notifications | thông báo |
| messages | tin nhắn |
| contacts | danh bạ |
| feedback | góp ý |
| order | đơn hàng |
| checkout | thanh toán |
| username | tên đăng nhập |
| learner / student | người học |
| dashboard / home (signed-in) | Trang chủ |
| code (source code) | code (never "mã"; "mã" is for codes like a verification code) |
| reset (back to the starting state) | đặt lại |
| restore (bring back an earlier version) | khôi phục |

## Voice

- Address the learner as "bạn". Never "quý khách".
- Short sentences.

## Not translated

Programming language names, course / lesson / chapter titles (database content), code, runner output,
user-written content, rank names (Rookie, Learner, Practitioner, Elite, Master, Legend), "CodeDev",
"EXP", "Premium".

Loanwords Vietnamese UIs keep as-is: "Email", "Blog", "Video", "Code", "Quiz".

A vi value identical to its en value fails `__tests__/i18n/messages.test.js` unless its key path is listed
in `messages/untranslated.json`; add a key there only for the names above.
