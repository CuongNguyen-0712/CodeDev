// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Optimistic update và rollback",
    description:
        "Nút Delivered của ứng dụng shipper làm hàng trong danh sách đổi ngay lập tức, rồi lật nó trở lại, để các đơn giao bị từ chối trông như đã giao, và hoàn tác một lần chạm của shipper khi một lần chạm khác thất bại. Học vòng đời optimistic update trong TanStack Query - hủy, thay đổi, rollback một phần tử, đối soát - và sửa mutation.",

    scenario: {
        role: "Lập trình viên mobile tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "Shipper muốn danh sách phản ứng ngay khoảnh khắc họ chạm, kể cả khi sóng yếu. Phiên bản optimistic đầu tiên đúng là phản ứng ngay, nhưng ba bug đã khiến shipper mất tin vào thứ danh sách hiển thị.",
    },

    content: [
        h2("Bối cảnh"),
        p("Mutation như lúc được đưa lên production, và ba báo cáo từ shipper:"),
        code("ts", `
useMutation({
  mutationFn: (v: Vars) => api.post(\`/deliveries/\${v.id}/complete\`),
  onMutate: async (v) => {
    await queryClient.invalidateQueries({ queryKey: KEY });
    const snapshot = queryClient.getQueryData<Delivery[]>(KEY);
    queryClient.setQueryData<Delivery[]>(KEY, (list) => list?.map((d) => (d.id === v.id ? { ...d, status: "delivered" } : d)));
    return { snapshot };
  },
  onError: (_e, _v, ctx) => queryClient.setQueryData(KEY, ctx?.snapshot),
  onSettled: (_d, error) => { if (!error) queryClient.invalidateQueries({ queryKey: KEY }); },
});`, "src/deliveries/useCompleteDelivery.ts"),
        bullets([
            "\"Tôi chạm Delivered, nó chuyển sang xanh, rồi một giây sau nó lại ghi picked up.\"",
            "\"Khách đã hủy, ứng dụng hiện một lỗi, và đơn hàng vẫn ghi picked up. Tôi phải chạy xe quay lại.\"",
            "\"Tôi hoàn tất nhanh hai đơn hàng. Đơn đầu thất bại, và đơn thứ hai cũng quay về picked up.\"",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Optimistic nghĩa là: hiện kết quả mong đợi, rồi xác nhận nó.** `onMutate` chạy trước request và thay đổi cache; `onError` đặt mọi thứ về chỗ cũ; `onSettled` (thành công hay lỗi) hỏi server sự thật.",
            "**Hủy, đừng refetch, trước khi thay đổi.** Một lần refetch bắt đầu trước lần chạm trả về danh sách từ trước lần chạm và đè lên thay đổi. `cancelQueries` bỏ kết quả của nó; `invalidateQueries` sẽ bắt đầu một lần fetch khác có cùng vấn đề.",
            "**Rollback thứ bạn đã thay đổi, không phải cả danh sách.** Một snapshot của cả danh sách còn chứa những hàng khác; khôi phục nó sẽ hoàn tác những lần chạm khác đã diễn ra từ lúc đó. Hãy lưu đúng một đơn giao bạn đã thay đổi và đặt lại đúng cái đó.",
            "**Luôn đối soát.** Sau một lỗi, giá trị cũ cũng chưa chắc là sự thật: khách đã hủy, nên server nói `cancelled`. Hãy invalidate trong `onSettled` bất kể kết cục ra sao.",
            "**Trong một ứng dụng offline-first, cùng vòng đời đó áp dụng cho lần ghi local.** Hàng SQLite thay đổi ngay lập tức và entry outbox mang theo action; khi api từ chối nó hẳn, hàng được khôi phục và phiên bản của server thay thế nó ở lần pull tiếp theo.",
        ]),

        h2("Áp dụng vào dự án"),
        code("ts", `
const KEY = ["courier-deliveries"] as const;

export function useCompleteDelivery() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (v: Vars) => api.post(\`/deliveries/\${v.id}/complete\`, undefined, { idempotencyKey: v.actionId }),
    onMutate: async (v) => {
      await queryClient.cancelQueries({ queryKey: KEY });
      const list = queryClient.getQueryData<Delivery[]>(KEY) ?? [];
      const previous = list.find((d) => d.id === v.id);
      queryClient.setQueryData<Delivery[]>(KEY, list.map((d) => (d.id === v.id ? { ...d, status: "delivered" } : d)));
      return { previous };
    },
    onError: (_error, _v, ctx) => {
      const previous = ctx?.previous;
      if (previous) {
        queryClient.setQueryData<Delivery[]>(KEY, (list) => list?.map((d) => (d.id === previous.id ? previous : d)));
      }
      toast.show("This delivery could not be completed. Check the order details.");
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: KEY }),
  });
}`, "src/deliveries/useCompleteDelivery.ts"),
        callout("info", "Hai lần chạm đang chờ phản hồi (in flight)",
            "Khi có nhiều mutation trên cùng một danh sách, lần refetch trong mỗi `onSettled` có thể thoáng hiện trạng thái của server trước khi request còn lại được xử lý. Tài liệu của TanStack gợi ý chỉ invalidate khi mutation liên quan cuối cùng settle (kiểm tra `queryClient.isMutating({ mutationKey })`). Api của thử thách áp dụng mỗi request ngay khi nó tới, nên khoảng hở này không xuất hiện ở đó."),

        h2("Kiểm chứng"),
        code("bash", `
# Android emulator, slow network to make the windows visible
adb emu network delay umts
# 1. pull to refresh, then tap Delivered within a second: the row stays green
# 2. cancel order d-8812 from the customer app, then tap Delivered on it:
#    the row turns back, the toast shows, a moment later it reads "cancelled"
# 3. tap Delivered on d-8812 (cancelled) and d-8813 quickly: d-8813 stays delivered
adb emu network delay none`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**Thiếu `await` trên `cancelQueries`.** Việc hủy là bất đồng bộ; không có `await`, lệnh `setQueryData` optimistic vẫn có thể thua một lần fetch resolve ở giữa. Hãy giữ `onMutate` là async và await nó.",
            "**Rollback từ một stale closure.** Đọc `deliveries` từ lần render của component thay vì từ `getQueryData` sẽ khôi phục một danh sách của một lần render trước đó. Luôn đọc cache bên trong các callback.",
            "**Nuốt lỗi.** Rollback âm thầm khiến shipper nghĩ lần chạm bị bỏ qua và chạm lại. Hãy cho thấy chuyện gì đã xảy ra, và để giá trị đã đối soát trên màn hình.",
        ]),

        p("Giờ hãy sửa mutation. Trình soạn thảo bắt đầu từ `completeDeliveryOptions` với các khối chính bị thiếu, mỗi khối được đánh dấu bằng một dòng `// [ ]`: bấm vào một mảnh để điền một dòng, hoặc kéo nó vào dòng đó. Các mảnh bao gồm cả những phiên bản có bug của tuần trước. Chạy code phát lại các lần chạm, các lần refetch ở chế độ nền, các lần hủy và các câu trả lời đến muộn, rồi in ra thứ danh sách hiển thị sau mỗi bước."),
        challenge("chal_coding_rno_132"),
    ],
});
