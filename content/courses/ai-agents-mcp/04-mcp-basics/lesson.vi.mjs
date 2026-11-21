// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, h3, p, bullets, numbered, code, callout, challenge }) => ({
    title: "MCP: server, tool, resource & prompt",
    description:
        "CodeDev có ba bản sao của cùng một tool enrollment - một trong support console, một trong chat bot nội bộ, một trong plugin IDE - và chúng lệch nhau dần cho tới khi cùng một câu hỏi nhận ba câu trả lời khác nhau. Bạn sẽ học những gì Model Context Protocol chuẩn hóa: host, client và server; tool, resource và prompt; các message JSON-RPC (server/discover, tools/list, tools/call); hai transport stdio và streamable HTTP; thương lượng capability; và khi nào MCP là quá nhiều máy móc so với nhu cầu của bạn.",

    scenario: {
        role: "Kỹ sư backend, nhóm nền tảng AI của CodeDev",
        problem:
            "Một agent hỗ trợ nói với một người học rằng cô ấy chưa đăng ký học \"PostgreSQL Performance Engineering\", trong khi cùng câu hỏi đó hỏi bot Slack của nhóm thì nói là có. Cả hai câu trả lời đều đến từ một tool tên lookup_enrollment, nhưng có ba bản sao của nó: trong agent của support console, trong chat bot nội bộ và trong một plugin IDE mà nhóm nội dung dùng. Bản của console được sửa hai tháng trước để lọc bỏ các lượt đăng ký đã hoàn tiền; bản của bot vẫn đếm chúng, và bản của IDE vẫn nhận email thay vì user id. Không ai nói được bản nào đúng, và một đợt review bảo mật hỏi vì sao ba service giữ quyền đọc bảng enrollments.",
    },

    content: [
        h2("1. Sự cố: một tool, ba bản sao"),
        p("Ticket SUP-4471 tới vào một ngày thứ Hai: một người học đã mua \"PostgreSQL Performance Engineering\", hỏi trợ lý hỗ trợ vì sao các bài học của cô bị khóa, và được trả lời là cô không có lượt đăng ký nào. Kỹ sư trực hỏi cùng câu đó trong chat bot của nhóm và nhận câu trả lời ngược lại. Cả hai trợ lý đều gọi một tool tên `lookup_enrollment`. Một lần tìm nhanh cho thấy vì sao chúng không thống nhất:"),
        code("bash", `
$ grep -rn "lookup_enrollment" --include=*.ts services/ tools/ plugins/
services/support-console/agent/tools.ts:41:  name: "lookup_enrollment",   // args: { userId, courseId }, hides refunded rows
services/chat-bot/src/tools/enrollment.ts:12:  name: "lookup_enrollment",   // args: { userId, courseId }, counts refunded rows
plugins/ide-assistant/src/enrollment.ts:8:   name: "lookup_enrollment",   // args: { email, courseSlug }

$ git log --oneline -1 -- services/support-console/agent/tools.ts
4be91c2 fix: lookup_enrollment ignores refunded enrollments (SUP-4302)`, "terminal"),
        p("Mỗi ứng dụng host đã gắn cùng một khả năng vào agent của riêng nó: định nghĩa tool riêng, SQL riêng, thông tin xác thực database riêng. Bản sửa cho SUP-4302 chỉ vào một bản sao. Lượt đăng ký của cô đã được hoàn tiền rồi mua lại, nên console (ẩn các dòng đã hoàn tiền) và bot (đếm chúng) đọc những dòng khác nhau của cùng một bảng. Bug không nằm ở model; nó nằm ở cách các tool được chia sẻ."),
        p("Đây là vấn đề mà **Model Context Protocol (MCP)** giải quyết: viết khả năng đó một lần, dưới dạng một server, và để bất kỳ host nào nói được giao thức này sử dụng nó. Tuy vậy, trước khi áp dụng, bạn nên biết chính xác nó chuẩn hóa gì, không chuẩn hóa gì, và khi nào một hàm chạy trong cùng tiến trình vẫn là lựa chọn tốt hơn."),

        h2("2. Đọc bằng chứng: mỗi bản sao thực sự để lộ gì"),
        p("Trước khi thiết kế lại, hãy liệt kê những gì model thực sự nhìn thấy ở mỗi host. Với một model, tool chỉ là tên, mô tả và schema tham số của nó. In ba định nghĩa cạnh nhau:"),
        code("json", `
// support-console
{ "name": "lookup_enrollment", "description": "Active enrollment of a user in a course",
  "parameters": { "type": "object", "properties": { "userId": { "type": "string" }, "courseId": { "type": "string" } },
                  "required": ["userId", "courseId"] } }
// chat-bot
{ "name": "lookup_enrollment", "description": "Check enrollment",
  "parameters": { "type": "object", "properties": { "userId": { "type": "string" }, "courseId": { "type": "string" } } } }
// ide-assistant
{ "name": "lookup_enrollment", "description": "Enrollment by email",
  "parameters": { "type": "object", "properties": { "email": { "type": "string" }, "courseSlug": { "type": "string" } } } }`, "three-definitions.jsonc"),
        bullets([
            "Cùng tên, ba hợp đồng. Một transcript ghi `lookup_enrollment` không cho bạn biết hành vi nào đã chạy.",
            "Ba bộ thông tin xác thực vào bảng enrollments, ba chỗ phải sửa bug tiếp theo, ba dấu vết audit (hoặc không có cái nào).",
            "Bản của chat bot không có danh sách `required`, nên model có thể gọi nó chỉ với một course id - và handler khi đó trả về dòng khớp đầu tiên của bất kỳ người dùng nào.",
        ]),
        p("Bạn có thể kiểm chứng sự lệch nhau mà không cần đọc code: hỏi mỗi trợ lý cùng một câu cho cùng một người học và so sánh tham số tool trong transcript của chúng. Các dạng tham số khác nhau cho cùng một tên tool là dấu hiệu của tool bị sao chép."),

        h2("3. Ý tưởng cốt lõi: host, client và server"),
        p("MCP là một giao thức mở, xây trên **JSON-RPC 2.0**, giữa một ứng dụng AI và các chương trình cung cấp ngữ cảnh và hành động cho nó. Nó đặt tên ba vai trò. Hãy học chúng thật chính xác, vì phần lớn sự nhầm lẫn về MCP đến từ việc trộn lẫn hai vai trò đầu:"),
        bullets([
            "**Host**: ứng dụng AI mà người dùng sử dụng - support console, chat bot, một IDE. Nó sở hữu model, cuộc hội thoại, danh tính người dùng và quyết định tin những server nào.",
            "**Client**: một connector bên trong host giữ **một** kết nối tới **một** server. Một host dùng ba server thì chạy ba client. Client nói giao thức; host quyết định làm gì với kết quả.",
            "**Server**: một chương trình cung cấp các khả năng - ở đây là server `codedev-enrollments` sở hữu SQL và thông tin xác thực database, chỉ một lần.",
        ]),
        p("Một server cung cấp ba loại thứ, và khác biệt giữa chúng là **ai quyết định khi nào chúng được dùng**:"),
        bullets([
            "**Tool** là các hành động hoặc tra cứu mà **model** chọn gọi: `lookup_enrollment`, `search_lessons`, `open_ticket`. Chúng là đôi tay của agent, và là nơi Excessive Agency (OWASP LLM06) tồn tại.",
            "**Resource** là ngữ cảnh chỉ đọc mà **ứng dụng** chọn đính kèm, được định địa chỉ bằng một URI: `codedev://courses/postgres-performance/syllabus`. Host có thể để người dùng chọn, hoặc tự động đính kèm.",
            "**Prompt** là các template mà **người dùng** chọn, thường từ một menu hoặc một slash command: \"Tóm tắt tiến độ của người học này\" với tham số `userId`, trả về các message soạn sẵn.",
        ]),
        p("Client cũng có thể cung cấp capability cho server - ví dụ elicitation, khi một tool cần người dùng trả lời một câu hỏi: server không gửi request riêng, nó trả về một kết quả `input_required` kèm câu hỏi, và client thử lại lời gọi với câu trả lời. (Sampling và roots vẫn tồn tại nhưng đã bị deprecated.) Bạn sẽ không cần chúng trong khóa học này; chỉ cần biết giao thức có thể yêu cầu host cung cấp đầu vào."),
        callout("info", "Bài học này theo spec nào",
            "Các ví dụ theo đặc tả MCP phiên bản 2026-07-28, phiên bản hiện hành tại thời điểm viết (modelcontextprotocol.io/specification/2026-07-28). Nó đã bỏ bước bắt tay `initialize` và các session giao thức của các phiên bản trước (2025-11-25 trở về trước), thứ bạn vẫn sẽ gặp trong các server và SDK cũ hơn. MCP thay đổi nhanh; hãy xem changelog trước khi xây dựa trên bất kỳ chi tiết nào, và ưu tiên API có tài liệu của SDK hơn các message viết tay trong production."),

        h3("Khi nào không dùng MCP"),
        p("MCP thêm một ranh giới tiến trình, một giao thức, một transport và (qua HTTP) một luồng ủy quyền. Nó đáng giá khi **cùng một khả năng được dùng bởi nhiều hơn một host**, hoặc khi bạn muốn cắm host của bên thứ ba vào dữ liệu của mình. Nó không đáng khi:"),
        bullets([
            "**Một ứng dụng, một agent, tool chạy trong cùng tiến trình.** Nếu chỉ support console dùng `lookup_enrollment`, một hàm có kiểu được đăng ký với agent loop (bài 1.3) đơn giản hơn, nhanh hơn và dễ kiểm thử hơn.",
            "**Một workflow cố định làm được việc.** Bài 1.1 vẫn áp dụng: nếu đã biết các bước, hãy gọi thẳng API của bạn. MCP là một cách cung cấp tool; nó không phải là lý do để có một agent.",
            "**Bạn cần một API công khai.** MCP server được xây cho các host AI. Các tích hợp cho con người hoặc giữa các service vẫn cần một HTTP API bình thường, có phiên bản, thứ mà một MCP server có thể bọc lại.",
        ]),

        h2("4. Ví dụ minh họa: một phiên làm việc, từng message một"),
        p("Mọi message là một object JSON-RPC 2.0: request mang một `id` và một `method`, response mang cùng `id` đó và một `result` hoặc một `error`, notification không có `id` và không được trả lời. Ở phiên bản 2026-07-28 không có bắt tay và không có session: mỗi request tự đứng riêng và mang, trong `params._meta`, phiên bản giao thức mà client nói và các capability nó cung cấp (và, nên có, tên và phiên bản của client). Mọi kết quả có một `resultType`, và server tự nêu tên mình trong `_meta` của kết quả. Để biết một server cung cấp gì trước khi dùng nó, client gọi `server/discover`, phương thức mà mọi server phải cài đặt. Đây là client của support console hỏi server `codedev-enrollments` mới:"),
        code("json", `
// client -> server: request
{ "jsonrpc": "2.0", "id": 1, "method": "server/discover",
  "params": { "_meta": {
    "io.modelcontextprotocol/protocolVersion": "2026-07-28",
    "io.modelcontextprotocol/clientInfo": { "name": "support-console", "version": "4.12.0" },
    "io.modelcontextprotocol/clientCapabilities": { "elicitation": {} } } } }

// server -> client: response with the same id
{ "jsonrpc": "2.0", "id": 1,
  "result": {
    "resultType": "complete",
    "supportedVersions": ["2026-07-28"],
    "capabilities": { "tools": { "listChanged": true }, "resources": {} },
    "instructions": "Read-only access to CodeDev enrollments. Users are identified by id (u_...), never by email.",
    "_meta": { "io.modelcontextprotocol/serverInfo": { "name": "codedev-enrollments", "version": "1.0.0" } },
    "ttlMs": 3600000, "cacheScope": "public" } }`, "discover.jsonc"),
        p("Đây là **thương lượng capability** không cần session. Server liệt kê `tools` và `resources`, nên client được phép liệt kê và gọi tool, và đọc resource. Nó không liệt kê `prompts`, nên client không được gửi `prompts/list`; một server vẫn nhận được request đó sẽ trả lời `-32601` (method not found). Phiên bản được kiểm tra ở mọi request: nếu server không hỗ trợ phiên bản trong `_meta`, nó trả lời bằng một `UnsupportedProtocolVersionError` liệt kê các phiên bản nó hỗ trợ, và client thử lại với một trong số đó hoặc bỏ cuộc. Gọi `server/discover` trước là tùy chọn - client có thể gửi thẳng bất kỳ request nào - nhưng nó cho toàn bộ hợp đồng trong một lời gọi, và client có thể cache nó trong `ttlMs`. Không bên nào nên dùng một tính năng mà bên kia không khai báo."),
        p("Tiếp theo, client hỏi những tool nào tồn tại. Đây là nơi góc nhìn của model về server bắt nguồn - host chuyển các định nghĩa này cho model. Các ví dụ còn lại bỏ `_meta` cho ngắn gọn, giống như các ví dụ của chính đặc tả; mọi request thật đều mang nó:"),
        code("json", `
{ "jsonrpc": "2.0", "id": 2, "method": "tools/list" }

{ "jsonrpc": "2.0", "id": 2,
  "result": {
    "resultType": "complete",
    "ttlMs": 300000, "cacheScope": "public",
    "tools": [{
      "name": "lookup_enrollment",
      "description": "Returns the learner's current enrollment in one course: status (active, refunded, expired) and enrolled date. Refunded enrollments are returned with status refunded, never hidden.",
      "inputSchema": {
        "type": "object",
        "properties": {
          "courseId": { "type": "string", "description": "Course public id, for example postgres-performance" }
        },
        "required": ["courseId"],
        "additionalProperties": false
      },
      "annotations": { "readOnlyHint": true }
    }] } }`, "tools-list.jsonc"),
        p("Hãy để ý thứ bị thiếu: một tham số `userId`. Người học mà console đang giúp đã được host biết, vì host đã xác thực nhân viên hỗ trợ và mở ticket; server nhận danh tính đó từ request đã xác thực, không phải từ model. Bài 2.2 phát triển quy tắc này. Rồi model quyết định gọi tool, và host chuyển tiếp lời gọi:"),
        code("json", `
{ "jsonrpc": "2.0", "id": 3, "method": "tools/call",
  "params": { "name": "lookup_enrollment", "arguments": { "courseId": "postgres-performance" } } }

{ "jsonrpc": "2.0", "id": 3,
  "result": {
    "resultType": "complete",
    "content": [{ "type": "text", "text": "{\\"courseId\\":\\"postgres-performance\\",\\"status\\":\\"active\\",\\"enrolledAt\\":\\"2026-10-19\\"}" }],
    "structuredContent": { "courseId": "postgres-performance", "status": "active", "enrolledAt": "2026-10-19" },
    "isError": false } }`, "tools-call.jsonc"),
        h3("Hai loại thất bại"),
        p("MCP tách **lỗi giao thức** khỏi **lỗi tool**, và sự khác biệt này quan trọng với model:"),
        code("json", `
// protocol error: the request itself is wrong (unknown tool, a malformed request)
{ "jsonrpc": "2.0", "id": 4, "error": { "code": -32602, "message": "Unknown tool: lookup_enrolment" } }

// tool error: the tool exists but the call failed (bad argument value, API failure) - reported inside a normal result
{ "jsonrpc": "2.0", "id": 5,
  "result": { "resultType": "complete",
              "content": [{ "type": "text", "text": "Course not found: postgres-perf. Use the course public id, for example postgres-performance." }],
              "isError": true } }`, "errors.jsonc"),
        p("Một lỗi tool với `isError: true` được thiết kế để tới được model, nơi nó đọc thông báo và thử lại với một id đúng - đó là lý do văn bản nói một id hợp lệ trông như thế nào. Một `error` JSON-RPC là vi phạm hợp đồng giữa client và server; host thường hiển thị nó như một thất bại thay vì một thứ để model sửa."),

        h3("Resource và prompt trên đường truyền"),
        p("Nếu server đã khai báo chúng, resource và prompt đi theo cùng mẫu request/response:"),
        code("json", `
{ "jsonrpc": "2.0", "id": 6, "method": "resources/read",
  "params": { "uri": "codedev://courses/postgres-performance/syllabus" } }
{ "jsonrpc": "2.0", "id": 6,
  "result": { "resultType": "complete", "ttlMs": 3600000, "cacheScope": "public",
              "contents": [{ "uri": "codedev://courses/postgres-performance/syllabus",
                             "mimeType": "text/markdown", "text": "# PostgreSQL Performance Engineering\\n1. Baselines..." }] } }

{ "jsonrpc": "2.0", "id": 7, "method": "prompts/get",
  "params": { "name": "summarise_progress", "arguments": { "courseId": "postgres-performance" } } }
{ "jsonrpc": "2.0", "id": 7,
  "result": { "resultType": "complete",
              "description": "Summarise the learner's progress in a course",
              "messages": [{ "role": "user", "content": { "type": "text", "text": "Summarise my progress in postgres-performance..." } }] } }`, "resources-prompts.jsonc"),

        challenge("chal_quiz_aam_211"),

        h2("5. Transport: stdio và streamable HTTP"),
        p("Các message ở trên giống nhau dù chúng di chuyển theo cách nào. MCP định nghĩa hai transport chuẩn:"),
        bullets([
            "**stdio.** Host khởi động server như một tiến trình con và ghi các message JSON-RPC vào standard input của nó, mỗi message một dòng; server trả lời trên standard output. Log đi ra standard error - chỉ một `console.log` lạc trên stdout cũng làm hỏng stream. Thông tin đăng nhập thường đến từ môi trường mà host dùng để khởi động tiến trình. Phù hợp cho tool cục bộ: một plugin IDE chạy server trên máy của lập trình viên.",
            "**Streamable HTTP.** Server là một service từ xa với một endpoint, ví dụ `https://api.codedev.test/mcp`. Client gửi mỗi request thành một HTTP `POST` riêng; server trả lời bằng một body JSON hoặc bằng một stream server-sent events chỉ thuộc về request đó (các notification tiến độ, rồi response). Không có session: mỗi POST mang một header `MCP-Protocol-Version` phải khớp với phiên bản trong `_meta`, một header `Mcp-Method` và, với `tools/call`, `resources/read` và `prompts/get`, một header `Mcp-Name` chứa tên tool hoặc URI, để gateway định tuyến request mà không cần parse body. Server từ xa cần ủy quyền thì dùng luồng dựa trên OAuth 2.1 của MCP, và server phải validate header `Origin` để một trang web không thể nói chuyện với server cục bộ thông qua trình duyệt.",
        ]),
        code("bash", `
# stdio: the host runs the server and owns its environment
DATABASE_URL=postgres://mcp_reader@db.codedev.test/codedev node dist/enrollments-server.js

# streamable HTTP: one endpoint, one POST per request
curl -s https://api.codedev.test/mcp \\
  -H "Authorization: Bearer $ACCESS_TOKEN" \\
  -H "Content-Type: application/json" \\
  -H "Accept: application/json, text/event-stream" \\
  -H "MCP-Protocol-Version: 2026-07-28" \\
  -H "Mcp-Method: tools/list" \\
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/list","params":{"_meta":{"io.modelcontextprotocol/protocolVersion":"2026-07-28","io.modelcontextprotocol/clientCapabilities":{}}}}'`, "terminal"),
        p("Với CodeDev, server enrollments chạy như một service streamable HTTP cạnh API, nên console, bot và plugin IDE đều kết nối tới một bản deploy, với một bộ thông tin xác thực database và một chỗ để sửa SUP-4302."),

        h3("Những gì thay đổi ở phiên bản 2026-07-28"),
        p("Các phiên bản trước mở mọi kết nối bằng một request `initialize` và một notification `notifications/initialized`, và HTTP transport giữ một session trong header `Mcp-Session-Id`. Phiên bản 2026-07-28 bỏ cả hai. Các request độc lập với nhau, nên một server đứng sau load balancer không cần sticky session, và trạng thái cần tồn tại giữa các lời gọi được truyền dưới dạng một handle tường minh trong tham số tool. `server/discover` thay thế bước bắt tay làm cách để biết phiên bản, capability và chỉ dẫn của một server. Nhiều server và SDK vẫn nói các phiên bản cũ hơn; đặc tả mô tả cách một client hỗ trợ cả hai gửi một request hiện đại trước (qua stdio là `server/discover`) và quay về `initialize` khi câu trả lời không phải là một kết quả hay lỗi theo kiểu hiện đại."),

        h2("6. Cách kiểm chứng một MCP server"),
        bullets([
            "**Tự điều khiển nó bằng tay.** Tự gửi `server/discover`, `tools/list` và một `tools/call` (bằng `curl` cho HTTP, hoặc pipe các dòng vào tiến trình cho stdio). Nếu bạn không giải thích được mọi trường trong câu trả lời, model cũng không thể.",
            "**Đọc các capability.** Kết quả `server/discover` là hợp đồng: mọi phương thức client dùng phải được một capability đã khai báo bao phủ. Một test gọi phương thức chưa khai báo phải nhận `-32601` (method not found; qua HTTP kèm `404`), không phải một thành công lặng lẽ.",
            "**Diff `tools/list` trong CI.** Lưu danh sách tool mong đợi (tên, mô tả, schema) thành một snapshot và làm fail build khi nó thay đổi mà chưa được review. Một lần sửa mô tả thay đổi hành vi của model chắc chắn như một lần sửa code.",
            "**Kiểm thử lỗi theo cả hai chiều.** Một tên tool không tồn tại phải cho lỗi giao thức; một lời gọi hợp lệ cho khóa học không tồn tại phải cho `isError: true` với thông báo nói cho model biết một tham số đúng trông như thế nào.",
            "**Kiểm tra stdout sạch** với server stdio: chạy server, gửi `server/discover`, và khẳng định mọi dòng trên stdout đều parse được thành JSON-RPC.",
        ]),

        h2("7. Lỗi thường gặp"),
        bullets([
            "**Nhầm host với client.** Các quyết định ủy quyền (người dùng là ai, server nào được phép) thuộc về host; client chỉ là một kết nối. Cách nhận ra: một server tin \"client nói người dùng là ai thì là người đó\" mà không có token đã xác thực.",
            "**Cái gì cũng là tool.** Một syllabus người dùng muốn đính kèm là một resource; một yêu cầu dùng lại được là một prompt. Biến chúng thành tool là giao quyết định cho model và làm dài danh sách tool nó phải chọn. Cách nhận ra trong `tools/list`: các tool tên `get_*_document` không có tham số.",
            "**Báo lỗi tool thành lỗi JSON-RPC.** Model không bao giờ thấy một thông báo hữu ích và không thể tự sửa. Cách nhận ra trong transcript: host hiện \"tool failed\" và model đoán lại với cùng tham số sai.",
            "**Coi `readOnlyHint` là bảo mật.** Annotation là gợi ý cho UI và chính sách duyệt của host, và server có thể nói dối về chúng. Server phải tự thực thi quyền chỉ đọc (bài 2.2). Cách nhận ra: thứ duy nhất đánh dấu một tool là an toàn là annotation của nó.",
            "**Log ra stdout trong một server stdio.** Client không parse được stream và ngắt kết nối. Cách nhận ra: các lần ngắt kết nối \"parse error\" không thường xuyên bắt đầu sau một commit debug.",
        ]),

        h2("8. Tóm tắt"),
        numbered([
            "MCP cho phép một server cung cấp tool (model chọn), resource (ứng dụng chọn) và prompt (người dùng chọn) cho nhiều host; mỗi host chạy một client cho mỗi server. Dùng nó khi nhiều hơn một host cần khả năng đó, không phải cho một agent chạy trong cùng tiến trình.",
            "Mọi request là JSON-RPC 2.0 và mang phiên bản giao thức cùng capability của client trong `_meta`; `server/discover` cho client biết server cung cấp gì, rồi `tools/list` và `tools/call` làm việc. Chỉ dùng những gì bên kia đã khai báo.",
            "Lỗi tool nằm trong kết quả với `isError: true` để model phục hồi được; lỗi giao thức là cho các request hỏng. stdio hợp với server cục bộ, streamable HTTP hợp với server từ xa dùng chung; hãy xem spec hiện hành tại modelcontextprotocol.io.",
        ]),

        h2("Nguồn tham khảo"),
        bullets([
            "Đặc tả và khái niệm của Model Context Protocol (architecture, versioning, server/discover, tools, resources, prompts, transports, changelog của 2026-07-28) - modelcontextprotocol.io",
            "JSON-RPC 2.0 Specification - jsonrpc.org/specification",
            "OWASP Top 10 for LLM Applications 2025: LLM06 Excessive Agency - owasp.org/www-project-top-10-for-large-language-model-applications",
        ]),
        callout("tip", "Tự luyện tập (không chấm điểm)",
            "Với một trợ lý bạn đang dùng, ghi ra những host, client và server nào tham gia và khả năng nào của nó là tool, resource hay prompt. Rồi tự viết tay các request và kết quả JSON-RPC của server/discover, tools/list và một tools/call (kèm _meta của chúng) cho một tool bạn sẽ cung cấp, và đối chiếu mọi trường với đặc tả hiện hành."),
    ],
});
