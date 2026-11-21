// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Memoization thực sự có ích",
    description:
        "Trang menu của Rice Rocket re-render cả 300 thẻ món ở mỗi lần gõ phím dù chúng đã được bọc trong memo, một bản sửa nhanh làm hiện kết quả tìm kiếm cũ, và giỏ hàng của khách vãng lai vẫn tiếp tục được thêm món sau khi đăng nhập. Bạn sẽ học khi nào memo, useMemo và useCallback bỏ qua được công việc, vì sao một arrow function inline hay một dependency bị thiếu làm hỏng chúng, và React Compiler thay đổi điều gì.",

    scenario: {
        role: "Lập trình viên frontend tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "Trang menu nhà hàng của ứng dụng đặt món Next.js có một ô tìm kiếm. Trên một điện thoại Android tầm trung, gõ phím có cảm giác bị dính: INP trên trang đó là 380 ms ở p75. React Profiler cho thấy mọi thẻ món đều render ở mỗi lần gõ phím.",
    },

    content: [
        h2("Bối cảnh"),
        p("Trang menu ở bản đã lên production. `MenuItem` được bọc trong `memo`, và team nghĩ như vậy là đủ:"),
        code("jsx", `
const MenuItem = memo(function MenuItem({ item, inCart, onAdd }) {
  return (
    <li>
      {item.name} {formatPrice(item.price)}
      <button onClick={onAdd}>{inCart ? "Added" : "Add"}</button>
    </li>
  );
});

export function MenuPage({ items, query, cartIds, addToCart }) {
  const visible = filterMenu(items, query);           // ~8 ms for 300 dishes
  return (
    <ul>
      {visible.map((item) => (
        <MenuItem
          key={item.id}
          item={item}
          inCart={cartIds.includes(item.id)}
          onAdd={() => addToCart(item.id)}            // a new function every render
        />
      ))}
    </ul>
  );
}`, "app/restaurants/[slug]/menu-page.jsx"),
        bullets([
            "Profiler, một lần gõ phím: `MenuItem (memo) x300`, lý do `Props changed: (onAdd)`.",
            "Một đồng đội bọc phép lọc trong `useMemo(() => filterMenu(items, query), [items])`: gõ phím nhanh hẳn, nhưng kết quả không còn đi theo truy vấn.",
            "Một người khác bọc handler trong `useCallback(..., [])`: sau khi một khách vãng lai đăng nhập, nút Add vẫn gọi `addToCart` của khách vãng lai.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**`memo` so sánh props bằng `Object.is`.** Một thẻ render lại khi bất kỳ prop nào là một giá trị khác hoặc một object khác so với lần trước. Một function, object hay array được tạo trong lúc component cha render luôn là mới, nên nó vô hiệu hóa `memo` ở mọi lần render.",
            "**`useCallback(fn, deps)` giữ nguyên cùng một function** khi các dependency vẫn bằng nhau; `useMemo(factory, deps)` giữ nguyên cùng một giá trị đã tính. Cả hai chạy lại khi bất kỳ dependency nào thay đổi (so sánh bằng `Object.is`).",
            "**Mọi giá trị mà function đọc từ component đều phải nằm trong mảng dependency.** Bỏ sót một giá trị không làm code nhanh hơn; nó làm code đọc một giá trị cũ (stale closure). Rule lint `react-hooks/exhaustive-deps` bắt được lỗi này.",
            "**Memoize thứ tốn kém hoặc thứ mà một component con đã memoize so sánh.** `filterMenu` mất 8 ms thì đáng cache; `formatPrice` mất một micro giây thì không, vì chi phí quản lý của chính hook cũng ngang vậy.",
            "**Chỉ đưa cho mỗi component con thứ nó cần.** `inCart={inCart.has(item.id)}` là một boolean chỉ thay đổi với một thẻ; truyền cả mảng `cartIds` thì thay đổi với mọi thẻ mỗi khi giỏ hàng đổi.",
            "**React Compiler** (ổn định từ cuối 2025, tùy phiên bản Next.js của bạn) tự động chèn memoization này lúc build và hoạt động cùng với các `useMemo` / `useCallback` sẵn có. Nó không làm mất đi nhu cầu hiểu vì sao một prop thay đổi: một object tạo trong vòng lặp vẫn là một object mới.",
        ]),

        h2("Áp dụng vào dự án"),
        code("jsx", `
export function MenuPage({ items, query, cartIds, addToCart }) {
  const visible = useMemo(() => filterMenu(items, query), [items, query]);
  const inCart = useMemo(() => new Set(cartIds), [cartIds]);
  const onAdd = useCallback((id) => addToCart(id), [addToCart]);

  return (
    <ul>
      {visible.map((item) => (
        <MenuItem key={item.id} item={item} inCart={inCart.has(item.id)} onAdd={onAdd} />
      ))}
    </ul>
  );
}

const MenuItem = memo(function MenuItem({ item, inCart, onAdd }) {
  return (
    <li>
      {item.name} {formatPrice(item.price)}
      <button onClick={() => onAdd(item.id)}>{inCart ? "Added" : "Add"}</button>
    </li>
  );
});`, "app/restaurants/[slug]/menu-page.jsx"),
        callout("info", "Arrow function đã dời chỗ, chứ không biến mất",
            "`() => onAdd(item.id)` vẫn tạo một function ở mỗi lần thẻ render. Điều đó không sao: nó nằm bên trong thẻ và được truyền cho một `<button>` thường, vốn không so sánh props. Điều quan trọng là prop mà thẻ đã memoize nhận vào."),

        h2("Kiểm chứng"),
        code("text", `
React DevTools > Profiler > Settings: "Record why each component rendered"
Type "pho" in the search box, stop recording.

Before   commit 14   MenuItem (memo) x300   Props changed: (onAdd)
After    commit 14   MenuItem (memo) x0     (narrowing the list keeps the same props)
         commit 15   MenuItem (memo) x1     Props changed: (inCart)   <- one dish added

web-vitals in production, menu page, p75 INP: 380 ms -> 140 ms (illustrative)`, "profiler"),

        h2("Lỗi thường gặp"),
        bullets([
            "**Object và array inline làm props.** `style={{ margin: 8 }}` hay `tags={[...]}` trên một component con đã memoize là một object mới mỗi lần. Cách nhận ra: xem danh sách \"Props changed\" trong Profiler; đưa hằng số ra ngoài component hoặc memoize chúng.",
            "**Tắt rule lint về dependency.** Một dòng `eslint-disable-next-line react-hooks/exhaustive-deps` phía trên một hook là nguồn gây stale closure thường gặp. Hãy coi mọi comment tắt rule là một báo cáo bug.",
            "**Context thay đổi ở mọi lần render.** `<CartContext.Provider value={{ cart, add }}>` re-render mọi consumer mỗi khi provider render. Hãy memoize giá trị hoặc tách context.",
        ]),

        challenge("chal_quiz_fwp_151"),
        p("Giờ hãy sửa trang menu. Trình soạn thảo chứa `MenuPage` với bốn khối bị thiếu, mỗi khối được đánh dấu bằng một dòng `// [ ]`: bấm vào một mảnh để điền một dòng, hoặc kéo nó vào dòng đó. Một số mảnh cố tình là các phiên bản có bug của tuần trước. Chạy code render trang qua các lần gõ phím, thay đổi giỏ hàng và một lần đăng nhập, rồi đếm số lần render thẻ và số lần chạy phép lọc."),
        challenge("chal_coding_fwp_152"),
    ],
});
