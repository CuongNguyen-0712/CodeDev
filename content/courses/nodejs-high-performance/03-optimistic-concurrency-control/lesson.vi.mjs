// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, image, challenge }) => ({
    title: "Optimistic concurrency: phiên bản & compare-and-swap",
    description:
        "Hai biên tập viên back-office lưu cùng một sản phẩm cách nhau vài phút và một mức giá khuyến mãi âm thầm quay lại. Bạn sẽ thêm một cột version, biến mọi lần ghi thành một compare-and-swap, thử lại xung đột cho đúng, mang phiên bản qua HTTP bằng ETag và If-Match, và học khi nào một lock là công cụ tốt hơn.",

    scenario: {
        role: "Lập trình viên backend, team catalog & tồn kho của một sàn thương mại điện tử",
        problem:
            "Thứ Hai, 09:58. Biên tập viên A mở sản phẩm 42 để kết thúc một đợt khuyến mãi cuối tuần và nâng giá từ 49,00 trở lại 79,00. Cùng lúc đó biên tập viên B mở nó để sửa tồn kho từ 40 thành 400. A lưu lúc 10:02. B lưu lúc 10:05 - và form của B vẫn giữ giá cũ, nên sản phẩm quay về 49,00. Không ai thấy lỗi nào, mọi request đều trả về 200, và 2.300 sản phẩm được bán ở giá khuyến mãi trước khi bộ phận tài chính phát hiện. Trong khi đó, phần giữ chỗ tồn kho của checkout, vốn đã dùng một phép kiểm tra phiên bản, lại từ chối các đơn hàng với CONFLICT dù tồn kho còn rất nhiều.",
    },

    content: [
        h2("1. Sự cố"),
        p("Trình chỉnh sửa sản phẩm nạp sản phẩm, cho người dùng thay đổi bất kỳ field nào, rồi lưu lại cả form:"),
        code("javascript", `
app.put("/products/:id", async (req, res) => {
    const { name, price, stock } = req.body; // everything the form showed
    await db.query(
        "UPDATE products SET name = $1, price = $2, stock = $3 WHERE id = $4",
        [name, price, stock, req.params.id]
    );
    res.json({ ok: true });
});`, "routes/products.js"),
        p("Mỗi request tự nó đều đúng. Gộp lại, chúng là một **lost update**: lần lưu của B dựa trên những gì B đọc lúc 09:58, và nó ghi đè thay đổi của A lúc 10:02 mà không ai biết thay đổi của A từng tồn tại. Đây chính là race read-modify-write như ở bài 1.1, nhưng khoảng hở giữa lần đọc và lần ghi giờ **dài nhiều phút và trải qua hai HTTP request**."),
        callout("warning", "Cập nhật một phần chỉ thu hẹp khoảng hở",
            "Chỉ gửi các field đã thay đổi (PATCH) lẽ ra đã cứu được mức giá ở đây, nhưng hai người sửa cùng một field - hoặc một field được tính từ field khác - vẫn bị race. Bạn cần phát hiện rằng hàng đã thay đổi kể từ khi nó được đọc."),

        h2("2. Vì sao một lock không hợp ở đây"),
        p("Bản sửa hiển nhiên từ bài 1.1 là lock. Cách đó hoạt động khi lần đọc và lần ghi diễn ra bên trong một transaction ngắn hoặc một request. Ở đây thì không:"),
        bullets([
            "`SELECT ... FOR UPDATE` chỉ giữ lock cho tới khi transaction kết thúc, và một transaction không thể để mở trong lúc một người suy nghĩ năm phút trên một tab trình duyệt.",
            "Giữ một connection database cho mỗi form chỉnh sửa đang mở sẽ làm cạn pool chỉ với vài chục biên tập viên.",
            "Một distributed lock có TTL 10 phút chặn mọi người khác khỏi sản phẩm, hết hạn trong lúc biên tập viên đi ăn trưa, và vẫn cần cơ chế bảo vệ fencing đã bàn ở bài 1.1.",
        ]),
        p("Phương án thay thế là **optimistic concurrency control**: đừng ngăn các chỉnh sửa đồng thời, hãy phát hiện chúng tại thời điểm ghi. Giả định rằng xung đột hiếm khi xảy ra, để mọi người đọc tự do, và làm cho mỗi lần ghi có điều kiện là hàng vẫn đúng như những gì bên ghi đã thấy."),

        h2("3. Một cột version và compare-and-swap"),
        p("Cấp cho hàng một số phiên bản mà mọi lần ghi đều tăng lên:"),
        code("sql", `
ALTER TABLE products ADD COLUMN version integer NOT NULL DEFAULT 1;`),
        p("Bên đọc nhận phiên bản cùng với dữ liệu. Bên ghi gửi phiên bản mà nó đã đọc, và mệnh đề `WHERE` biến lệnh cập nhật thành một **compare-and-swap**: nó chỉ được áp dụng nếu phiên bản vẫn là phiên bản bên ghi đã thấy, và nó tăng phiên bản trong cùng câu lệnh nguyên tử đó:"),
        code("sql", `
UPDATE products
SET price = $1, version = version + 1
WHERE id = $2 AND version = $3      -- $3 = the version the writer read
RETURNING version;`),
        p("Trước khi nhìn vào dòng thời gian, hãy quyết định việc câu lệnh này báo rằng nó không cập nhật gì có nghĩa là gì:"),
        challenge("chal_quiz_nhp_121"),
        image("version-conflict-timeline", {
            alt: "Dòng thời gian: biên tập viên A và B cùng đọc sản phẩm 42 ở phiên bản 7. UPDATE của A với version = 7 khớp một hàng và tạo ra phiên bản 8. UPDATE của B với version = 7 khớp không hàng nào, nên B đọc lại phiên bản 8, áp dụng lại thay đổi của mình và ghi phiên bản 9.",
            caption: "Bên ghi thứ hai không bị ghi đè âm thầm - UPDATE của nó không khớp hàng nào, và ứng dụng quyết định điều gì xảy ra tiếp theo.",
        }),
        p("Trong node-postgres, kết quả cho bạn biết bạn đang ở trường hợp nào:"),
        code("javascript", `
const result = await db.query(
    "UPDATE products SET price = $1, version = version + 1 WHERE id = $2 AND version = $3 RETURNING version",
    [price, id, expectedVersion]
);

if (result.rowCount === 1) {
    return { version: result.rows[0].version }; // our write won
}
// rowCount === 0: the row is gone, or someone else wrote first`),
        callout("info", "Cột version, timestamp hay xmin?",
            "Một version kiểu số nguyên thì tường minh và dễ mang sang hệ khác. Timestamp updated_at cũng dùng được nhưng có thể trùng nhau khi hai lần ghi rơi vào cùng một mili giây, hoặc khi đồng hồ và độ chính xác khác nhau giữa ứng dụng và DB. Cột ẩn xmin của PostgreSQL thay đổi ở mỗi lần ghi và có thể dùng làm phiên bản mà không cần migration, nhưng nó là một chi tiết cài đặt mà các công cụ và replica không phải lúc nào cũng giữ nguyên. Các ORM hỗ trợ trực tiếp pattern này: model Sequelize với version: true, @VersionColumn của TypeORM, @Version của Hibernate."),

        h2("4. Xử lý một xung đột: đọc lại, rồi thử lại hoặc báo lại"),
        p("Một xung đột nghĩa là **snapshot của bạn đã cũ**. Làm gì tiếp theo phụ thuộc vào việc ai đã đưa ra thay đổi mà bạn đang áp dụng:"),
        bullets([
            "**Thay đổi tự động, tính lại được** - giữ chỗ tồn kho, tăng một bộ đếm, thêm vào cuối một danh sách, merge một tài liệu cài đặt. Code có thể tính lại thay đổi từ dữ liệu mới, nên hãy thử lại.",
            "**Quyết định một người đưa ra trên một màn hình đã cũ** - sửa một mức giá, một mô tả, một địa chỉ. Áp dụng chúng lên dữ liệu mà người đó chưa từng thấy chính là lost update bạn đang cố ngăn. Hãy trả về một xung đột và để người dùng xem lại phiên bản mới.",
        ]),
        p("Với trường hợp tự động, mỗi lần thử phải là một chu trình đọc-quyết định-ghi đầy đủ:"),
        numbered([
            "Đọc hàng **lần nữa** - cả phiên bản lẫn dữ liệu. Snapshot trước đó không bao giờ có thể thành công: phiên bản của nó đã mất hẳn.",
            "Chạy lại các quy tắc nghiệp vụ trên dữ liệu mới. Tồn kho còn ở lần đọc đầu có thể giờ đã hết; đó là một `OUT_OF_STOCK`, không phải một xung đột, và không được thử lại.",
            "Ghi bằng compare-and-swap. Nếu nó khớp, bạn xong việc.",
            "Giới hạn số lần thử (3 đến 5 là điển hình) và thêm một độ trễ nhỏ ngẫu nhiên giữa chúng, để những bên ghi đã va chạm không va chạm lại theo cùng một nhịp. Khi hết số lần thử, hãy thất bại với một `CONFLICT` rõ ràng (HTTP 409).",
        ]),
        callout("error", "Hai vòng lặp thử lại trông vẫn ổn khi review",
            "Một vòng lặp đọc một lần rồi thử lại lệnh ghi chắc chắn thất bại ở mọi lần thử lại - nó cứ gửi mãi phiên bản đã chết. Một vòng lặp không giới hạn số lần thử biến một hàng nóng thành một vòng lặp vô hạn đốt CPU và các round trip tới database. Cả hai đều qua được một bài kiểm thử một người dùng."),
        challenge("chal_fix_nhp_122"),

        h2("5. Mang phiên bản qua HTTP: ETag và If-Match"),
        p("Với trình chỉnh sửa back-office, phiên bản phải sống sót qua chuyến đi tới trình duyệt rồi quay về. HTTP có các header chuẩn cho đúng việc này. Server gửi phiên bản dưới dạng một **entity tag** khi resource được đọc:"),
        code("javascript", `
app.get("/products/:id", async (req, res) => {
    const product = await products.findById(req.params.id);
    if (!product) return res.status(404).json({ error: "NOT_FOUND" });

    res.set("ETag", \`"\${product.version}"\`); // ETag: "7" - entity tags are quoted strings
    res.json(product);
});`),
        p("Client giữ tag đó và gửi lại nó cùng với lệnh ghi dưới dạng `If-Match: \"7\"` - \"chỉ áp dụng điều này nếu resource vẫn ở phiên bản 7\". Contract của server cho lệnh ghi:"),
        bullets([
            "**428 Precondition Required** khi thiếu `If-Match`. Từ chối các lần ghi vô điều kiện buộc mọi client, kể cả những script cũ, phải tham gia vào việc phát hiện xung đột.",
            "**412 Precondition Failed** khi phiên bản trong `If-Match` không phải phiên bản hiện tại. Client nên fetch lại, cho người dùng thấy điều gì đã thay đổi, và để họ lưu lần nữa.",
            "**200 OK** kèm `ETag` mới khi lệnh cập nhật có điều kiện đã khớp, để client có thể tiếp tục chỉnh sửa mà không cần thêm một GET.",
            "**404 Not Found** khi resource hoàn toàn không tồn tại.",
        ]),
        p("Phép so sánh quan trọng là phép so sánh trong database. Kiểm tra `If-Match` với một lần đọc mới trong Node.js rồi ghi vô điều kiện sẽ để lại một khoảng hở: một bên ghi khác có thể commit giữa phép kiểm tra và lệnh cập nhật của bạn. Hãy truyền phiên bản của client vào mệnh đề `WHERE version = $n` và coi việc không hàng nào được cập nhật là một `412`."),
        challenge("chal_coding_nhp_123", "Parse con số ra khỏi giá trị If-Match nằm trong dấu ngoặc kép và dùng con số đó - không phải phiên bản bạn tự đọc - trong updateIfVersion. Kết quả null nghĩa là bạn đã thua một cuộc đua (412), trừ khi sản phẩm không còn tồn tại (404)."),
        callout("tip", "Tag yếu và tag mạnh",
            "Một ETag có tiền tố W/ (ví dụ W/\"7\") là một validator yếu, dành cho việc cache. If-Match dùng phép so sánh mạnh, nên tag yếu không bao giờ khớp với nó. Để kiểm soát concurrency, luôn cấp tag mạnh suy ra từ phiên bản, không bao giờ từ hash của một response có thể được serialize lại theo cách khác."),

        h2("6. Optimistic hay pessimistic?"),
        p("Kiểm soát optimistic đổi việc chờ lấy việc thử lại. Đó chỉ là một thỏa thuận tốt khi xung đột còn hiếm. Trước khi đọc tiếp, hãy nghĩ xem chuyện gì xảy ra khi chúng không còn hiếm:"),
        challenge("chal_quiz_nhp_124"),
        p("Một **hàng nóng** - một sản phẩm trong đợt flash sale, một ví dùng chung, một bộ đếm - được ghi thường xuyên tới mức phần lớn các lần thử optimistic đều xung đột. Mỗi bên thua lặp lại một lần đọc và một lần ghi thất bại, nên tải database tăng theo mức tranh chấp trong khi thông lượng hữu ích giảm. Với hàng nóng, hãy chọn một công cụ không lãng phí các lần thử:"),
        bullets([
            "**Một câu lệnh nguyên tử** khi quy tắc nằm gọn trong SQL - cùng nước đi như bài 1.1. Không phiên bản, không thử lại, không khoảng hở: `UPDATE products SET stock = stock - $1 WHERE id = $2 AND stock >= $1`.",
            "**Một row lock pessimistic** khi quyết định cần logic của ứng dụng: `SELECT ... FOR UPDATE` bên trong một transaction ngắn khiến các bên ghi khác chờ tới lượt thay vì thất bại. Giữ transaction thật nhỏ - không có lệnh gọi HTTP bên trong.",
            "**Dàn trải hàng nóng** khi ngay cả việc chờ cũng quá chậm: shard một bộ đếm thành N hàng rồi cộng chúng lại, hoặc thêm event vào cuối một sổ cái và tổng hợp bất đồng bộ.",
            "**Đưa các lần ghi vào hàng đợi** qua một consumer duy nhất cho mỗi key khi thứ tự quan trọng hơn độ trễ.",
        ]),
        code("sql", `
BEGIN;
SELECT stock FROM products WHERE id = $1 FOR UPDATE;   -- waits if another checkout holds the row
-- application checks reservation rules, per-customer limits ...
UPDATE products SET stock = stock - $2 WHERE id = $1;
COMMIT;`),
        p("Một quy tắc sơ bộ: optimistic cho **thời gian suy nghĩ dài và xung đột hiếm** (trình chỉnh sửa, công cụ admin, đồng bộ mobile offline-first, tài liệu cấu hình); câu lệnh nguyên tử hoặc lock pessimistic cho **các lần ghi ngắn, nóng, buộc phải thành công** (tồn kho trong một đợt sale, số dư, bộ đếm). Cả hai có thể cùng tồn tại trong một bảng: trình chỉnh sửa catalog dùng phiên bản, checkout dùng lệnh giảm có điều kiện."),
        callout("info", "Đo tỷ lệ xung đột",
            "Đếm các xung đột compare-and-swap và những lần hết lượt thử lại theo từng endpoint. Tỷ lệ xung đột ở mức một phần nhỏ của một phần trăm nghĩa là kiểm soát optimistic đang hoạt động; tỷ lệ hai chữ số phần trăm nghĩa là hàng đang nóng và bạn nên đổi chiến lược cho đường đó."),

        h2("7. Checklist"),
        bullets([
            "Mọi hàng mà con người hoặc job chỉnh sửa đồng thời đều có một cột `version` (hoặc một field version của ORM) mà mỗi lần ghi tăng lên.",
            "Mọi lần ghi đều là một compare-and-swap: `WHERE id = $1 AND version = $2`, và việc không hàng nào được cập nhật được xử lý như một xung đột, không bao giờ bị bỏ qua.",
            "Các lần thử lại bắt đầu từ một lần đọc mới, chạy lại các quy tắc nghiệp vụ, có giới hạn và dùng một độ trễ nhỏ ngẫu nhiên; lỗi nghiệp vụ không được thử lại.",
            "Chỉnh sửa do một người thực hiện không được tự động thử lại: trả về `409`/`412` và hiển thị phiên bản mới hơn.",
            "Qua HTTP, `GET` trả về một `ETag` mạnh kèm phiên bản; các lần ghi bắt buộc có `If-Match` (`428` nếu thiếu) và trả về `412` khi nó không còn khớp.",
            "Phiên bản mà client gửi đi vào mệnh đề `WHERE` của SQL - không bao giờ so sánh trong code ứng dụng rồi ghi vô điều kiện.",
            "Hàng nóng nhận một câu lệnh nguyên tử, một transaction `SELECT ... FOR UPDATE` ngắn, sharding hoặc một hàng đợi thay vì các lần thử lại optimistic.",
        ]),
    ],
});
