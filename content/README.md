# Course content

Source of truth for courses built with the content pipeline. Each course lives in
`courses/<course public_id>/`, one folder per lesson.

| Where it ends up | What | Why there |
|---|---|---|
| Sanity (`lesson` documents) | Lesson narrative, diagrams (Cloudinary URLs), `challengeEmbed` blocks | Production and staging lesson store |
| Local Payload CMS (`lessons`) | The same lesson documents, from `lesson.payload.json` | Local development lesson store (docs/payload-cms.md) |
| Postgres `challenge.*` | Quiz options with `is_correct`, test cases, coding configs | Answers stay server-side |
| Object storage, public bucket | `challenges/<language>/<id>/starter.<ext>` (+ `harness.js` for javascript), lesson starter zips | Loaded by the editor and the browser sandbox |
| Cloudinary (production) / local Payload `media` | `diagrams/*.svg` rendered as PNG, covers, lesson videos | Media delivery; Cloudinary only in production, local Payload elsewhere |

## Layout

```
courses/<course>/
  course.json                    course, modules and lessons (lesson.sanityId = Sanity _id)
  cover.svg                      course cover, 1600x900 (16:9); upload-media.mjs writes its URL to course.json "image" (course.local.json locally)
  <NN-lesson>/
    lesson.source.mjs            narrative (helpers: h2, p, code, callout, image, flow, challenge ...)
    lesson.<locale>.mjs          optional translated narrative (see "Bản dịch"), e.g. lesson.vi.mjs
    challenges.json              challenges, quiz questions, coding config and tests
    challenges/<id>/             solution.<ext> (with @piece blocks), starter.<ext> + pieces.json (written by build-pieces.mjs,
                                 commit them), distractors/*.<ext> (wrong pieces), variants/*.<ext> (known-wrong answers),
                                 harness.js (javascript and config files)
    diagrams/*.svg               lesson diagrams
    flows/<name>.mjs             animated flow diagram, used by flow("<name>", { alt, caption, poster, text }) in the lesson files
    starter-template/            optional local lab (zipped and uploaded)
    videos/*.mp4|webm            optional lesson videos (Git LFS, max 200 MB)
    assets.json                  written by upload-media.mjs in production (commit it)
    assets.local.json            written by upload-media.mjs elsewhere, local Payload (git-ignored)
    storage-manifest.json        written by upload-storage.mjs (commit it)
    lesson.sanity.json           written by build-lesson.mjs (git-ignored)
    lesson.payload.json          written by build-lesson.mjs --target payload (git-ignored)
    lesson.<target>.<locale>.json  translated document, written by build-lesson.mjs --locale <locale> (git-ignored)
  course.<locale>.json           optional translation (see "Bản dịch"), e.g. course.vi.json
  course.local.json              written by upload-media.mjs <course folder> outside production (git-ignored)
```

In `lesson.<locale>.mjs`, `flow(name, { ..., text })` translates a flow: `text` maps a key (`title`, `nodes.<id>`,
`resources.<nodeId>`, `links.<from>-<to>`, `steps.<i>.caption`, `steps.<i>.effect`, `steps.<i>.resource.<nodeId>`) to the translated string.
A string may stay in English only if its English value is listed in the flow's `keep`; otherwise the build stops with `no translation for "<key>"`.
The build validates the flow in English and again after translation (label length, free spot for every tag, arrow length).

Limits an author hits in `flows/<name>.mjs`: node ids match `^[A-Za-z]\w*$` (no `-`, no spaces; a link id is `<from>-<to>`);
`kind` is required on every node, link and send; every link, resource and effect needs a `label`; a node label is at most 15
characters, an effect label at most 24; the picture is at most 870 units wide (keep the `gx - gy` span at most 6); an actor has no
`resource`; a `connect` needs both nodes already added, and a node can only be `remove`d after its links are `disconnect`ed.
`keep` and `text` are described above. `payload-sync.mjs` rebuilds a lesson when any `flows/*.mjs` file changes.

**Cells (queues, buffers).** Optional `rows` and `items` on a flow, validated by `lib/flow/validate.mjs`; example:
`background-jobs-messaging/07-poison-message/flows/poison.mjs`.
- `rows`: `{ id, label, tone, at: [gx, gy], dir, size }`. `id` as a node id and not shared with a node; `label` and `tone` (`http`, `sql`, `event`, `job`, `muted`) required;
  `at` in half grid units (`3.5` is fine); `dir` is `+x`, `-x`, `+y` or `-y`; `size` is `n` or `[cols, rows]`, at most 8 slots along a row and 4 rows.
  A tray must not overlap a node or another tray. A row is always on stage; a link may start or end at a row id.
- `items`: `{ id, label }`, id like a node id, label required and at most 6 characters.
- Cell actions, one of each per beat, each an object: `push { row, item, from? }` (item takes the slot after the last item, the tail; `from` is a node and adds the dot);
  `pop { row, to? }` (head leaves, the rest move up; `to` adds the dot); `put { row, slot, item }` and `clear { row, slot }` (a slot is an index or `[col, row]`);
  `move { item, row, slot?, tone? }` (arc to a free slot, or `slot`); `mark { item, state, label?, tone? }` (`state` is `recv`, `work`, `ok` or `err`; `state: "err"` tints the item; `tone` on a mark or move may also be `err`, which keeps the red after the state ends; label at most 24 characters).
  A beat may also hold round 1's `send` and `effect`, but only one send in all (`push.from` and `pop.to` count as one).
  `hold { row, label }` is step-level, not in a beat: the row's items after the head show `work` with the label for the whole step.
- Beats: a step with `beats: [...]` holds `send`, `effect` and the cell actions inside the beats, never on the step itself. A beat's `ms` is optional;
  the step's `ms` is split evenly over its beats. Any beat or step `ms` must still fit the cell motion (landing 650, shift 500, arc 900 ms, plus 300 rest), or the build says `ms ... is shorter than its cell motion`.
- Colour and recv: an item takes its row's tone, or the `tone` of a `move` / `mark`; it shows a recv ring when it lands.
  Slots must exist (`slot` inside `size`), a `pop` needs an item at the head, a `push` needs a free slot, a `put` an empty one, and every item must be on stage before it is moved or marked.
- Translation keys add `rows.<id>`, `items.<id>`, `steps.<i>.hold`, `steps.<i>.beats.<j>.effect` and `steps.<i>.beats.<j>.mark` (a step without beats keeps `steps.<i>.effect` and `steps.<i>.mark`).

**Timelines (time on one axis).** A flow with `type: "timeline"` replaces nodes, links and rows; validated by `lib/flow/lanes.mjs`; example:
`frontend-web-performance/03-debounce-throttle/flows/debounce.mjs`.
- `span` (positive) and `tick` (must divide `span`) set the floor axis, in `unit` (optional: `ms` default, `s`, `min` or `h`; not translated); `at`, `until` and timer `ms` use the same unit; `title` and `keep` as above.
- `lanes`: 1 to 5 of `{ id, label, tone }`, unique ids like node ids. Long labels shrink the timeline; the picture must stay within 870 units.
- `events`: `{ lane, at, state?, label? }`, `at` from 0 to `span`; `state` (`recv`, `work`, `ok`, `err`) rings the event once landed; a `label` becomes a badge that stays after it lands.
- `spans`: `{ lane, from, to, label? }`, `from < to`, both inside `span`. `skips`: `{ lane, at }`, an ignored event.
- `timers`: `{ lane, ms, resetBy, label? }`. Each event on lane `resetBy` starts a timer that ends at the next such event or after `ms`. Every event on the timer's own `lane` must fall exactly `ms` after the last `resetBy` event before it.
- `steps`: `{ caption, until, ms? }`; `until` strictly rising, the last one equal to `span`. The playhead runs to `until`; playback is about 280 ms per 100 ms of diagram, 1200-4000 ms a step. An explicit `ms` must be at least 600.
  The first step also has a 700 ms drop-in lead that is not part of its `ms`.
- Translation keys: `title`, `lanes.<id>`, `events.<i>.label`, `spans.<i>.label`, `timers.<i>.label`, `steps.<i>.caption`; unlisted English labels need `keep`.

A course created before this pipeline sets `"existing": true` in `course.json` (only the
fields in `update` are written) and `"existing": true` on each old lesson, which the seed
leaves untouched.

Catalog metadata in `course.json` (onboarding recommendations, filters, admin): `careerRoles`, `industries`,
`goals` (codes from `catalog.career_role` / `catalog.industry` / `catalog.learning_goal`), `skills`
(`{ "<catalog.skill code>": weight 1-5 }`), `prerequisites` (course public ids) and `completionRules`
(`{}` = pass rates by level: 60/70/75/80% of quizzes and of coding challenges, 1 hard coding challenge from
advanced up; override with `minQuizPercent`, `minCodingPercent`, `minHardPassed`; `null` or absent on a new
course = finishing every lesson is enough) and `recommendedLevel` (`{ "min": 6, "max": 12 }`, either bound
optional: overrides the suggested User Level range of the course level; `null` clears it). Each field present
replaces that link table for the course; a missing field keeps what the admin set; an unknown code aborts
the seed.

Courses of the V1.3 architecture track also carry the content metadata of the Definition of Done (files only,
not seeded): `domain`, `learningOutcomes` (`[{ "code", "text" }]`, 4-6), `testedVersions`, `lastReviewedAt`,
`sourceLinks`, `owner`, `knownIssues` and `scenario` (`{ title, quiz, fixBug }` public ids); each challenge in
`challenges.json` lists the outcome codes it checks in `outcomes`. `tools/verify-course.mjs <course>` checks
them together with the counts of the course's tier (lessons, True/False statements, solve/fix-bug per
difficulty), 40-60% False statements, the scenario, outcome coverage, 3 hints and public + hidden tests per
coding challenge and a "Spot the AI Mistake" fix-bug (docs/master-plan-v1.3-adaptation.md P5).

A course that is only planned has `"modules": []` and an `outline` (modules, lesson titles, planned
challenges): the seed writes its catalog row and metadata only, and it stays `draft` until its lessons
are written and moved into `modules`.

## Bản dịch

Bản dịch khóa học là file nội dung, đi vào DB qua cùng seed với tiếng Anh: `courses/<course>/course.<locale>.json`
(ví dụ `course.vi.json`; `<locale>` thuộc `SUPPORTED_LOCALES` trừ `en`). `course.local.json` không phải file dịch và bị bỏ qua.

```json
{
  "title": "…", "concept": "…", "description": "…",
  "modules": [{ "orderIndex": 1, "title": "…", "lessons": [{ "sanityId": "…", "title": "…" }] }]
}
```

- Trường nào thiếu thì không dịch trường đó (NULL, app dùng tiếng Anh). Tiêu đề bài học luôn dịch được qua `course.<locale>.json`; thân bài học dịch riêng (xem bên dưới).
- Module khớp theo `orderIndex`, bài học theo `sanityId` trong `course.json`; giá trị không tồn tại thì `build-seed.mjs` báo lỗi.
- `source_hash` được tính trong SQL (`sourceHashSql` trong `lib/localization/hash.utils.js`) từ các hàng tiếng Anh đang có trong DB lúc seed (course: title + concept + description; module/bài học: title). Kiểm tra "lỗi thời" ở admin tính lại bằng cùng hàm đó. Sửa tiếng Anh rồi chạy lại seed thì hash đổi, bản dịch cũ nhận ra là lỗi thời.
- Hàng `course_translations` mới có `status = 'draft'`; seed không bao giờ đổi `status` của hàng đã có. Bản dịch chỉ hiển thị khi `status = 'published'`.
- Khóa không có file dịch thì seed không đụng bảng dịch của khóa đó.
- Thân bài học dịch nằm ở `<lesson>/lesson.<locale>.mjs` (cùng chữ ký như `lesson.source.mjs`, không khai báo `_id`),
  build bằng `build-lesson.mjs <lesson> [--target payload] --locale <locale>` thành tài liệu CMS riêng có `_id` =
  `<sanityId>-<locale>` (`localizedLessonId`) và slug `<slug tiếng Anh>-<locale>` nếu file dịch không khai báo slug. Seed ghi id đó vào `lesson_translations.content_source` chỉ cho bài có
  file `lesson.<locale>.mjs`; bài không có file thì cột này không bị ghi.
  Bài có `lesson.<locale>.mjs` bắt buộc có mục tương ứng trong `course.<locale>.json` (có mục `sanityId`; thiếu `title` thì dùng tên tiếng Anh), nếu không `build-seed.mjs` báo lỗi.

- Tên danh mục dịch chung cho mọi khóa: `content/categories.<locale>.json` = `{ "<tên tiếng Anh>": { "name": "…", "description": "…" } }` (khóa là `category` trong `course.json`). Seed mỗi khóa chỉ ghi upsert `catalog.category_translations` cho đúng danh mục của khóa đó, giá trị lấy từ file nên nhiều khóa cùng danh mục ghi cùng giá trị; danh mục không có trong file thì không ghi gì. `description` hiện để trống (NULL) vì `catalog.category` chưa có mô tả tiếng Anh; giá trị NULL không ghi đè giá trị đã có (ví dụ do admin nhập). Riêng `name` thì file thắng: chạy lại seed sẽ ghi đè tên danh mục admin đã sửa, nên sửa tên trong file chứ không trong admin. Mục thiếu `name` làm `build-seed.mjs` báo lỗi.

- Thứ tự đưa bản dịch lên production (chủ dự án làm; agent không làm): (1) đẩy tài liệu dịch lên Sanity và xuất bản
  (`push-lesson.mjs <lesson> --env .env.production --publish`, hoặc `build-course.mjs <course> --push --publish`);
  (2) áp seed của khóa (`apply-seed.mjs db/seeds/<course>.sql --env .env.production --yes`, thử trên nhánh Neon trước);
  (3) xuất bản bản dịch khóa học trong admin. Làm ngược thứ tự thì trang học hiện thân bài tiếng Anh cho tới khi tài liệu dịch được xuất bản.

## Pipeline

```bash
node content/tools/build-course.mjs content/courses/<course>          # every lesson: verify, upload, build, then the seed
node content/tools/build-course.mjs content/courses/<course> --push   # also write the Sanity drafts
```

Media uploads in `build-course.mjs` use `--storage-env` (default `.env.local`), so they go to the local Payload CMS
(`assets.local.json`), while the default `build-lesson.mjs` target (Sanity) reads the production `assets.json`.
Production flow for a course with new or changed media:

```bash
node content/tools/upload-media.mjs content/courses/<course> --env .env.production   # Cloudinary: assets.json, course.json image
git add content/courses/<course>                                                      # commit assets.json and course.json
node content/tools/build-course.mjs content/courses/<course> --skip-uploads --push
```

Course cover: `node content/tools/upload-media.mjs content/courses/<course>` renders `cover.svg` to PNG
and uploads it: production (`APP_ENV` of `--env`) to Cloudinary (`codedev/courses/<course>/cover`),
setting `image` and `imageChecksum` in `course.json` (`update.image` for an `existing` course); anywhere else to
the local Payload CMS, writing the git-ignored `course.local.json`. Rebuild the seed afterwards; covers are 16:9, logos and other
shapes are shown whole (`lib/coverFit.js`).

V1.3 track courses: run `node content/tools/verify-course.mjs content/courses/<course>` first (no network).

Step by step, per lesson (`tools/`):

1. `build-pieces.mjs <lesson>`: writes `starter.<ext>` and `pieces.json` of piece-assembly challenges.
   `verify-challenges.mjs <lesson>`: starter fails, solution passes every test, variants fail (pieces: the
   generated files are current, base + pieces passes, each distractor in place of its piece fails).
2. `upload-media.mjs <lesson> [--env .env.production]`: Cloudinary (production) writes `assets.json`; local Payload writes `assets.local.json`.
3. `upload-storage.mjs <lesson> [--env .env.production]`: object storage, writes `storage-manifest.json`.
4. `build-lesson.mjs <lesson> [--target payload]`: writes `lesson.sanity.json` (or `lesson.payload.json` from `assets.local.json`).
5. `build-seed.mjs <course>`: writes `db/seeds/<course>.sql` (idempotent; also gives learners who
   enrolled earlier the history rows for new lessons).
6. `push-lesson.mjs <lesson> --env .env.production`: writes the Sanity draft; publish it in the Studio
   (`/studio`). It refuses an env file that is not production or staging. It writes every
   `lesson.sanity.<locale>.json` present as its own document too; `build-course.mjs` and `payload-sync.mjs`
   build and push those translated documents alongside the English ones. The project owner runs
   `push-lesson.mjs <lesson> --env .env.production --publish` (translated documents included); agents never do.
   Publish the translated lesson documents before publishing the course translation in admin: until they are
   published, the lesson page and starter download fall back to the English document.

Roadmaps: `content/roadmaps.json` (one roadmap per career role, ordered nodes, linked course public ids) ->
`node content/tools/build-roadmaps.mjs` -> `db/seeds/roadmaps.sql`. Apply it after the course seeds; draft courses
stay off roadmap pages until they are published.

Local development reads lesson bodies from the local Payload CMS only, production and staging from Sanity
only (docs/payload-cms.md): `npm run cms:up`, then `npm run cms:sync` loads every course, or
`build-course.mjs <course> --payload` one course.

Apply a seed: `node content/tools/apply-seed.mjs db/seeds/<course>.sql [--env .env.production --yes]` (non-local
targets need `--yes`). `build-course.mjs <course> --push --publish` writes published Sanity lesson documents (production; the env
file comes from `--push-env`, default `.env.production`).

Production: upload storage first (`build-course.mjs <course> --storage-only --storage-env .env.production`),
then apply `db/seeds/<course>.sql` (test it on a Neon branch first).

## Rules for challenges

- Languages and file extensions: `tools/languages.mjs` (javascript, python, c, cpp, java, go, rust, php,
  typescript, kotlin, csharp, plus the config languages dockerfile, nginx, yaml and hcl for Terraform). TypeScript is type-checked with `tsc --strict`; Kotlin can use kotlinx.coroutines;
  C# gets implicit usings (System, Collections.Generic, IO, Linq, Text, Threading.Tasks) and top-level statements.
  Every language except javascript is a `stdio` challenge that only runs in the code runner
  (`npm run services:up`, `CODE_RUNNER_URL`/`CODE_RUNNER_TOKEN` in `.env.local`; verify-challenges uses it too):
  - the starter reads one test case from stdin (a string as is, anything else as JSON) and prints the
    result; keep the small runner at the bottom of the file and let the learner write the function;
  - `expected` is the JSON value of stdout (text otherwise); line endings, trailing whitespace and JSON
    spacing are ignored (`lib/challenges/compare.js` `stdoutMatches`);
  - standard library only, no network, deterministic; Java uses `public class Main`; C is `-std=c23`,
    C++ `-std=c++23`, Rust edition 2024.
- Hints: `"hints": ["...", "...", "..."]` on a challenge, at most 3 (1 a guiding question, 2 where to look,
  3 a similar worked example), never the solution. They go to `challenge.challenge_hints` (server-only) and
  open one level at a time; opening level 3 before the first pass halves the challenge EXP. A challenge
  with `hints` ignores the hint argument of `challenge(id, hint)` in `lesson.source.mjs`.
- Question bank: `"displayCount": N` on a quiz shows each learner N of its questions (a fixed subset in a fixed
  shuffled order per learner, graded on that subset; migration `20261026_002`). Leave it out on scenario quizzes,
  whose statements follow the evidence in order. verify-course counts only the statements shown.
- Catalog direction (2026-11): a course applies a current framework or engine (Docker, Nginx, Kubernetes,
  CI, Postgres, Redis, Kafka, Next.js, ...) to a real production situation. New courses set
  `"template": "core-first"` in `course.json`: each lesson teaches only the core it uses (Situation, The core
  you need, Apply it in the project, Verify, Pitfalls), then its challenges (PROMPT_CONTEXT.md O2).
- Every lesson has 1-2 published challenges; `tools/verify-course.mjs` refuses 0 or more than 2 (a warning
  for `existing` courses). `"published": false` on a challenge keeps it in the files but out of the lesson
  (`is_published = false`); the two courses written before the limit use it for their extra challenges.
- Quiz evidence goes in a fenced block (```` ```sql ````, `text` for logs and tables) and identifiers in
  backticks: the quiz renders fences as code blocks (`lib/challenges/quizText.js`). Older plain-text
  evidence before `Statement:` still keeps its line breaks.
- Pieces (every coding challenge of a `core-first` course): the learner assembles the solution instead of
  typing it. Mark 3+ blocks of `solution.<ext>` with whole-line `// @piece <id>: <label>` ... `// @end`
  (`#` for python, dockerfile, nginx, yaml, hcl); `build-pieces.mjs` cuts them out, leaving one `// [ ] <label>`
  placeholder each, and writes `starter.<ext>` (the base) and `pieces.json`. Ids are kebab-case, labels are
  unique, 1-60 characters and say what belongs there without giving the code away; no nesting; a piece does
  not start or end with a blank line; a javascript entry function stays outside the pieces. Add 1-3
  distractors (`distractors/<id>.<ext>`, first line `@piece <real id>: <same label>`, then a common wrong
  version); at most 12 pieces in all. The list is shuffled per learner and never says which pieces are wrong.
  The learner puts the caret on a line and clicks a piece (a `[ ]` line is replaced; with no caret yet the
  piece goes to the start of the function body), or drags it onto a line on desktop, and
  ticks the ones used. Stored in `challenge.coding_configs.snippets` (migration `20261104_019`); the
  definition is cached 10 min. Older hand-written `coding.snippets` lists still work for existing courses.
- Fix-bug pieces (`type: "fix_bug"` with `bugs/`): the marked blocks of `solution.<ext>` are the fixes, and
  `bugs/<piece id>.<ext>` (same first line as a distractor) holds the faulty code of each block. The starter is
  then the faulty program itself, no `[ ]` lines: the learner finds the faulty lines, selects them and clicks
  (or drops) the fix, which replaces the whole selected lines. Every block needs its bug; distractors are
  plausible wrong fixes. Text outside the pieces is what the learner reads, so it describes the symptom, not
  the fix. verify-challenges also checks that each bug, left alone with every other block fixed, fails.
- verify-challenges rejects a distractor (or a "bug left") whose only failures are build errors, undefined
  names or timeouts: a wrong piece must be caught by what it does, or the compiler gives it away (for a "bug
  left" of dependent fix blocks this is only a note). A starter whose tests time out is rejected too.
- Config-file challenges: `coding.language` `dockerfile`, `nginx` or `yaml` (`starter.Dockerfile`,
  `starter.conf`, `starter.yml`). They run like javascript: the file text becomes the global `__source` and
  `harness.js` parses and simulates it (no entry function, no real Docker or Nginx).
- New courses: 1-2 challenges per lesson. Premium courses set `accessModel`, `offers` and usually
  `publishStatus: "draft"` in `course.json` (docs/course-catalog-plan.md).
- javascript (and config) challenges run in a Web Worker: no DOM, no Node-only APIs, no imports. The entry is the
  first function in `starter.js`; `harness.js` defines `async function __harness(input, ctx)`.
- Deterministic harnesses (fake clocks, injected timers), well under `timeLimitMs`.
- Never put quiz answers, test expectations or solutions in `lesson.source.mjs`.

AI-assisted authoring: paste `PROMPT_CONTEXT.md` (context pack, rules and output formats for these files) as
the context, then fill its request block.
