// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Phân trang bằng cursor",
    description:
        "Lịch sử giao hàng của shipper dùng phân trang theo offset: đơn mới làm các trang bị dịch đi và khiến có đơn giao hiện hai lần, một cú vuốt nhanh tải một trang hai lần, và một trang đến muộn rơi vào một danh sách đã refresh. Học phân trang bằng cursor theo cách Paging 3 làm - key từ server, prefetch distance, mỗi lúc chỉ một lần tải, thế hệ (generation) qua các lần refresh - rồi dựng pager.",

    scenario: {
        role: "Lập trình viên Android của ứng dụng shipper Rice Rocket",
        problem:
            "Cuối tháng, shipper cuộn lịch sử giao hàng để đối chiếu tiền được trả với các đơn giao. Shipper bận rộn có hơn 600 hàng trong danh sách; trong ca làm, các đơn giao mới liên tục xuất hiện ở trên cùng. Ticket hỗ trợ: 'cùng một đơn giao bị liệt kê hai lần' và 'danh sách của tôi nhảy ngược lại sau khi tôi refresh'.",
    },

    content: [
        h2("Bối cảnh"),
        code("kotlin", `
suspend fun loadMore() {
    val page = api.history(offset = items.size, limit = 20)    // offset shifts when new orders arrive
    items += page
}

LaunchedEffect(listState) {
    snapshotFlow { listState.layoutInfo.visibleItemsInfo.lastOrNull()?.index }
        .collect { last -> if (last != null && last >= items.size - 5) viewModel.loadMore() }   // no in-flight check
}`, "HistoryViewModel.kt"),
        bullets([
            "Ba đơn giao mới tới trong lúc shipper đang đọc trang 1; offset 20 giờ bắt đầu sớm hơn ba hàng, nên các hàng 18-20 xuất hiện hai lần.",
            "Một cú vuốt vượt ngưỡng trên nhiều frame: `loadMore` chạy ba lần cho cùng một offset.",
            "Một trang 2 chậm, được yêu cầu trước một lần pull-to-refresh, lại tới sau lần refresh đó và bị nối vào dưới trang 1 mới.",
        ]),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Cursor, không phải offset.** Server trả về mỗi trang kèm một cursor `next` (ở đây là id cuối cùng đã thấy; thường là một token mờ). Request tiếp theo tiếp tục sau hàng đó, nên các hàng được chèn ở trên cùng không làm dịch các trang sau. `next == null` nghĩa là đã hết.",
            "**Prefetch distance.** Tải trang tiếp theo khi item cuối cùng đang hiển thị cách cuối danh sách không quá N item, để danh sách không bao giờ chạm đáy trống khi cuộn bình thường. Paging 3 gọi nó là `prefetchDistance` trong `PagingConfig`.",
            "**Mỗi lúc chỉ một lần tải.** Khi một request đang chạy (in flight), các lần kích hoạt tiếp theo không làm gì; khi đã tới cuối, không request nào được gửi.",
            "**Refresh là một thế hệ mới.** Refresh bắt đầu lại từ trang mới nhất, đặt lại cursor và cờ hết dữ liệu, và tăng số thế hệ. Một trang thuộc thế hệ cũ hơn bị loại bỏ khi nó tới. Paging 3 làm điều này bằng cách tạo một `PagingSource` mới cho mỗi lần refresh và invalidate cái cũ.",
            "**Giữ danh sách cũ cho tới khi trang refresh tới.** Thay danh sách bằng một spinner khiến màn hình bị nhảy; hãy thay nó trong một bước khi trang mới đầu tiên đã có.",
        ]),

        h2("Áp dụng vào dự án"),
        p("Với Paging 3, cùng những quy tắc đó là một `PagingSource` cộng với cấu hình:"),
        code("kotlin", `
class HistorySource(private val api: HistoryApi) : PagingSource<Long, Delivery>() {
    override suspend fun load(params: LoadParams<Long>): LoadResult<Long, Delivery> = try {
        val page = api.history(after = params.key, limit = params.loadSize)   // key = cursor, null = newest
        LoadResult.Page(data = page.items, prevKey = null, nextKey = page.next)
    } catch (e: IOException) {
        LoadResult.Error(e)
    }

    override fun getRefreshKey(state: PagingState<Long, Delivery>): Long? = null   // refresh = start from the newest
}

val history: Flow<PagingData<Delivery>> = Pager(
    config = PagingConfig(pageSize = 20, prefetchDistance = 5, enablePlaceholders = false),
    pagingSourceFactory = { HistorySource(api) },
).flow.cachedIn(viewModelScope)`, "HistoryViewModel.kt"),
        code("kotlin", `
val rows = viewModel.history.collectAsLazyPagingItems()
LazyColumn {
    items(count = rows.itemCount, key = rows.itemKey { it.id }) { index ->
        rows[index]?.let { DeliveryRow(it) }
    }
}`, "HistoryScreen.kt"),
        callout("info", "Vì sao thử thách dựng nó bằng tay",
            "`Pager` của thử thách là phần mà Paging 3 che đi: bộ kích hoạt, chốt chặn request đang chạy, cursor, cờ hết dữ liệu và phép kiểm tra thế hệ. Hiểu chúng giúp bạn biết cần tìm gì khi một danh sách phân trang bị trùng hoặc bỏ sót hàng."),

        h2("Kiểm chứng"),
        code("kotlin", `
@Test fun pagesSurviveInsertsAtTheTop() = runTest {
    val api = FakeHistoryApi(ids = (1000 downTo 989).toList())
    val source = HistorySource(api)
    val first = source.load(PagingSource.LoadParams.Refresh(null, 5, false)) as PagingSource.LoadResult.Page
    api.insertNewest(3)
    val second = source.load(PagingSource.LoadParams.Append(first.nextKey!!, 5, false)) as PagingSource.LoadResult.Page
    assertEquals(emptySet<Long>(), first.data.map { it.id }.toSet() intersect second.data.map { it.id }.toSet())
}`, "HistorySourceTest.kt"),

        h2("Lỗi thường gặp"),
        bullets([
            "**Key sắp xếp không ổn định.** Một cursor chỉ dựa trên `created_at` sẽ bỏ sót hoặc lặp lại các hàng được tạo trong cùng một giây. Server phải sắp xếp theo một key duy nhất (`created_at`, `id`) và dùng cả hai trong cursor.",
            "**Key của item theo vị trí.** `key = { index }` trong `LazyColumn` dùng lại trạng thái hàng cho nhầm đơn giao sau khi có chèn thêm. Hãy đặt key cho hàng theo id.",
            "**Thử lại trang thất bại bằng cách cuộn.** Sau `LoadResult.Error`, hãy hiển thị một hàng thử lại gọi `retry()`; cuộn lên cuộn xuống không nên là cách duy nhất để phục hồi.",
        ]),

        p("Hãy dựng pager. Trình soạn thảo chứa `Pager` với các khối bị thiếu, mỗi khối được đánh dấu bằng một dòng `// [ ]`; một số mảnh cố tình lặp lại các bug của danh sách cũ. Bấm vào một mảnh để điền một dòng, hoặc kéo nó vào dòng đó. Chạy code cuộn danh sách, trả các câu trả lời của server theo thứ tự và thêm đơn mới trên server, rồi in ra danh sách sau mỗi bước."),
        challenge("chal_coding_kma_152"),
    ],
});
