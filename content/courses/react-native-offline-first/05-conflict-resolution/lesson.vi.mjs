// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Giải quyết xung đột: last-write-wins so với merge theo field",
    description:
        "Một ghi chú offline của shipper đã xóa sạch bản sửa địa chỉ của điều phối viên, và một điện thoại có đồng hồ chạy chậm mất những chỉnh sửa nó thực hiện sau đó. Học vì sao last-write-wins trên cả bản ghi làm mất dữ liệu, cách một phép merge ba chiều với bản base được lưu lại quyết định từng field, mỗi field cần chính sách nào, và khi nào phải báo cho shipper.",

    scenario: {
        role: "Lập trình viên mobile tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "Shipper chỉnh sửa các đơn giao khi offline (mã cổng, tag, ảnh bằng chứng) trong khi điều phối viên chỉnh sửa chính các đơn giao đó trên web (sửa địa chỉ, số điện thoại). Khi điện thoại đồng bộ, công sức của một bên thường xuyên biến mất, và một shipper đã chạy tới địa chỉ cũ sau khi điều phối viên đã sửa nó.",
    },

    content: [
        h2("Bối cảnh"),
        p("Phần đồng bộ merge một đơn giao bằng cách giữ bản sao nào có `updatedAt` mới hơn:"),
        code("ts", `
function resolve(local: Delivery, remote: Delivery): Delivery {
  return local.updatedAt > remote.updatedAt ? local : remote;   // last write wins
}`, "src/sync/resolve.ts"),
        code("text", `
04:12:03  dispatcher (web)    address: 12 Le Loi -> 14 Le Loi        updatedAt 04:12:03 (server clock)
04:14:40  courier (offline)   note: "" -> "gate code 4471"         updatedAt 04:21:40 (phone clock, 7 min fast)
04:20:15  phone syncs         local wins -> address back to 12 Le Loi, the dispatcher's fix is gone
04:31:02  courier arrives at 12 Le Loi, customer at 14 Le Loi`, "sync log"),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Last-write-wins trên cả bản ghi làm rơi cả một lượt chỉnh sửa.** Hai người thay đổi những field khác nhau; một trong hai mất mọi thứ họ đã thay đổi. Nó còn tin vào timestamp từ những đồng hồ bạn không kiểm soát: một điện thoại chỉnh nhanh 7 phút luôn thắng, một điện thoại chỉnh chậm luôn thua.",
            "**Merge ba chiều (three-way merge) theo từng field.** Hãy giữ `base`, bản sao mà điện thoại đồng bộ lần gần nhất. Với mỗi field: bằng base ở phía điện thoại nghĩa là chỉ server đã thay đổi nó (lấy giá trị của server); bằng base ở phía server nghĩa là chỉ shipper đã thay đổi nó (giữ giá trị của shipper); cả hai cùng đổi thành một giá trị thì không phải xung đột.",
            "**Một chính sách cho các field cả hai bên cùng thay đổi.** Quyết định theo từng field ai thắng: server với những dữ kiện văn phòng nắm (địa chỉ, số điện thoại, status), thiết bị với những dữ kiện chỉ shipper biết (ảnh bằng chứng, ghi chú giao hàng), phép hợp (union) với các tập hợp (tag). Field không có quy tắc thì theo server.",
            "**Báo cho shipper khi chỉnh sửa của họ thua.** Một field mà giá trị của server thay thế một giá trị khác do shipper đã sửa là một xung đột đáng hiển thị (\"The address was changed by dispatch\").",
            "**Đồng hồ không bao giờ quyết định.** `updatedAt` là để hiển thị. Thứ tự đến từ bản base, từ phiên bản của server (một cột `etag` / `version` mà api tăng dần), hoặc từ hybrid logical clock trong các thiết kế hoàn toàn peer-to-peer; các thư viện CRDT đóng gói những ý tưởng này cho văn bản và danh sách.",
        ]),

        h2("Áp dụng vào dự án"),
        code("ts", `
type Policy = "server" | "device" | "union";
export const DELIVERY_POLICY: Record<string, Policy> = {
  address: "server", phone: "server", status: "server",
  note: "device", proofPhoto: "device",
  tags: "union",
};

// stored when the courier starts editing offline, cleared when the edit is acknowledged
type PendingEdit = { base: Delivery; local: Delivery };

export async function syncEdit(pending: PendingEdit) {
  const remote = await api.getDelivery(pending.local.id);
  const { merged, conflicts } = mergeDelivery(pending.base, pending.local, remote, DELIVERY_POLICY);
  await api.putDelivery(merged, { ifMatch: remote.version });      // 412 if it changed again: re-run
  await db.saveDelivery(merged);
  if (conflicts.length) notify.show(\`Dispatch changed \${conflicts.join(", ")} on this delivery.\`);
}`, "src/sync/syncEdit.ts"),
        callout("info", "Vì sao dùng If-Match khi ghi",
            "Giữa lúc đọc `remote` và lúc ghi `merged`, điều phối viên có thể lưu thêm lần nữa. Gửi kèm phiên bản bạn đã merge với nó (`If-Match`) khiến api từ chối một lần ghi dựa trên dữ liệu cũ bằng 412, và điện thoại chỉ việc merge lại với bản sao mới."),

        h2("Kiểm chứng"),
        code("bash", `
# set the emulator clock 10 minutes fast, go offline, add a gate code and a tag to d-8812
adb shell "su 0 date -s $(date -u -d '+10 min' +%m%d%H%M%Y.%S)"
adb shell svc wifi disable
# on the dispatch web app: change d-8812's phone number and add the tag "call-on-arrival"
adb shell svc wifi enable
# expected on the phone: the dispatcher's phone number, the courier's gate code,
# tags ["call-on-arrival", "cash", "fragile"], and no conflict banner (different fields)`, "terminal"),
        p("Chỉnh đồng hồ cần một image emulator đã root (image Google APIs không có Play Store); trên điện thoại thật, hãy dùng phần cài đặt ngày giờ của hệ thống."),

        h2("Lỗi thường gặp"),
        bullets([
            "**Không lưu base.** Không có bản base, mọi khác biệt đều trông như một xung đột, và code trôi dần về \"server thắng\", lặng lẽ làm rơi các chỉnh sửa của shipper. Hãy lưu bền bản base khi lượt chỉnh sửa bắt đầu.",
            "**Merge danh sách bằng cách nối.** `[...local.tags, ...remote.tags]` lặp lại mọi tag mà cả hai bên đều có. Hãy dùng một set, và quyết định xem việc xóa có nên thắng không (một phép hợp không thể diễn đạt \"shipper đã xóa một tag\").",
            "**Giấu các chỉnh sửa bị mất.** Một phép merge lặng lẽ lấy giá trị của server cho một field shipper đã thay đổi sẽ dạy shipper rằng chỉnh sửa tự biến mất. Hãy báo cáo các field đó, và giữ giá trị của shipper trong thông báo để có thể nhập lại.",
        ]),

        challenge("chal_quiz_rno_151"),
        p("Giờ hãy viết phần merge. Trình soạn thảo bắt đầu từ `mergeDelivery` với các khối chính bị thiếu, mỗi khối được đánh dấu bằng một dòng `// [ ]`: bấm vào một mảnh để điền một dòng, hoặc kéo nó vào dòng đó. Một số mảnh cố tình lặp lại các sai sót của phiên bản đầu tiên. Chạy code merge các đơn giao được chỉnh sửa ở cả hai phía, gồm cả một đơn giao từ một điện thoại có đồng hồ chạy nhanh."),
        challenge("chal_coding_rno_152"),
    ],
});
