// Bản dịch tiếng Việt của lesson.source.mjs. Build: node content/tools/build-lesson.mjs <this folder> --locale vi
// Không khai báo _id; slug và estimatedTime lấy từ bài tiếng Anh.
export default ({ h2, p, bullets, code, callout, challenge }) => ({
    title: "Cache dependency mà không build từ cache lỗi thời",
    description:
        "CI của Rice Rocket tốn 2,5 trong 4 phút để tải package, và cache đầu tiên được thêm vào để sửa chuyện đó lại khôi phục một node_modules cũ và hỏng với `Cannot find module 'zod'`. Bạn sẽ học cách key, restore-keys và phạm vi branch của actions/cache hoạt động, cache thư mục tải về của npm thay vì node_modules, và luôn cài đặt từ lockfile.",

    scenario: {
        role: "Lập trình viên backend tại Rice Rocket, một startup giao đồ ăn ở TP. Hồ Chí Minh",
        problem:
            "Workflow CI từ bài 1 chạy trên mọi pull request, và team chờ khoảng 4 phút cho mỗi lần chạy. Phần lớn thời gian đó là `npm ci` tải lại cùng các package. Cache của một đồng nghiệp làm các lần chạy nhanh được một tuần, rồi một thay đổi lockfile làm CI hỏng với một lỗi mà không ai tái hiện được trên laptop.",
    },

    content: [
        h2("Bối cảnh"),
        p("Đây là cache mà đồng nghiệp đã thêm vào job test. Nó làm một lần chạy mất 70 giây thay vì 4 phút:"),
        code("yaml", `
      - uses: actions/cache@v4
        id: npm-cache
        with:
          path: api/node_modules
          key: api-deps
      - run: npm ci
        if: steps.npm-cache.outputs.cache-hit != 'true'
      - run: npm test`, ".github/workflows/ci.yml"),
        p("Một tuần sau, một pull request thêm `zod` vào `api/package.json` và `api/package-lock.json`. Từ đó mọi lần chạy đều hỏng cùng một kiểu, còn `npm test` đạt trên mọi laptop:"),
        code("text", `
Run actions/cache@v4
Cache restored successfully
Cache restored from key: api-deps
Run npm ci
  (skipped: the condition evaluated to false)
Run npm test
Error: Cannot find module 'zod'
Require stack:
- /home/runner/work/app/app/api/src/orders/schema.js`, "test job log"),

        h2("Phần cốt lõi bạn cần"),
        bullets([
            "**Một entry cache là bất biến.** `actions/cache` khôi phục tại step của nó và lưu trong một post step ở cuối một job thành công, và chỉ khi key không hit chính xác. Một key đã tồn tại không bao giờ bị ghi đè, nên `api-deps` giữ `node_modules` của tuần đầu tiên mãi mãi.",
            "**Key nói lên nội dung phụ thuộc vào cái gì.** `npm-${{ runner.os }}-${{ hashFiles('api/package-lock.json') }}` thay đổi khi lockfile thay đổi và khác nhau theo hệ điều hành. `hashFiles()` trả về chuỗi rỗng khi pattern của nó không khớp file nào, nên một đường dẫn sai lặng lẽ cho mọi lần chạy cùng một key.",
            "**`restore-keys` là phương án dự phòng.** Khi key chính xác bị miss, mỗi dòng `restore-keys` được thử như một tiền tố, và entry mới nhất bắt đầu bằng tiền tố đó được khôi phục. Đó là một lần hit một phần: `cache-hit` là `false`, và job lưu một entry mới dưới key chính xác ở cuối.",
            "**Cache thứ đã tải về, không phải `node_modules`.** `npm ci` xóa `node_modules` trước khi cài, nên một `node_modules` được khôi phục sẽ bị vứt đi; bỏ qua `npm ci` để giữ nó nghĩa là kiểm thử bất kỳ lockfile nào đã được cache. `~/.npm` chứa cache tải về của npm: `npm ci` vẫn cài đúng lockfile, nhưng chỉ tải những package mà cache còn thiếu.",
            "**`setup-node` có thể làm việc này cho bạn.** `cache: npm` cùng `cache-dependency-path: api/package-lock.json` trên `actions/setup-node` cache `~/.npm` với một key dựa trên lockfile. Hãy tự viết `actions/cache` khi bạn muốn thấy và kiểm soát key.",
            "**Cache có phạm vi theo branch.** Một lần chạy có thể khôi phục cache được lưu bởi chính branch của nó và bởi branch mặc định (`main`), không bao giờ từ một branch anh em, nên một pull request nhận cache của main ở lần chạy đầu tiên. Mặc định một repository giữ 10 GB cache; các entry không dùng trong 7 ngày và những entry ít được dùng gần đây nhất khi vượt giới hạn sẽ bị loại bỏ.",
        ]),

        h2("Áp dụng vào dự án"),
        p("Thay step cache: giữ `~/.npm`, đặt key theo hệ điều hành và lockfile của api, dự phòng bằng cache mới nhất của cùng hệ điều hành, và luôn chạy `npm ci`:"),
        code("yaml", `
jobs:
  test:
    runs-on: ubuntu-24.04
    timeout-minutes: 15
    steps:
      - uses: actions/checkout@v5
      - uses: actions/setup-node@v5
        with:
          node-version-file: api/.nvmrc
      - name: Restore the npm cache
        id: npm-cache
        uses: actions/cache@v4
        with:
          path: ~/.npm
          key: npm-\${{ runner.os }}-\${{ hashFiles('api/package-lock.json') }}
          restore-keys: |
            npm-\${{ runner.os }}-
      - run: npm ci          # always: node_modules comes from the lockfile, never from the cache
      - run: npm test`, ".github/workflows/ci.yml"),
        callout("info", "Cùng một việc trong hai dòng",
            "`actions/setup-node@v5` với `cache: npm` và `cache-dependency-path: api/package-lock.json` khôi phục và lưu `~/.npm` với một key dựng từ hash của lockfile. Hãy dùng nó trong các workflow mới; step tường minh ở trên cho thấy nó làm gì."),

        h2("Kiểm chứng"),
        p("Push hai lần, rồi đổi lockfile, và đọc step cache của từng lần chạy:"),
        code("text", `
# run 1 on main: nothing saved yet
Cache not found for input keys: npm-Linux-3f9c1e..., npm-Linux-
Run npm ci              added 412 packages in 48s
Post Restore the npm cache   Cache saved with key: npm-Linux-3f9c1e...

# run 2, same lockfile
Cache restored from key: npm-Linux-3f9c1e...
Run npm ci              added 412 packages in 9s

# run 3, zod added to the lockfile
Cache restored from key: npm-Linux-3f9c1e...    (restore-keys match, cache-hit=false)
Run npm ci              added 413 packages in 11s
Post Restore the npm cache   Cache saved with key: npm-Linux-8b27d4...`, "Actions log"),
        code("bash", `
gh cache list --key npm-          # one entry per lockfile hash and OS
gh cache delete npm-Linux-3f9c1e... # drop a bad entry by hand if one is ever saved`, "terminal"),

        h2("Lỗi thường gặp"),
        bullets([
            "**Một key không bao giờ thay đổi.** `hashFiles('package-lock.json')` ở thư mục gốc của repository không khớp gì khi lockfile nằm trong `api/`, nên key kết thúc bằng một chuỗi rỗng. Phát hiện nó trong log: cùng một key được khôi phục sau một thay đổi lockfile và post step báo cache đã tồn tại.",
            "**Bỏ qua bước cài đặt khi hit.** `if: steps.npm-cache.outputs.cache-hit != 'true'` trên `npm ci` biến cache thành nguồn dữ liệu gốc của dependency. Phát hiện nó khi step cài đặt hiện là bị bỏ qua trong một lần chạy; hãy bỏ điều kiện đó.",
            "**Cache xuyên hệ điều hành.** Một key thiếu `runner.os` khiến một job Windows yêu cầu một entry được lưu trên Linux; dù sao nó cũng miss, vì entry được đánh phiên bản theo hệ điều hành và đường dẫn, và key gây hiểu lầm che mất lý do. Hãy giữ `runner.os` trong cả key lẫn tiền tố khôi phục.",
        ]),

        p("Giờ hãy tự viết step cache. Trình soạn thảo chứa job test nhưng thiếu các input của cache và step cài đặt, mỗi chỗ được đánh dấu bằng một dòng `# [ ]`: bấm vào một mảnh để điền vào một dòng, hoặc kéo nó thả vào dòng đó. Một số mảnh cố tình lặp lại sai lầm của cache đầu tiên. Chạy code phát lại một loạt lần chạy CI trên main, trên các feature branch và trên Windows với một trình mô phỏng actions/cache."),
        challenge("chal_coding_gha_122"),
    ],
});
