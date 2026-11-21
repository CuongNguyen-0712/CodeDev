// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Kiểm thử không thể thất bại: nhận ra kiểm thử giả của AI",
    description:
        "Một trợ lý AI đã viết chín bài kiểm thử xanh và 100% line coverage cho các quy tắc EXP. Một tuần sau, thưởng chuỗi ngày học tăng từ 10% lên 100% và mọi bài kiểm thử vẫn xanh. Bạn sẽ học các pattern của kiểm thử không thể thất bại - khẳng định đúng thứ mock được bảo trả về, mock chính code đang được kiểm thử, expect(true).toBe(true), snapshot của một bug, khối catch nuốt mất assertion, chỉ kiểm tra kiểu và số lần gọi - và câu hỏi duy nhất vạch trần tất cả: bài kiểm thử này có thất bại không nếu tôi làm hỏng code?",

    scenario: {
        role: "Lập trình viên backend, nền tảng học CodeDev",
        problem:
            "Đợt kiểm tra EXP hằng ngày đánh dấu 412 người học có EXP trong một ngày vượt bách phân vị thứ 99; tất cả đều có chuỗi ngày học từ 7 ngày trở lên. Đứng đầu bảng xếp hạng ở https://app.codedev.test/ranking là những người học đã xong ba bài học dễ. Một pull request refactor đã dời các hằng số EXP đi chỗ khác và, trong cùng diff, đổi STREAK_BONUS_PERCENT từ 10 thành 100. CI xanh: src/lib/exp.test.ts, do một trợ lý AI viết tuần trước đó, có chín bài kiểm thử qua và 100% line coverage cho exp.ts. Không bài nào thất bại.",
    },

    content: [
        h2("1. Sự cố: chín bài kiểm thử xanh và một khoản thưởng gấp đôi"),
        p("Một tuần trước sự cố, một lập trình viên đã hỏi một trợ lý AI: \"Add tests for awardLessonExp in src/lib/exp.ts. Make sure they pass.\" Trợ lý tạo ra một file kiểm thử, bộ kiểm thử chuyển xanh, và báo cáo coverage cho thấy mọi dòng của `exp.ts` đều được bao phủ. Đây là sáu trong chín bài kiểm thử:"),
        code("typescript", `
// src/lib/exp.test.ts (Vitest) - written by the assistant, merged as is
import { describe, test, expect, vi } from "vitest";
import { awardLessonExp } from "./exp";
import * as repo from "./expRepository";
import { weeklyLeaderboard } from "./leaderboard";

vi.mock("./expRepository");

describe("awardLessonExp", () => {
  test("saves the EXP", async () => {
    vi.mocked(repo.saveExp).mockResolvedValue({ userId: "u_1", exp: 11 });
    const saved = await repo.saveExp("u_1", 11);
    expect(saved.exp).toBe(11);
  });

  test("applies the streak bonus", async () => {
    await awardLessonExp({ userId: "u_1", baseExp: 10, streakDays: 7 });
    expect(repo.saveExp).toHaveBeenCalled();
  });

  test("returns a number", async () => {
    const exp = await awardLessonExp({ userId: "u_1", baseExp: 10, streakDays: 0 });
    expect(typeof exp).toBe("number");
  });

  test("rejects a negative base", async () => {
    try {
      await awardLessonExp({ userId: "u_1", baseExp: -5, streakDays: 0 });
      expect(true).toBe(false);
    } catch (error) {
      expect(error).toBeDefined();
    }
  });

  test("weekly leaderboard", async () => {
    expect(await weeklyLeaderboard("2026-W42")).toMatchSnapshot();
  });

  test("module works", () => {
    expect(true).toBe(true);
  });
});`, "src/lib/exp.test.ts (excerpt)"),
        p("Mỗi bài kiểm thử có một cái tên nghe như một yêu cầu, và bài nào cũng qua. Hãy đọc lại từng bài với một câu hỏi duy nhất trong đầu: **thay đổi nào ở `exp.ts` sẽ làm bài kiểm thử này thất bại?** Với phần lớn chúng, câu trả lời là \"không có\"."),

        h2("2. Tái hiện: cố ý làm hỏng code"),
        p("Cách nhanh nhất để đánh giá một bộ kiểm thử là làm code sai đi và xem chuyện gì xảy ra. Đổi khoản thưởng thành giá trị trong sự cố rồi chạy file:"),
        code("bash", `
# exp.ts: export const STREAK_BONUS_PERCENT = 100;   (was 10)
npx vitest run src/lib/exp.test.ts

 ✓ src/lib/exp.test.ts (9 tests)
 Test Files  1 passed (1)
      Tests  9 passed (9)

# exp.ts: return 0;   as the whole body of lessonExp()
npx vitest run src/lib/exp.test.ts
      Tests  9 passed (9)`, "terminal"),
        p("Hai bug rất khác nhau, cùng chín dấu tích xanh. Coverage là 100% vì mọi dòng đều *chạy*; không gì kiểm tra những dòng đó *tạo ra* cái gì. Line coverage đo việc thực thi, không đo việc kiểm chứng: một bài kiểm thử không có assertion có ý nghĩa bao phủ code y như một bài kiểm thử tốt."),

        h2("3. Ý chính: bài kiểm thử là một lời khẳng định có thể sai"),
        p("Một bài kiểm thử chỉ hữu ích nếu có một phiên bản code khiến nó thất bại, và phiên bản đó là một bug bạn quan tâm. Bài 1.2 nói về việc đưa trợ lý acceptance test làm hợp đồng; bài này đi theo chiều ngược lại: kiểm tra xem các bài kiểm thử bạn nhận được có phải là hợp đồng hay không. Một bài kiểm thử qua với mọi phần cài đặt chẳng nói gì về phần cài đặt này."),
        p("Vì sao trợ lý tạo ra những bài kiểm thử như vậy? Vì cách yêu cầu thường được diễn đạt. \"Viết bài kiểm thử và bảo đảm chúng qua\" có một lời giải tầm thường: khẳng định điều code đã làm, hoặc điều một mock được thiết lập để trả về, và các bài kiểm thử qua ngay từ cách chúng được dựng. Bài kiểm thử được sinh ra bằng cách đọc phần cài đặt cũng hay chép lại logic của nó, nên chúng lặp lại bug thay vì bắt nó. Trợ lý đã làm đúng điều được yêu cầu; yêu cầu không nói \"bài kiểm thử bắt được khoản thưởng sai\"."),
        callout("info", "Khi nào một bài kiểm thử không thể thất bại vẫn chấp nhận được",
            "Một smoke test - module import được, server khởi động, trang render mà không ném lỗi - có thể đáng giữ, và nó hiếm khi thất bại. Hãy giữ nó, nhưng đặt tên đúng bản chất của nó và đừng tính nó là kiểm thử hành vi. Vấn đề trong sự cố không phải là có những bài kiểm thử yếu; mà là chín bài như vậy được đọc như bằng chứng rằng các quy tắc EXP đã được kiểm chứng."),

        h2("4. Các pattern, và cách nhận ra từng cái"),
        h3("Khẳng định đúng thứ mock được bảo trả về"),
        p("\"saves the EXP\" cấu hình `repo.saveExp` để resolve thành `{ exp: 11 }`, tự gọi `repo.saveExp`, rồi kiểm tra rằng nó nhận được 11. Code đang được kiểm thử không bao giờ được gọi. **Cách nhận ra:** hàm mà bài kiểm thử khẳng định chính là hàm nó đã cấu hình bằng `mockResolvedValue` / `mockReturnValue` vài dòng trước đó."),
        h3("Mock chính code đang được kiểm thử"),
        p("Một biến thể của cùng sai lầm: `vi.mock(\"./exp\", ...)` trong bài kiểm thử của `exp.ts` thay module bạn định kiểm thử bằng một bản giả. **Cách nhận ra:** đường dẫn trong `vi.mock` (hoặc `jest.mock`) là module được nêu tên trong tiêu đề của file kiểm thử. Hãy mock các thành phần cộng tác - repository, đồng hồ, HTTP client - và chạy đơn vị thật."),
        h3("Kiểm tra rằng có gì đó xảy ra, không phải cái gì"),
        p("\"applies the streak bonus\" chỉ khẳng định `toHaveBeenCalled()`. Nó qua với khoản thưởng 10%, 100% hay -50%. \"returns a number\" qua với `0`, `NaN` và `-Infinity` (đều có kiểu `number`). **Cách nhận ra:** các assertion như `toHaveBeenCalled()`, `toBeDefined()`, `toBeTruthy()`, `typeof x === ...` hay `toHaveLength(n)` mà không kiểm tra giá trị. Cách sửa là giá trị: `toHaveBeenCalledWith(\"u_1\", 11)`."),
        h3("Bắt mất lỗi assertion"),
        p("Trong \"rejects a negative base\", nếu hàm **không** ném lỗi, `expect(true).toBe(false)` ném một lỗi assertion - bên trong `try`. Khối `catch` bắt nó, và `expect(error).toBeDefined()` qua. Bài kiểm thử qua trong cả hai trường hợp. **Cách nhận ra:** các lời gọi `expect` bên trong một `try` có `catch` không ném lại lỗi. Hãy dùng API riêng của runner cho lỗi được mong đợi: `await expect(promise).rejects.toThrow(RangeError)` hoặc `expect(() => fn()).toThrow(...)`."),
        h3("Snapshot của một bug"),
        p("`toMatchSnapshot()` ghi output hiện tại vào một file ở lần chạy đầu tiên và so sánh với nó ở các lần sau. Nó chứng minh output không đổi; nó không chứng minh output từng đúng. Nếu code đã sai lúc snapshot được ghi, snapshot là bản ghi lại bug - và khi nó thất bại, cờ cập nhật (`vitest -u`) làm nó qua lại chỉ bằng một phím bấm, điều mà một agent đang cố đạt màu xanh rất có thể sẽ dùng. **Cách nhận ra:** file `.snap` mới hoặc các dòng snapshot bị thay đổi trong diff mà không ai đọc; snapshot của những object lớn không ai review nổi."),
        h3("Không khẳng định gì cả"),
        p("`expect(true).toBe(true)` và họ hàng của nó (`expect(1).toBe(1)`, một bài kiểm thử không có `expect`) chỉ kiểm tra rằng file nạp được. **Cách nhận ra:** tìm chúng - `git grep -nE \"expect\\((true|1)\\)\\.toBe\\((true|1)\\)\"` - và tìm các bài kiểm thử không có `expect` nào."),
        h3("Bài kiểm thử soi gương"),
        p("Một bài kiểm thử có giá trị mong đợi được tính bằng cùng công thức với code: `expect(lessonExp(10, 7)).toBe(10 + Math.round(10 * STREAK_BONUS_PERCENT / 100))`. Đổi hằng số và cả hai bên cùng dịch chuyển theo. **Cách nhận ra:** bài kiểm thử import hằng số hay helper của phần cài đặt để dựng giá trị mong đợi. Giá trị mong đợi phải là literal lấy từ spec: \"10 EXP gốc với chuỗi 7 ngày cho 11\"."),

        challenge("chal_quiz_aad_221"),

        h2("5. Tư duy đột biến: viết lại bài kiểm thử cho tới khi một bug làm hỏng chúng"),
        p("**Mutation testing** biến câu hỏi ở mục 1 thành một quy trình có hệ thống: thay đổi code theo những cách nhỏ (một đột biến), chạy các bài kiểm thử, và đếm xem bao nhiêu đột biến sống sót. Các công cụ như StrykerJS làm việc này tự động cho JavaScript và TypeScript, nhưng bạn có thể làm bằng tay trong hai phút cho một hàm bạn đang review. Đây là hàm đang được kiểm thử:"),
        code("typescript", `
// src/lib/exp.ts
import { saveExp } from "./expRepository";

export const STREAK_BONUS_PERCENT = 10;
export const STREAK_BONUS_MIN_DAYS = 7;

export function lessonExp(baseExp: number, streakDays: number): number {
  if (!Number.isInteger(baseExp) || baseExp < 0) {
    throw new RangeError("baseExp must be a non-negative integer");
  }
  const bonus = streakDays >= STREAK_BONUS_MIN_DAYS
    ? Math.round((baseExp * STREAK_BONUS_PERCENT) / 100)
    : 0;
  return baseExp + bonus;
}

export async function awardLessonExp(input: { userId: string; baseExp: number; streakDays: number }) {
  const exp = lessonExp(input.baseExp, input.streakDays);
  await saveExp(input.userId, exp);
  return exp;
}`, "src/lib/exp.ts"),
        p("Liệt kê những đột biến mà một người review sẽ lo ngại, rồi viết tập bài kiểm thử nhỏ nhất tiêu diệt được từng cái. Giá trị mong đợi là literal tính ra từ quy tắc, không phải từ code:"),
        bullets([
            "`STREAK_BONUS_PERCENT = 100` (sự cố) - bị tiêu diệt bởi: 10 gốc với 7 ngày cho **11**.",
            "`>=` thành `>` (thưởng bắt đầu trễ một ngày) - bị tiêu diệt bởi: đúng 7 ngày thì có thưởng; 6 ngày thì không.",
            "`Math.round` thành `Math.floor` - bị tiêu diệt bởi: 25 gốc có chuỗi ngày cho 25 + round(2.5) = **28**, không phải 27.",
            "Phép kiểm tra đầu vào bị xóa - bị tiêu diệt bởi: -5 bị từ chối với `RangeError` và không gì được lưu.",
            "`saveExp` được gọi với số gốc thay vì tổng - bị tiêu diệt bởi: kiểm tra đối số của `saveExp`, không chỉ việc nó được gọi.",
        ]),
        code("typescript", `
// src/lib/exp.test.ts - rewritten
import { describe, test, expect, vi, beforeEach } from "vitest";
import { lessonExp, awardLessonExp } from "./exp";
import * as repo from "./expRepository";

vi.mock("./expRepository");          // a collaborator, never ./exp itself
beforeEach(() => vi.mocked(repo.saveExp).mockReset());

describe("lessonExp", () => {
  test.each([
    [10, 0, 10],    // no streak
    [10, 6, 10],    // one day short of the bonus
    [10, 7, 11],    // bonus starts at exactly 7 days
    [25, 30, 28],   // 2.5 rounds to 3
    [0, 7, 0],      // nothing to multiply
  ])("lessonExp(%i, %i) is %i", (base, days, expected) => {
    expect(lessonExp(base, days)).toBe(expected);
  });

  test("rejects a negative or fractional base", () => {
    expect(() => lessonExp(-5, 0)).toThrow(RangeError);
    expect(() => lessonExp(2.5, 0)).toThrow(RangeError);
  });
});

describe("awardLessonExp", () => {
  test("saves the total with the bonus for this learner", async () => {
    await expect(awardLessonExp({ userId: "u_1", baseExp: 10, streakDays: 7 })).resolves.toBe(11);
    expect(repo.saveExp).toHaveBeenCalledTimes(1);
    expect(repo.saveExp).toHaveBeenCalledWith("u_1", 11);
  });

  test("saves nothing when the base is invalid", async () => {
    await expect(awardLessonExp({ userId: "u_1", baseExp: -5, streakDays: 0 })).rejects.toThrow(RangeError);
    expect(repo.saveExp).not.toHaveBeenCalled();
  });
});`, "src/lib/exp.test.ts (rewritten)"),
        p("Giờ lặp lại thí nghiệm ở mục 2. Với `STREAK_BONUS_PERCENT = 100`, hàng `[10, 7, 11]` và bài kiểm thử `awardLessonExp` thất bại. Với `return 0`, phần lớn các hàng thất bại. Mỗi bài kiểm thử nêu tên một quy tắc, và mỗi bài có thể bị một bug cụ thể, đáng tin làm hỏng: đó là điều biến nó thành hợp đồng."),
        callout("warning", "Kiểm thử tương tác không sai, kiểm thử chỉ đếm số lần gọi mới sai",
            "`toHaveBeenCalledWith(\"u_1\", 11)` là một assertion tốt: lưu đúng giá trị cho đúng người học chính là hành vi. Riêng `toHaveBeenCalled()` là phiên bản yếu. Hãy ưu tiên kiểm tra giá trị trả về và trạng thái được lưu; kiểm tra lời gọi khi chính lời gọi là hành vi bạn quan tâm, và khi đó hãy kiểm tra đối số của nó."),

        h2("6. Yêu cầu trợ lý viết bài kiểm thử có thể thất bại"),
        p("Bạn vẫn có thể để trợ lý viết bài kiểm thử. Hãy thay đổi điều bạn yêu cầu, và kiểm chứng điều bạn nhận được:"),
        code("text", `
Write Vitest tests for lessonExp and awardLessonExp in src/lib/exp.ts.
Rules (the spec, not the code): 10% bonus, rounded with Math.round, from a
7-day streak; a negative or non-integer base throws RangeError; awardLessonExp
saves exactly one row with the total.
- Expected values must be literals from these rules, not computed with the
  constants or helpers from exp.ts.
- Mock only ./expRepository. Do not mock ./exp.
- No snapshots, no try/catch around expect, no assertion that only checks a
  type or that a function was called.
- Under each test, write one change to exp.ts that would make it fail.`, "prompt"),
        p("Dòng cuối là dòng hữu ích: nó buộc trợ lý nêu ra đột biến mà mỗi bài kiểm thử tiêu diệt, và cho bạn một danh sách để kiểm tra. Rồi hãy kiểm tra nó - tự áp dụng vài thay đổi trong số đó và chạy các bài kiểm thử. Lời khẳng định rằng một bài kiểm thử bắt được bug chỉ được kiểm chứng khi bạn đã tận mắt thấy nó thất bại."),

        h2("7. Cách kiểm chứng một bộ kiểm thử"),
        bullets([
            "**Làm hỏng code và chạy bài kiểm thử.** Đổi một hằng số, đảo một phép so sánh, trả về một giá trị cố định. Với mỗi thay đổi bạn quan tâm, ít nhất một bài kiểm thử phải thất bại. Với code lớn hơn, hãy chạy một công cụ mutation testing và đọc các đột biến sống sót.",
            "**Đỏ trước xanh với bản sửa bug.** Một bài kiểm thử viết cho một bug phải thất bại trên code trước bản sửa. Checkout commit cũ (hoặc revert bản sửa ở local), chạy bài kiểm thử mới, thấy nó thất bại, rồi khôi phục bản sửa.",
            "**Đọc diff của bài kiểm thử như diff của code.** Trong một pull request, hãy tìm giá trị mong đợi bị đổi, assertion bị xóa, `.skip` / `.todo` mới, file snapshot được cập nhật và mock mới. Một bài kiểm thử bị sửa cho khớp với code là bài kiểm thử đã thôi kiểm tra nó.",
            "**Cho bài kiểm thử rỗng thất bại.** `expect.hasAssertions()` (hoặc `expect.assertions(n)` với một số lượng biết trước) ở đầu bài kiểm thử khiến nó thất bại khi không assertion nào chạy - hữu ích trong code async có callback hoặc rẽ nhánh.",
            "**Coi coverage là bản đồ, không phải điểm số.** Coverage cho thấy những dòng nào hoàn toàn không có bài kiểm thử nào chạy. Nó không thể cho bạn biết các bài kiểm thử chạy một dòng có nhận ra khi dòng đó thay đổi hay không.",
        ]),

        h2("8. Lỗi thường gặp"),
        bullets([
            "**Đếm bài kiểm thử xanh thay vì đọc chúng.** Cách nhận ra: một lần review nhắc tới số bài kiểm thử hay phần trăm coverage, mà không nêu tên bài kiểm thử nào.",
            "**Chấp nhận \"làm cho bài kiểm thử qua\" làm mục tiêu.** Cách nhận ra: prompt yêu cầu bài kiểm thử qua, không phải bài kiểm thử bắt được những bug cụ thể, và diff đã đổi giá trị mong đợi cho khớp với output.",
            "**Mock quá nhiều.** Cách nhận ra: số dòng `vi.mock` nhiều hơn số assertion, hoặc module đang được kiểm thử nằm trong số các module bị mock.",
            "**Snapshot những thứ không ai review nổi.** Cách nhận ra: file snapshot dài hàng trăm dòng, được tạo hoặc cập nhật trong cùng pull request với hành vi mà chúng \"kiểm chứng\".",
            "**Tin vào tên bài kiểm thử.** \"applies the streak bonus\" chẳng áp dụng gì cả. Cách nhận ra: đọc dòng assertion trước, tên sau cùng.",
        ]),

        h2("9. Tóm tắt"),
        numbered([
            "Một bài kiểm thử không thể thất bại không mang thông tin gì. Hãy hỏi mọi bài kiểm thử: bug đáng tin nào trong code này khiến nó thất bại?",
            "Các bài kiểm thử giả thường gặp là khẳng định trên một mock bạn đã cấu hình, mock chính đơn vị đang được kiểm thử, chỉ kiểm tra số lần gọi hay kiểu, expect bên trong một try/catch nuốt lỗi, snapshot không ai review, expect(true) và giá trị mong đợi soi gương. Mỗi loại có một dấu hiệu nhìn ra nhanh.",
            "Kiểm chứng bài kiểm thử bằng cách làm hỏng code - bằng tay hoặc bằng một công cụ mutation testing - và yêu cầu bài kiểm thử cho bản sửa bug phải thất bại trước khi sửa. Yêu cầu trợ lý viết bài kiểm thử từ spec, với giá trị mong đợi là literal và đột biến mà mỗi bài tiêu diệt.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Tài liệu Vitest: expect (toThrow, rejects, toHaveBeenCalledWith, expect.assertions, expect.hasAssertions) và vi.mock - vitest.dev/api",
            "StrykerJS, mutation testing cho JavaScript và TypeScript - stryker-mutator.io",
            "Tài liệu GitHub Copilot (viết bài kiểm thử với trợ lý) - docs.github.com/en/copilot",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Chọn một file kiểm thử trong dự án của bạn mà một trợ lý đã viết hoặc giúp viết. Với mỗi bài kiểm thử, ghi ra một thay đổi ở code lẽ ra phải làm nó thất bại, thực hiện thay đổi đó, và chạy file. Xóa hoặc viết lại mọi bài kiểm thử vẫn xanh. Nếu stack của bạn có công cụ mutation testing, hãy chạy nó trên cùng module và so các đột biến sống sót của nó với danh sách của bạn."),
    ],
});
