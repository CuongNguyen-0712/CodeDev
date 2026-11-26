// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "Controlled form & validation mà kiểu kiểm tra được",
    description:
        "Form Create course (tạo khóa học) của giảng viên đã lưu một khóa học có title rỗng và giá được gõ là \"12abc\": các input là uncontrolled và chỉ có API kiểm tra chúng, một cách lỏng lẻo. Bạn sẽ học khi nào một input nên là controlled, cách giữ một form trong một object state có kiểu, cách viết validate(values) thành một hàm thuần mà compiler buộc bạn phải kiểm tra kết quả, khi nào hiện lỗi, cách chặn submit hai lần và cách đưa lỗi của server về đúng field của chúng - và khi nào một form uncontrolled với FormData là lựa chọn đơn giản hơn.",

    scenario: {
        role: "Lập trình viên frontend, công cụ cho giảng viên của CodeDev",
        problem:
            "Team nội dung tìm thấy trong danh sách admin một khóa học nháp không có title, giá 12 VND. Giảng viên đã gõ nhầm \"12abc\" vào ô giá và nhấn Enter trước khi điền title. Form Create course tại https://app.codedev.test/teach/new chỉ đọc các input của nó qua ref vào lúc submit và gửi chúng đi nguyên trạng; API parse giá bằng parseFloat (hàm này đọc \"12abc\" thành 12) và chỉ kiểm tra rằng có tồn tại field title. Lần thử sửa đầu tiên thêm state cho input giá và sinh ra một cảnh báo mới trong console: \"A component is changing an uncontrolled input to be controlled\" (một component đang đổi một input uncontrolled thành controlled).",
    },

    content: [
        h2("1. Sự cố: một form không ai kiểm tra"),
        p("Đây là form đúng như khi được đưa lên production. Các input giữ giá trị của riêng chúng trong DOM, và component đọc chúng qua ref khi form được submit:"),
        code("tsx", `
// features/teach/CreateCourseForm.tsx - the version that shipped
export function CreateCourseForm() {
  const titleRef = useRef<HTMLInputElement>(null);
  const priceRef = useRef<HTMLInputElement>(null);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await api.post("/courses", {
      title: titleRef.current?.value,
      price: priceRef.current?.value,      // "12abc" goes out as it is
    });
  }

  return (
    <form onSubmit={handleSubmit}>
      <input ref={titleRef} name="title" />
      <input ref={priceRef} name="price" />
      <button>Create course</button>
    </form>
  );
}`, "CreateCourseForm.tsx"),
        p("Không gì trong trình duyệt nhìn vào các giá trị trước khi chúng rời đi, và phép kiểm tra của API lỏng hơn mọi người vẫn tưởng. Cũng không có cách nào hiện một lỗi cạnh một field trong lúc giảng viên đang gõ, vì component không biết trong các field có gì cho tới tận phút cuối."),

        h2("2. Tái hiện và đọc bằng chứng"),
        p("Mở form, để trống title, gõ `12abc` vào ô giá và nhấn Enter. Trong DevTools, tab **Network** cho thấy request và payload của nó:"),
        code("text", `
POST https://api.codedev.test/courses        201 Created
Request payload   {"title":"","price":"12abc"}
Response          {"id":"crs_8812","title":"","price":12,"status":"draft"}`, "Network tab"),
        p("Có hai lớp đã để lọt chuyện này. Form gửi đi bất cứ thứ gì được gõ; API chấp nhận nó và âm thầm đổi `\"12abc\"` thành `12`. Bài học này sửa form. API cũng cần bản sửa riêng (một phép kiểm tra chặt trả về `422` kèm lỗi theo field), vì một phép kiểm tra trong trình duyệt không bao giờ bảo vệ server: ai cũng có thể gửi request này bằng `curl`. Việc của form thì khác: cho giảng viên phản hồi nhanh, chính xác để một request hợp lệ là thứ duy nhất họ có thể vô tình gửi đi."),
        p("Sau đó là lần thử sửa đầu tiên, trong **Console**:"),
        code("text", `
Warning: A component is changing an uncontrolled input to be controlled. This is likely caused by
the value changing from undefined to a defined value, which should not happen. Decide between using
a controlled or uncontrolled input element for the lifetime of the component.`, "Console"),
        code("tsx", `
const [price, setPrice] = useState<string>();   // undefined on the first render
<input value={price} onChange={(e) => setPrice(e.target.value)} />`, "the first fix attempt"),
        p("Ở lần render đầu tiên `value` là `undefined`, React đọc điều đó là \"không có prop value\": một input uncontrolled. Sau lần gõ phím đầu tiên nó là một chuỗi: controlled. React cảnh báo vì một input nên là loại này hoặc loại kia trong suốt vòng đời của nó. Cách chữa là không bao giờ truyền `undefined` làm value: hãy bắt đầu với `useState(\"\")`."),

        h2("3. Ý tưởng cốt lõi: ai sở hữu giá trị"),
        p("Một input là **controlled** khi state của React sở hữu giá trị của nó: bạn truyền `value` và cập nhật state trong `onChange`, nên thứ bạn render chính là thứ field hiển thị, ở mọi lần gõ phím. Nó là **uncontrolled** khi DOM sở hữu giá trị: bạn có thể truyền `defaultValue` cho lần render đầu tiên và đọc giá trị sau đó (một ref, hoặc `FormData` khi submit)."),
        bullets([
            "**Dùng input controlled** khi UI cần giá trị trong lúc người dùng gõ: lỗi hiện ra khi họ sửa một field, một nút submit phụ thuộc vào các giá trị, các field phụ thuộc lẫn nhau (một mức giá chỉ hiện với khóa học trả phí), định dạng hoặc giới hạn input, hoặc một bản xem trước trực tiếp của thẻ khóa học.",
            "**Uncontrolled + FormData là ổn** khi bạn chỉ cần các giá trị một lần, lúc submit: một ô tìm kiếm điều hướng sang trang khác, một form đăng ký nhận bản tin, một form ngắn chỉ validate khi submit. React 19 hỗ trợ tốt việc này: `<form action={fn}>` truyền một `FormData` cho `fn`, còn `useActionState` và `useFormStatus` cho bạn kết quả và trạng thái pending. Ít state hơn, ít lần render hơn, không có gì phải giữ đồng bộ.",
            "**Đừng trộn chúng trên một input.** `value` mà không có `onChange` cho ra một field chỉ đọc (React cảnh báo); `value` và `defaultValue` cùng lúc cũng nhận một cảnh báo, vì một input phải là loại này hoặc loại kia; một `value` trở thành `undefined` biến một input controlled thành uncontrolled.",
        ]),
        callout("info", "Validation trong form là cho người dùng, không phải cho bảo mật",
            "Mọi quy tắc form kiểm tra cũng phải được API kiểm tra, vì API mới là ranh giới tin cậy. Phiên bản của form tồn tại để hiện lỗi sớm, cạnh field, bằng lời người dùng hiểu được. Hãy giữ hai bên đồng bộ bằng cách kiểm thử cả hai trên cùng các ví dụ."),
        h3("Một object có kiểu cho cả form"),
        p("Một form là một phần state nhỏ với các quy tắc nối các field của nó với nhau (cùng lý do catalog dùng reducer ở bài 2.1). Hãy giữ các giá trị trong **một object** với một kiểu mô tả chính xác những gì các input giữ - chuỗi, vì đó là thứ một `<input>` đưa cho bạn - và một kiểu riêng cho những gì API cần:"),
        code("typescript", `
// features/teach/courseForm.ts
type Category = "react" | "node" | "sql" | "python" | "devops";
type Level = "beginner" | "intermediate" | "advanced";

export type CourseFormValues = {
  title: string;
  category: Category | "";      // "" = nothing chosen yet in the <select>
  level: Level;
  price: string;                // what the user typed, e.g. "149000" or "12abc"
};

export type CreateCourseInput = {
  title: string;
  category: Category;
  level: Level;
  price: number;                // VND, a whole number
};

export type FieldErrors = Partial<Record<keyof CourseFormValues, string>>;

export const initialValues: CourseFormValues = { title: "", category: "", level: "beginner", price: "" };`, "courseForm.ts"),
        p("`FieldErrors` lấy `keyof CourseFormValues` làm key. Một lỗi gõ nhầm như `errors.prcie = \"...\"` là một lỗi compile, và đổi tên một field trong kiểu values sẽ đánh dấu mọi chỗ còn dùng tên cũ."),
        h3("validate(values): một hàm thuần mà compiler buộc bạn kiểm tra"),
        p("Hãy viết các quy tắc thành một hàm thuần từ values tới một kết quả. Kiểu trả về của nó là một discriminated union: hoặc là các lỗi, hoặc là một input đã được chuyển sang đúng dạng API cần. `createCourse(input: CreateCourseInput)` không thể được gọi với các giá trị thô của form, nên cách duy nhất để có một input hợp lệ là validate trước:"),
        code("typescript", `
export type Validation =
  | { ok: true; input: CreateCourseInput }
  | { ok: false; errors: FieldErrors };

export function validate(values: CourseFormValues): Validation {
  const errors: FieldErrors = {};
  const title = values.title.trim();
  const category = values.category === "" ? null : values.category;

  if (title === "") errors.title = "Enter a title.";
  else if (title.length > 120) errors.title = "Keep the title under 120 characters.";
  if (category === null) errors.category = "Choose a category.";
  if (!/^\\d{1,9}$/.test(values.price)) errors.price = "Enter the price in VND, digits only (0 for a free course).";

  if (category === null || Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, input: { title, category, level: values.level, price: Number(values.price) } };
}`, "courseForm.ts"),
        p("Hãy để ý độ chặt của quy tắc về giá. `Number(\"12abc\")` là `NaN` còn `parseFloat(\"12abc\")` là `12`; không cái nào cho bạn biết người dùng đã nhầm. Một biểu thức chính quy trên cả chuỗi nói chính xác những chuỗi nào được chấp nhận, và chỉ sau đó chuỗi mới được chuyển đổi."),

        h2("4. Ví dụ chi tiết: form, từng bước một"),
        code("tsx", `
type Touched = Partial<Record<keyof CourseFormValues, boolean>>;

export function CreateCourseForm({ onCreated }: { onCreated: (id: string) => void }) {
  const [values, setValues] = useState<CourseFormValues>(initialValues);
  const [touched, setTouched] = useState<Touched>({});
  const [submitted, setSubmitted] = useState(false);
  const [serverErrors, setServerErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const validation = validate(values);                        // derived, never stored (lesson 2.2)
  const errors = validation.ok ? {} : validation.errors;

  function errorFor(field: keyof CourseFormValues): string | undefined {
    if (serverErrors[field]) return serverErrors[field];
    return touched[field] || submitted ? errors[field] : undefined;
  }

  function update<K extends keyof CourseFormValues>(field: K, value: CourseFormValues[K]) {
    setValues((prev) => ({ ...prev, [field]: value }));
    setServerErrors((prev) => ({ ...prev, [field]: undefined }));   // the user is fixing it
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;                                      // a second Enter does nothing
    setSubmitted(true);
    if (!validation.ok) return;                               // errors are now shown on every field
    setPending(true);
    setFormError(null);
    const result = await createCourse(validation.input);      // takes CreateCourseInput only
    setPending(false);
    if (result.ok) return onCreated(result.id);
    if (result.status === 422) setServerErrors(toFieldErrors(result.fields));
    else setFormError("The course could not be saved. Try again in a moment.");
  }

  return (
    <form onSubmit={handleSubmit} noValidate>
      <label htmlFor="title">Title</label>
      <input
        id="title"
        value={values.title}
        onChange={(e) => update("title", e.target.value)}
        onBlur={() => setTouched((t) => ({ ...t, title: true }))}
        aria-invalid={errorFor("title") ? true : undefined}
        aria-describedby="title-error"
      />
      <p id="title-error" role="alert">{errorFor("title")}</p>

      {/* category <select>, level <select> and price <input inputMode="numeric"> follow the same pattern */}

      {formError && <p role="alert">{formError}</p>}
      <button type="submit" disabled={pending} aria-busy={pending}>
        {pending ? "Creating..." : "Create course"}
      </button>
    </form>
  );
}`, "CreateCourseForm.tsx"),
        p("Hãy đi qua từng quyết định:"),
        numbered([
            "**Một object `values`, được cập nhật qua một hàm `update` có kiểu.** `update(\"price\", 12)` không compile: `CourseFormValues[\"price\"]` là `string`. Mọi input đều có một `value` kiểu chuỗi từ lần render đầu tiên, nên không cái nào có thể chuyển qua lại giữa controlled và uncontrolled.",
            "**Lỗi được suy ra, không được lưu.** `validate(values)` chạy ở mỗi lần render, nên một lỗi biến mất ngay khi giá trị trở nên hợp lệ. Chỉ những thứ hành động của người dùng tạo ra mới là state: họ đã rời field nào (`touched`), họ đã thử submit chưa, server đã nói gì.",
            "**Hiện lỗi sau blur hoặc sau submit, không phải ở lần gõ phím đầu tiên.** Bảo ai đó \"Enter a title\" (hãy nhập title) trong lúc họ đang gõ chữ cái đầu tiên là nhiễu. Một khi field đã bị rời đi, hoặc người dùng đã nhấn submit, các lỗi cập nhật trực tiếp khi họ gõ phần sửa.",
            "**Chặn submit hai lần.** `disabled={pending}` chặn lần bấm thứ hai và `if (pending) return` chặn lần Enter thứ hai. Không có chúng, một giảng viên sốt ruột sẽ tạo cùng một khóa học hai lần (cùng vấn đề với một POST được thử lại trong khóa HTTP).",
            "**Đưa lỗi của server về đúng field của chúng.** API là bên có thẩm quyền với những quy tắc mà trình duyệt không kiểm tra được, như \"a course with this title already exists\" (đã có khóa học với title này). Một response `422` liệt kê lỗi theo tên field; hãy hiện từng lỗi cạnh input của nó, và xóa lỗi khi người dùng chỉnh sửa field đó.",
        ]),
        h3("Ánh xạ lỗi của server sang field"),
        p("Tên field của server là dữ liệu đến từ bên ngoài các kiểu của bạn. Chỉ giữ những tên là field của form này và hiện phần còn lại thành một thông báo ở cấp form, để một field API bị đổi tên không thể âm thầm nuốt mất một lỗi:"),
        code("typescript", `
// 422 body: {"error":"validation_failed","fields":{"title":"A course with this title already exists"}}
function isFormField(name: string): name is keyof CourseFormValues {
  return Object.hasOwn(initialValues, name);
}

export function toFieldErrors(fields: Record<string, string>): FieldErrors {
  const errors: FieldErrors = {};
  for (const [name, message] of Object.entries(fields)) {
    if (isFormField(name)) errors[name] = message;
    else console.warn("Unmapped server error", name, message);   // and show it in formError
  }
  return errors;
}`, "courseForm.ts"),
        callout("tip", "Cùng form đó, dạng uncontrolled",
            "Nếu form này chỉ validate khi submit, phiên bản đơn giản hơn sẽ là <form action={createAction}> với các field <input name=\"title\" defaultValue=\"\"> thường. createAction nhận một FormData; hãy dựng CourseFormValues từ formData.get(...) (mỗi giá trị là một chuỗi hoặc một File, nên hãy kiểm tra), chạy cùng validate(values), và trả về các lỗi bằng useActionState. Hàm validate và các kiểu của nó không thay đổi - chỉ có bên sở hữu các giá trị thay đổi."),

        challenge("chal_quiz_trf_231"),

        h2("5. Cách kiểm chứng"),
        bullets([
            "**Unit test `validate`.** Nó là một hàm thuần. Kiểm thử sự cố trước: `validate({ ...initialValues, price: \"12abc\" })` không được là `ok` và phải có cả `errors.title` lẫn `errors.price`. Sau đó là các giá trị biên: một title chỉ toàn dấu cách, 120 và 121 ký tự, giá `\"0\"`, `\"1e5\"`, `\" 12\"`, `\"-5\"`, `\"12.5\"`.",
            "**Tab Network.** Submit các giá trị của sự cố: không request nào được phép rời đi. Submit các giá trị hợp lệ và nhấn Enter nhanh hai lần: đúng một `POST /courses`.",
            "**Ép ra một lỗi server.** Tạo một khóa học với title đã tồn tại (hoặc dùng mock ở môi trường development) và kiểm tra rằng thông báo `422` hiện dưới title, và biến mất khi bạn chỉnh sửa nó.",
            "**Console.** Không có cảnh báo \"changing an uncontrolled input to be controlled\" hay \"provided a `value` prop without an `onChange` handler\" trong lúc bạn dùng mọi field.",
            "**Bàn phím và trình đọc màn hình.** Tab qua form: mọi lỗi đều được đọc lên (`role=\"alert\"`) và được nối với input của nó bằng `aria-describedby`; input không hợp lệ có `aria-invalid`.",
            "**`tsc`.** Thử gọi `createCourse(values)` với các giá trị thô của form: nó không được compile.",
        ]),

        h2("6. Lỗi thường gặp"),
        bullets([
            "**Chỉ validate ở API, hoặc chỉ ở trình duyệt.** Một bên cho người dùng phản hồi muộn và chung chung; bên kia không bảo vệ gì cho server. Cách nhận ra: gửi một request không hợp lệ bằng `curl` (server) và submit các giá trị không hợp lệ với tab Network đang mở (trình duyệt).",
            "**`undefined` hoặc `null` làm value.** `useState<string>()`, hoặc `value={course.description}` khi API trả về `null` cho một description rỗng. Cách nhận ra: cảnh báo controlled/uncontrolled trong console; sửa bằng giá trị mặc định `\"\"`, chuyển `null` thành `\"\"` khi bạn nạp các giá trị.",
            "**Lưu lỗi trong state cạnh các giá trị.** Lỗi giữ trong `useState` và cập nhật trong các handler sẽ lệch dần khỏi các giá trị (một lỗi vẫn còn sau khi field đã được sửa). Hãy suy chúng ra bằng `validate(values)`; chỉ lưu những gì người dùng đã làm (touched, submitted) và những gì server đã nói.",
            "**Chuyển đổi chỉ bằng `Number` hoặc `parseFloat`.** `parseFloat(\"12abc\")` là `12` và `Number(\"\")` là `0`. Cách nhận ra: các bài kiểm thử cho đúng những chuỗi đó; hãy kiểm tra cả chuỗi trước, rồi mới chuyển đổi.",
            "**Một nút submit không bao giờ bị disable.** Cách nhận ra: nhấn Enter hai lần và đếm số request trong tab Network.",
        ]),

        h2("7. Tóm tắt"),
        bullets([
            "Dùng input controlled khi UI cần giá trị của nó trong lúc người dùng gõ; dùng một form uncontrolled với FormData khi bạn chỉ cần các giá trị lúc submit. Không bao giờ để một value trở thành undefined.",
            "Giữ form trong một object values có kiểu, và viết validate(values) thành một hàm thuần trả về hoặc các lỗi theo field lấy kiểu values làm key, hoặc một input đã chuyển đổi, để lời gọi API không thể compile nếu thiếu validation.",
            "Suy ra các lỗi, hiện chúng sau blur hoặc submit, disable nút submit trong lúc một request đang pending, ánh xạ lỗi 422 về đúng field của chúng, và giữ validation riêng của server: form là để phản hồi, API mới là ranh giới.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "react.dev: tài liệu tham chiếu <input> - điều khiển một input bằng một biến state, và các cảnh báo controlled/uncontrolled",
            "react.dev: tài liệu tham chiếu <form>, useActionState và useFormStatus (form action của React 19)",
            "MDN Web Docs: FormData; ARIA: aria-invalid và aria-describedby",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Thêm một checkbox \"Khóa học miễn phí\" để ẩn field giá và đặt giá thành \"0\". Quyết định quy tắc đó nằm ở đâu (validate, hàm update, hay cả hai), viết các bài kiểm thử cho validate trước, và kiểm tra trong React DevTools rằng không có state lỗi nào được lưu."),
    ],
});
