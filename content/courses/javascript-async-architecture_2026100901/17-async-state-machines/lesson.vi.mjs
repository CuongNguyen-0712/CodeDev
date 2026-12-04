// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, image, flow, challenge }) => ({
    title: "Mô hình hóa luồng bất đồng bộ thành máy trạng thái",
    description:
        "isLoading, isError, data và vài cờ nữa có thể tạo ra hàng chục tổ hợp - phần lớn là không thể xảy ra. Thay mớ boolean hỗn độn bằng các state, event tường minh và một hàm chuyển trạng thái thuần: bỏ qua response cũ, coi thử lại và hủy là các lần chuyển trạng thái, và kiểm thử được mà không cần mạng.",

    scenario: {
        role: "Kỹ sư frontend, team web di động của một marketplace dịch vụ tại nhà",
        problem:
            "Panel tìm việc đã nhận ba ticket hỗ trợ trong một tuần: \"nó hiện Something went wrong phía trên kết quả\", \"spinner quay mãi sau khi tôi bấm quay lại\", và \"tôi gõ thợ điện mà nó hiện thợ sửa ống nước\". Component theo dõi request của nó bằng isLoading, isError, isCancelled, isRetrying và data. Mỗi lần sửa lỗi lại thêm một if, và mỗi if lại sinh ra một lỗi mới. Bạn được giao làm cho các trạng thái của panel không thể bị sai.",
    },

    content: [
        h2("1. Mớ boolean hỗn độn"),
        p("Đây là hình dạng của code đằng sau các ticket - mỗi cờ do một người khác nhau thêm vào, vì một lý do chính đáng:"),
        code("javascript", `
let isLoading = false;
let isError = false;
let isCancelled = false;
let isRetrying = false;
let data = null;

async function load(query) {
    isLoading = true;
    isCancelled = false;
    try {
        data = await api.searchJobs(query);
    } catch (error) {
        isError = true;
    } finally {
        isLoading = false;
        isRetrying = false;
    }
}`, "jobSearchPanel.js"),
        p("Bốn boolean và một giá trị có thể null cho phép 2^5 = 32 tổ hợp. Panel chỉ có năm tình huống có ý nghĩa: chưa hỏi gì, đang chờ, đang hiện kết quả, đang hiện lỗi, đã hủy. 27 tổ hợp còn lại là **trạng thái không thể xảy ra** - vậy mà code vẫn phải làm gì đó khi rơi vào một trong số đó, chẳng hạn `isLoading && isError` hay `isCancelled && data` từ một response đến sau khi người dùng đã bấm Back."),
        p("Hãy lần theo các cờ qua một chuỗi thao tác thường gặp trước khi đọc tiếp."),
        challenge("chal_quiz_js_621"),
        callout("warning", "Mỗi if là một lời hứa giữ các cờ nhất quán",
            "Với các cờ độc lập, mỗi nhánh phải nhớ reset mọi cờ khác. Quên một dòng - isError = false - là đủ để hiện banner lỗi đè lên kết quả hợp lệ. Compiler không giúp được, vì mọi tổ hợp đều là một tập boolean hợp lệ."),

        h2("2. Đặt tên cho trạng thái, không phải cho cờ"),
        p("Thay các cờ bằng một trường `status` duy nhất và để mỗi status chỉ mang dữ liệu có ý nghĩa trong nó. Đây là một **discriminated union**: giá trị `status` cho bạn, và cho trình kiểm tra kiểu, biết những trường nào khác tồn tại."),
        code("typescript", `
type SearchState =
    | { status: "idle"; requestId: 0 }
    | { status: "loading"; requestId: number; attempt: number }
    | { status: "success"; requestId: number; data: Job[] }
    | { status: "error"; requestId: number; attempt: number; error: string }
    | { status: "cancelled"; requestId: number };

function render(state: SearchState) {
    switch (state.status) {
        case "idle":      return emptyHint();
        case "loading":   return spinner(state.attempt > 1 ? "Retrying..." : "Searching...");
        case "success":   return results(state.data);     // data only exists here
        case "error":     return errorBanner(state.error);
        case "cancelled": return emptyHint();
        default: {
            const unreachable: never = state;          // compile error if a status is not handled
            return unreachable;
        }
    }
}`, "searchState.ts"),
        p("Với JavaScript thuần, bạn có được phần lớn việc kiểm tra tương tự từ JSDoc trong một editor bật kiểm tra kiểu (`// @ts-check`):"),
        code("javascript", `
/**
 * @typedef {{ status: "idle", requestId: 0 }} Idle
 * @typedef {{ status: "loading", requestId: number, attempt: number }} Loading
 * @typedef {{ status: "success", requestId: number, data: Job[] }} Success
 * @typedef {{ status: "error", requestId: number, attempt: number, error: string }} Failure
 * @typedef {{ status: "cancelled", requestId: number }} Cancelled
 * @typedef {Idle | Loading | Success | Failure | Cancelled} SearchState
 */`),
        p("Lỗi trong câu đố giờ không thể xảy ra ngay từ cấu trúc: vào `loading` là tạo một object hoàn toàn mới, nên không còn trường `error` sót lại nào để render."),

        h2("3. Event và một hàm chuyển trạng thái thuần"),
        p("State cho biết bạn đang ở đâu; **event** cho biết điều gì đã xảy ra: người dùng yêu cầu dữ liệu (`FETCH`), mạng trả lời (`RESOLVE`, `REJECT`), người dùng bỏ cuộc (`CANCEL`) hoặc muốn thử lại (`RETRY`). Một **hàm chuyển trạng thái** quyết định state tiếp theo từ state hiện tại và một event - ngoài ra không gì khác."),
        image("request-state-machine", {
            alt: "Sơ đồ trạng thái với idle, loading, success, error và cancelled. FETCH đi từ idle, success và cancelled đến loading, và từ loading quay lại loading với một request id mới. RESOLVE và REJECT mang request id hiện tại đi đến success và error. CANCEL đi từ loading đến cancelled. RETRY đi từ error quay lại loading khi vẫn còn lượt thử. Một ghi chú cho biết event cũ trả về chính object state đó.",
            caption: "Các mũi tên là những bước đi hợp lệ duy nhất. Mọi thứ khác - kể cả một response cho request cũ hơn - giữ nguyên state.",
        }),
        flow("stale", {
            alt: "Một dòng thời gian với làn sự kiện và làn trạng thái. FETCH với request id 1 rồi FETCH với id 2 đưa trạng thái vào loading hai lần. RESOLVE với id 2 đưa nó sang success. RESOLVE với id 1 đến muộn, đã cũ, và trạng thái không thay đổi.",
            caption: "Phản hồi của request cũ để nguyên trạng thái.",
            text: {
                "title": "Phản hồi cũ bị bỏ qua",
                "lanes.events": "sự kiện",
                "lanes.state": "trạng thái",
                "steps.0.caption": "Một FETCH đưa máy vào loading với requestId 1. Trước khi phản hồi đến, người dùng hỏi lại: FETCH thứ hai thay thế nó với requestId 2.",
                "steps.1.caption": "RESOLVE mang requestId 2, id của request hiện tại, nên loading chuyển thành success.",
                "steps.2.caption": "Phản hồi chậm của request 1 đến với RESOLVE id 1. Id đó đã cũ, nên máy trả về chính đối tượng state cũ và màn hình giữ kết quả của request 2.",
            },
        }),
        p("Viết dưới dạng reducer, nó là một `switch` trên event với một điều kiện chặn cho mỗi case:"),
        code("javascript", `
function transition(state, event) {
    switch (event.type) {
        case "FETCH":
            // allowed from every state: a new request supersedes the old one
            return { status: "loading", requestId: state.requestId + 1, attempt: 1 };

        case "CANCEL":
            return state.status === "loading"
                ? { status: "cancelled", requestId: state.requestId }
                : state; // nothing to cancel: same object, no re-render

        // RESOLVE, REJECT and RETRY follow the same pattern: check the guard,
        // build a new object, or return \`state\` unchanged.
        default:
            return state;
    }
}`, "requestMachine.js"),
        p("Ba tính chất làm cho sự cầu kỳ này đáng giá:"),
        bullets([
            "**Thuần**: không `await`, không timer, không mạng. Kiểm thử nó là một bảng các hàng `(state, event) -> expected` - không cần fake timer, đây là loại kiểm thử tất định rẻ nhất trong bài trước.",
            "**Toàn phần**: mọi event đều được xử lý ở mọi state, kể cả khi câu trả lời là \"bỏ qua\". Event đến sai thứ tự không còn là lỗi mà trở thành các hàng trong bảng đó.",
            "**Cùng object khi không có gì thay đổi**: trả về đúng `state` cũ giúp `useReducer`, `subscribe` của một store hay một signal bỏ qua việc render lại - và biến câu hỏi \"event này có bị bỏ qua không?\" thành một phép kiểm tra `next === state` đơn giản.",
        ]),

        h2("4. Response cũ: request id"),
        p("Ticket \"gõ thợ điện mà hiện thợ sửa ống nước\" là một cuộc đua: người dùng gõ hai truy vấn, và response đầu tiên, chậm hơn, lại đến sau cùng. Bài 3.2 đã sửa kiểu cuộc đua này bằng `AbortController`, và bạn vẫn nên abort các request đã bị thay thế để tiết kiệm băng thông. Nhưng chỉ abort thôi thì không đủ để giữ state đúng:"),
        bullets([
            "Response có thể đã được parse và xếp hàng dưới dạng microtask khi bạn abort; `await` vẫn tiếp tục với dữ liệu.",
            "Một số nguồn hoàn toàn không abort được: một phép tính trong Web Worker, một lần đọc IndexedDB, một SDK bên thứ ba.",
            "Một lần thử lại tạo ra lượt thử mới trong khi lượt cũ vẫn có thể trả lời muộn.",
        ]),
        p("Vì vậy chính máy trạng thái từ chối các event cũ. Mỗi `FETCH` (và mỗi `RETRY`) tạo một `requestId` mới; `RESOLVE` và `REJECT` mang id của request đã sinh ra chúng và chỉ được áp dụng khi đang `loading` đúng id đó. UI không còn có thể hiện câu trả lời cho một câu hỏi người dùng không còn hỏi nữa."),
        challenge("chal_coding_js_622", "Tính một lần xem event có thuộc request hiện tại không (status là loading và id khớp) rồi dùng lại kết quả đó cho RESOLVE và REJECT. Mọi trường hợp bị bỏ qua phải trả về chính object state ban đầu, không phải một bản sao."),

        h2("5. Thử lại và hủy cũng là chuyển trạng thái"),
        p("Trong phiên bản boolean, `isRetrying` là một cờ có thể bằng true trong khi chẳng có gì đang thử lại. Trong máy trạng thái, một lần thử lại chỉ là một mũi tên từ `error` quay về `loading`, với một điều kiện chặn (`attempt < 3`) và một request id mới. Hủy là một mũi tên từ `loading` sang `cancelled`. Không cái nào cần cờ."),
        p("Máy trạng thái chỉ quyết định. Các side effect - gọi API, abort nó, lập lịch thử lại tự động - nằm trong một **controller** nhỏ bao quanh nó, có nhiệm vụ biến thế giới bên ngoài thành event:"),
        numbered([
            "Khi người dùng nhập: `dispatch({ type: \"FETCH\" })`, rồi bắt đầu request cho `requestId` của state mới với một `AbortController` mới.",
            "Khi request settle: dispatch `RESOLVE` kèm dữ liệu hoặc `REJECT` kèm thông báo lỗi, mỗi cái đều có `requestId`.",
            "Khi `CANCEL` (nút Back, panel bị đóng): dispatch nó và abort request đang bay (in flight).",
            "Khi state trở thành `error` và vẫn còn lượt thử, controller có thể lập lịch `RETRY` sau một khoảng backoff - retry engine từ bài 3.3 cắm vào đây mà không cần sửa.",
        ]),
        p("Một máy trạng thái đúng vẫn có thể bị đưa vào event sai. Controller của panel trông ổn khi review, vậy mà ticket thứ ba cứ quay lại:"),
        challenge("chal_fix_js_623"),
        callout("tip", "Response phải mang danh tính của chính nó",
            "Bất cứ thứ gì định danh một request - một id, một phiên bản, một chuỗi truy vấn - phải được ghi lại khi request bắt đầu và đi cùng kết quả của nó. Đọc \"id hiện tại\" khi kết quả đến là hỏi sai câu hỏi: đến lúc đó request hiện tại có thể đã là một request khác."),

        h2("6. Khi nào nên dùng thư viện"),
        p("Một reducer viết tay là đủ cho vòng đời của một request. Khi luồng lớn dần - state lồng nhau (`editing.saving`), vùng song song (tiến độ upload trong khi form vẫn sửa được), chuyển trạng thái có độ trễ, nhiều máy trạng thái trao đổi với nhau - một thư viện statechart sẽ đáng giá. **XState** là thư viện nổi tiếng nhất trong JavaScript. Máy trạng thái của nó là dữ liệu, nên có thể trực quan hóa, và nó gắn các promise được invoke với state: rời `loading` sẽ dừng actor được invoke, nên kết quả cũ bị bỏ đi ngay từ cấu trúc."),
        code("javascript", `
import { createMachine, fromPromise } from "xstate";

const searchMachine = createMachine({
    initial: "idle",
    states: {
        idle: { on: { FETCH: "loading" } },
        loading: {
            invoke: {
                src: fromPromise(({ input, signal }) => searchJobs(input.query, { signal })),
                input: ({ event }) => ({ query: event.query }),
                onDone: "success",
                onError: "error",
            },
            on: {
                FETCH: { target: "loading", reenter: true }, // restart: the old invocation is stopped and aborted
                CANCEL: "cancelled",
            },
        },
        success: { on: { FETCH: "loading" } },
        error: { on: { FETCH: "loading", RETRY: "loading" } },
        cancelled: { on: { FETCH: "loading" } },
    },
});`, "searchMachine.js"),
        p("Dù bạn dùng XState, `useReducer` của React hay một reducer 30 dòng, công việc thiết kế vẫn như nhau: liệt kê các state, liệt kê các event, và quyết định cho mọi cặp điều gì xảy ra - kể cả \"không gì cả\"."),
        callout("info", "Kiểm thử máy trạng thái",
            "Vì transition là hàm thuần, các bài kiểm thử tốt nhất là dạng bảng: mỗi hàng cho một cặp (state, event) bạn quan tâm, khẳng định state tiếp theo và việc nó có phải cùng object hay không. Các chuỗi sai thứ tự - RESOLVE cho request 1 sau FETCH thứ 2 - chỉ là thêm vài hàng."),

        h2("7. Checklist"),
        bullets([
            "Nếu một component có từ hai boolean trở lên mô tả một request, hãy liệt kê các tổ hợp; những tổ hợp không thể xảy ra là lỗi đang chờ một chuỗi thao tác.",
            "Mô hình hóa request thành một discriminated union theo `status`; mỗi state chỉ mang các trường của riêng nó.",
            "Đặt mọi quyết định trong một hàm thuần `transition(state, event)`; giữ `await`, timer và `fetch` trong controller.",
            "Cho mỗi `FETCH` và `RETRY` một `requestId` mới và chỉ áp dụng `RESOLVE`/`REJECT` cho request hiện tại.",
            "Ghi lại request id khi request bắt đầu và gửi nó kèm kết quả.",
            "Trả về cùng object state cho các event bị bỏ qua để subscriber có thể bỏ qua công việc.",
            "Thử lại và hủy là các lần chuyển trạng thái có điều kiện chặn, không phải cờ.",
            "Dùng XState khi bạn cần state lồng nhau hoặc song song, độ trễ, hay nhiều máy trạng thái phối hợp với nhau.",
        ]),
    ],
});
