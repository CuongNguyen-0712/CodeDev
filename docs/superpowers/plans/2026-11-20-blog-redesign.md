# Blog Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rework `/blog`, `/blog/[slug]`, the post editor and `/blog/me` into a professional blog: a centred header, a filter rail, a featured post and a card grid; a post page with a sticky left rail; and a full-screen Markdown editor with a readiness score and a cover picker.

**Architecture:** Rework in place. The data layer gains five things: a stored cover image (`cover_asset_id`), sorting by likes (`sort=top`) with a 3-part cursor, a title/excerpt search (`q`), one featured post of the week, and the author's post count. UI components in `components/blog/` are rewritten. The editor routes move out of `(shell)` into a new `(focus)` route group. Pure logic (filters, readiness, Markdown actions, share links) lives in `lib/blog/*.mjs` with unit tests.

**Tech Stack:** Next.js 16 App Router (Cache Components), React 19, next-intl, TanStack Query, PostgreSQL (`pg`), react-markdown + remark-gfm, shadcn/ui, Tailwind v4, vitest.

**Spec:** `docs/superpowers/specs/2026-11-20-blog-redesign-design.md`. Read it with this plan. Mockups are under `.superpowers/brainstorm/1799-1795149959/content/`: `blog-index-v2.html`, `post-page-v2.html`, `editor-v2.html`.

## Global Constraints

- **Branch:** start from the branch the user names (the blog with next-intl lives on `feat/i18n-content`). Commit on a new branch `feat/blog-redesign`.
- **Caching:**
  - `/blog` and `/blog/[slug]` keep `'use cache'` with `cacheTag(cacheTags.blog / post)` (`lib/cachedData.js`).
  - Viewer data (liked, signed in) stays a client island.
  - Likes never revalidate the blog tag.
- **Freshness:** `sort=top` and the featured getter use `cacheLife({ stale: 60, revalidate: 120, expire: 3600 })`. Every other blog getter keeps its current lifetime.
- **Search:** `q` results are never cached and go to `blogService.listPublished` directly.
- **i18n:** every user-visible string lives in `messages/en/blog.json` and `messages/vi/blog.json`. `// i18n-ignore` is allowed only for non-UI tokens.
- **UI building blocks:**
  - theme tokens from `app/globals.css` (`primary-soft`, `primary-ink`, `primary-border`, `muted`, `accent`);
  - components from `components/shadcn/*`;
  - icons from `react-icons/lu`;
  - no new fonts and no new npm dependencies.
- **Server boundaries:** writes go through server actions (`actions/blog.actions.js`, `runAction`). Lists use keyset pagination (no OFFSET).
- **Images:**
  - Images come only from `mediaOrigins()`.
  - The cover must be one of the author's own live `storage.assets` rows with `purpose='blog'`.
  - Body images are capped at 20, as before; the cover does not count toward that cap.
- **Readiness score:** computed in the browser only. It never blocks submitting.
- **Viewports:** every page must work at 375px, at desktop width, and in light and dark themes.

## Review Focus

1. **Search text with `%`, `_` or `\`, or in mixed case** (e.g. `100%`, `snake_case`): it matches literally and case-insensitively; it never matches everything. Test in Task 2.
2. **`sort=top` paging when posts tie on `like_count` and `published_at`:** the id tiebreak means no post repeats or is skipped across pages. Test in Task 2.
3. **A malformed `?sort=`, `?q=` (1 char or 300 chars) or `?tag=` in the URL:** the page falls back to the defaults instead of throwing a 500. Test in Task 2 (`blogFilters`).
4. **A deleted cover asset, or a cover URL owned by another user:** a deleted asset falls back to the first body image; another user's URL is refused with 400. Test in Task 1.
5. **The hero image appears twice in the body, or its URL appears inside a code block:** only the first `<img>` is removed and code text is untouched. Test in Task 5.

---

### Task 0: UI checklist before any UI task

**Files:**
- Create: `docs/superpowers/plans/2026-11-20-blog-redesign.ui-checklist.md`

- [ ] **Step 1:** Run `ui-consistency:finding-patterns` for these pages:
  - `/blog`, `/blog/[slug]`, `/blog/new`, `/blog/edit/[id]`, `/blog/me`;
  - the reference full-screen page `app/[locale]/learning/[id]`.

  Save the checklist at the path above. It is handed to every UI task (Tasks 6–11).
- [ ] **Step 2:** Commit: `docs(blog): ui checklist for the redesign`.

### Task 1: Store and read the cover image

**Files:**
- Modify: `lib/validation/blog.js` (`postInputSchema`)
- Modify: `db/blog.db.js`: `insert`, `update`, `getOwn`, `listMine`, `listPublished`, `getPublishedBySlug`; add `setCover`
- Modify: `services/blog.service.js`: `write`, `publicPost`, `getOwn`, `listMine`
- Test: `__tests__/blog/blogService.integration.test.js`, `__tests__/blog/blogValidation.test.js`

**Interfaces:**
- Produces:
  - `postInputSchema.coverUrl: string(url, max 500) | null`, default `null`. `postPatchSchema` inherits it.
  - `blogDb.setCover(client, { postDbId, authorDbId, url: string|null }) -> Promise<boolean>`. It sets `cover_asset_id` to the author's live `purpose='blog'` asset with `external_url = url`, or to NULL when `url` is null. It returns false when a `url` was given but matched no asset.
  - `COVER` SQL fragment: `LEFT JOIN storage.assets ca ON ca.id = p.cover_asset_id AND ca.deleted_at IS NULL`, selecting `ca.external_url AS cover_url`.
  - `publicPost(row).cover = row.cover_url ?? coverImage(row.body, mediaOrigins())`.
  - `getOwn` returns `coverUrl: string|null`, the chosen cover only.
  - `listMine` items gain `cover: string|null` (chosen cover, else the first body image) and `tags: string[]`.

- [ ] **Step 1: Write the failing tests.** In `blogService.integration.test.js`, reuse the `storage.assets` insert helper from `it("links own blog assets")`.
  - `it("stores a chosen cover and reads it back")`: create with `coverUrl: img(7)`, an own asset that is not in the body.
    - `getOwn` returns `coverUrl === img(7)`.
    - The published read `cover === img(7)`.
    - `post_asset` contains that asset.
  - `it("refuses a cover owned by another user")`: `rejects.toMatchObject({ status: 400 })`.
  - `it("clears the cover with null and falls back to the first body image")`.
  - `it("falls back to the first body image when the cover asset is deleted")`: set `storage.assets.deleted_at = now()`; the published read `cover` is the body image.
  - `it("keeps the cover when the same image is removed from the body")`.
  - In `blogValidation.test.js`: `coverUrl` accepts null and a URL, rejects `"not a url"`, and defaults to `null` when absent.
- [ ] **Step 2:** Run `npx vitest run __tests__/blog/blogService.integration.test.js __tests__/blog/blogValidation.test.js`. Expected: the new tests fail.
- [ ] **Step 3: Implement.**
  - In `write()`, `linkImages` takes `urls = [...new Set([...bodyUrls, input.coverUrl].filter(Boolean))]`. `checkImages` still counts body images only.
  - Then call `blogDb.setCover`. If it returns false, throw `ApiError("Cover must be uploaded to CodeDev", 400)`.
  - Add `COVER` to `listPublished`, `getPublishedBySlug`, `getOwn` and `listMine`. `listMine` also selects `tags, body_md`.
- [ ] **Step 4:** Run the same command. Expected: PASS. Then run the whole folder with `npx vitest run __tests__/blog` and expect PASS.
- [ ] **Step 5:** Commit: `feat(blog): store and read a chosen cover image`.

### Task 2: Sort by likes, search, and URL filters

**Files:**
- Create: `lib/blog/filters.mjs`
- Modify: `lib/validation/blog.js` (`postListSchema`)
- Modify: `db/blog.db.js` (`listPublished`)
- Modify: `services/blog.service.js` (`listPublished`, top cursor helpers)
- Modify: `app/api/blog/posts/route.js`
- Modify: `lib/cachedData.js` (`getBlogPage`)
- Modify: `keys/blog.keys.js`, `queries/blog.query.js`, `clients/blog.client.js`
- Test: `__tests__/blog/blogFilters.test.js` (new), `__tests__/blog/blogService.integration.test.js`

**Interfaces:**
- Produces:
  - `blogFilters(searchParams: Record<string, string|string[]>) -> { tag: string|null, sort: "new"|"top", q: string|null }`. Anything invalid becomes `null` or `"new"`. `q` is trimmed and kept only at 2–100 chars.
  - `blogHref({ tag, sort, q }) -> string`. It returns `/blog` with only the non-default params, in the order `q`, `tag`, `sort`.
  - `likePattern(q: string) -> string`. It escapes `\`, `%` and `_`, then wraps the result in `%…%`.
  - `blogDb.listPublished({ tag, sort, q, cursor, limit })`:
    - `sort === "top"` orders by `p.like_count DESC, p.published_at DESC, p.public_id DESC`, with the cursor condition `(p.like_count, p.published_at, p.public_id) < ($c, $at, $id)`;
    - `q` adds `AND (p.title ILIKE $q OR p.excerpt ILIKE $q)` using `likePattern`.
  - `blogService.listPublished({ tag = null, sort = "new", q = null, cursor = null })`:
    - the `top` cursor is base64url JSON `[like_count, cursor_at, id]`, encoded and decoded like `services/adminBlog.service.js` `encodeReportedCursor`, except that the count may be `>= 0`;
    - rows add `like_count`, which is already in `PUBLIC_COLS`.
  - `postListSchema`: `{ tag?, sort: enum("new","top").default("new"), q?: string.trim().min(2).max(100), cursor? }`.
  - `getBlogPage(tag = null, sort = "new")` uses the short lifetime when `sort === "top"`.
  - `blogKeys.list({ tag, sort, q })` and `blogQueries.list({ tag, sort, q }, initialCursor)`.

- [ ] **Step 1: Write the failing tests.**
  - In `blogFilters.test.js`:
    - `blogFilters({ sort: "top", tag: "js", q: " react " })` → `{ tag: "js", sort: "top", q: "react" }`;
    - `blogFilters({ sort: "hot", tag: "Bad Tag!", q: "a" })` → `{ tag: null, sort: "new", q: null }`;
    - a 101-char `q` → `q: null`;
    - array params use the first value;
    - `blogHref({ tag: "js", sort: "new", q: null })` → `"/blog?tag=js"`;
    - `likePattern("100%_a\\")` → `"%100\\%\\_a\\\\%"`.
  - Integration:
    - `it("sorts by likes with a stable cursor across ties")`: 3 posts with equal `like_count` and `published_at` paged with `limit` 1. Set the values with SQL. Call `blogDb.listPublished` directly to page with a small limit. The 3 ids are distinct and the order is stable.
    - `it("searches title and excerpt literally")`: titles `"100% coverage"` and `"1000 coverage"`. `q: "100%"` returns only the first; `q: "COVERAGE"` returns both.
- [ ] **Step 2:** Run `npx vitest run __tests__/blog/blogFilters.test.js __tests__/blog/blogService.integration.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement** the interfaces above.
  - The API route passes `sort` and `q` through.
  - `blogClient.getList` sends only the params that are set.
  - Update the `getBlogPage(post.tags?.[0] ?? null)` call in `app/[locale]/(shell)/blog/[slug]/page.jsx` (the signature stays compatible).
- [ ] **Step 4:** Run the same command. Expected: PASS. Then `npx vitest run __tests__/blog` and expect PASS.
- [ ] **Step 5:** Commit: `feat(blog): sort by likes, title search and URL filters`.

### Task 3: Featured post of the week and author post count

**Files:**
- Modify: `db/blog.db.js`: add `featuredCandidates`; change `getPublishedBySlug`
- Modify: `services/blog.service.js`: add `getFeatured`; change `author()`
- Modify: `lib/cachedData.js`: add `getBlogFeatured`
- Test: `__tests__/blog/blogService.integration.test.js`

**Interfaces:**
- Produces:
  - `blogDb.featuredCandidates(limit = 5)`: published, not-deleted posts with `PUBLIC_COLS`, body and `COVER`.
    - `LEFT JOIN (SELECT post_id, count(*)::int AS likes FROM community.post_like WHERE created_at >= now() - interval '7 days' GROUP BY post_id) w`.
    - `ORDER BY COALESCE(w.likes, 0) DESC, p.published_at DESC, p.public_id DESC LIMIT $1`.
  - `blogService.getFeatured() -> publicPost | null`: the first candidate whose `publicPost(row).cover` is non-null. If none of the 5 candidates has a cover, it takes the first item with a cover from `listPublished({})` (newest first). If that also finds none, it returns null.
  - `getPublishedBySlug` adds `author_posts`: a count of the author's posts with `status='published' AND deleted_at IS NULL`. The post's `author` gains `posts: number`.
  - `getBlogFeatured()`: `'use cache'`, `cacheTag(cacheTags.blog)`, the short lifetime.

- [ ] **Step 1: Write the failing tests.**
  - `it("features the most liked post of the week that has an image")`:
    - an imageless post with 3 likes this week;
    - an image post with 1 like this week;
    - an image post with 5 likes dated 8 days ago (set `post_like.created_at` with SQL);
    - expect the second post.
  - `it("falls back to the newest post with an image and returns null without one")`.
  - `it("counts only the author's published posts")`: one published, one draft, one hidden → `author.posts === 1`.
- [ ] **Step 2:** Run `npx vitest run __tests__/blog/blogService.integration.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement** the interfaces above.
- [ ] **Step 4:** Run `npx vitest run __tests__/blog`. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(blog): featured post of the week and author post count`.

### Task 4: Readiness score and new Markdown actions (pure)

**Files:**
- Create: `lib/blog/readiness.mjs`
- Modify: `lib/blog/markdownInsert.mjs`
- Test: `__tests__/blog/readiness.test.js` (new), `__tests__/blog/markdownInsert.test.js`

**Interfaces:**
- Produces:
  - `READINESS_CHECKS = [{ id: "title", weight: 20 }, { id: "tags", weight: 15 }, { id: "image", weight: 15 }, { id: "headings", weight: 20 }, { id: "words", weight: 20 }, { id: "codeLang", weight: 10 }]`.
  - `readiness({ title, tags, body, coverUrl }) -> { score: number, checks: Array<{ id, weight, passed: boolean, missing?: number }> }`. The checks pass when:
    - **title:** trimmed length is 20–100;
    - **tags:** there is at least 1 tag;
    - **image:** `coverUrl` is set or `extractImageUrls(body).length > 0`;
    - **headings:** `extractHeadings(body).length >= 2`;
    - **words:** the body has at least 300 words, split the same way as `readingMinutes`;
    - **codeLang:** every opening fence (`/^```(\S*)/m`) has a language. `missing` is the number of bare fences; a body without fences passes.
  - `MARKDOWN_ACTIONS` gains:
    - `italic`: wraps in `_`, placeholder `"italic text"`;
    - `olist`: prefixes lines with `1. `, `2. `, …;
    - `quote`: prefixes lines with `> `;
    - `paragraph`: strips `^#{1,6}\s+`.

- [ ] **Step 1: Write the failing tests.**
  - `readiness`:
    - an empty input scores 10: only `codeLang` passes;
    - a full post scores 100: a 25-char title, 1 tag, a cover, 2 `##` headings, 300 words, and ```` ```js ````;
    - ```` ``` ```` without a language gives `codeLang.passed === false` and `missing === 1`;
    - a 19-char title fails and a 101-char title fails.
  - `markdownInsert`, using the `run()` helper:
    - `run("italic", "a |w| b") === "a _|w|_ b"`;
    - `run("olist", "|x\ny|") === "1. x\n2. y||"`;
    - `run("quote", "|x|") === "> x||"`;
    - `run("paragraph", "## |T|") === "T||"`.
- [ ] **Step 2:** Run `npx vitest run __tests__/blog/readiness.test.js __tests__/blog/markdownInsert.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement.** `olist`, `quote` and `paragraph` use the existing `prefixLines`; `italic` uses `wrap`.
- [ ] **Step 4:** Run the same command. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(blog): readiness score and italic, numbered list, quote, paragraph actions`.

### Task 5: Markdown skips the hero image once

**Files:**
- Modify: `components/blog/markdown.jsx`
- Test: `__tests__/blog/markdown.test.jsx`

**Interfaces:**
- Produces: `BlogMarkdown({ body, origins, className, skipImage?: string|null })`. A rehype plugin removes the first `img` element whose `src === skipImage`. If its parent `p` is left with only whitespace, the plugin removes that `p` too.

- [ ] **Step 1: Write the failing tests.**
  - `it("drops only the first copy of the hero image")`: the body has the same URL twice; the render has exactly one `img` with that src.
  - `it("leaves a code block that contains the URL untouched")`.
  - `it("leaves no empty paragraph behind")`.
- [ ] **Step 2:** Run `npx vitest run __tests__/blog/markdown.test.jsx`. Expected: FAIL.
- [ ] **Step 3: Implement** the plugin inside `markdown.jsx`, next to `rehypeHeadingIds`. It runs only when `skipImage` is set.
- [ ] **Step 4:** Run the same command. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(blog): markdown can skip the hero image`.

### Task 6: Shared cover, grid card and featured card

**Files:**
- Create: `components/blog/postCover.jsx`, `components/blog/postGridCard.jsx`, `components/blog/featuredPost.jsx`
- Modify: `messages/en/blog.json`, `messages/vi/blog.json` (`feed.featured`, `feed.readTime`)
- Test: `__tests__/blog/postGridCard.test.jsx` (new)

**Interfaces:**
- Consumes: `post.cover` and `post.tags` (Task 1); `blogQueries.feedState(pageIds)` for live counts, as `PostCard` uses it today.
- Produces:
  - `PostCover({ post, className, priority = false, sizes })`:
    - with a cover: a 16:9 `object-cover` image built like the image `PostCard` renders today, with a large radius;
    - without a cover: a 16:9 tile with `bg-primary-soft`, centred `font-bold text-primary-ink` text of `post.tags?.[0] ?? "CodeDev"`, and `aria-hidden`.
  - `PostGridCard({ post, pageIds })`:
    - cover, then the first-topic chip (link `blogHref({ tag })`), a title with `line-clamp-2` and a stretched link, and an excerpt with `line-clamp-2`;
    - a bottom row with the avatar, author name, read time · ♥ · 💬 (live counts) and `LuArrowUpRight` (`aria-hidden`);
    - no card frame and no action bar.
  - `FeaturedPost({ post, pageIds })`: image on the left and text on the right from `md`, stacked below `md`. It shows the chip `t("feed.featured")`, a larger title, the excerpt and the author row with likes.

- [ ] **Step 1: Write the failing tests.**
  - A card without a cover renders the topic tile text `"javascript"` and no `img`.
  - A card with a cover renders an `img` with that src.
  - The title link points to `/blog/<slug>`.
  - The chip links to `/blog?tag=javascript`.
- [ ] **Step 2:** Run `npx vitest run __tests__/blog/postGridCard.test.jsx`. Expected: FAIL.
- [ ] **Step 3: Implement** following the UI checklist and the `blog-index-v2.html` mockup.
- [ ] **Step 4:** Run the same command. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(blog): grid card, featured card and topic tile cover`.

### Task 7: `/blog` page

**Files:**
- Modify: `app/[locale]/(shell)/blog/page.jsx`, `components/blog/blog.jsx`, `components/blog/loadMore.jsx`
- Create: `components/blog/blogFilters.jsx` (client)
- Modify: `messages/*/blog.json` (`feed.*`: eyebrow, heading, search, searchPlaceholder, clearSearch, sort, sortNew, sortTop, byTopic, allTopics, results, noResults)
- Test: `__tests__/blog/feedActions.test.jsx` (update), `__tests__/blog/blogFeed.test.jsx` (new)

**Interfaces:**
- Consumes:
  - `blogFilters` and `blogHref` (Task 2);
  - `getBlogPage(tag, sort)`, `getBlogTopics()` and `getBlogFeatured()` (Tasks 2–3);
  - `blogService.listPublished({ tag, sort, q })` when `q` is set;
  - `PostGridCard` and `FeaturedPost` (Task 6).
- Produces:
  - `Blog({ initial, filters, topics, featured })`.
  - `LoadMore({ filters, initialCursor, excludeIds: string[] })`. It skips ids already shown (first page and featured) and ids repeated across pages.

- [ ] **Step 1: Write the failing tests** (render `Blog` with fixtures):
  - with `featured` and no filters, the featured post shows once and is excluded from the grid;
  - with `filters.q = "react"`, it shows the results line and no featured post;
  - with an empty `items` array and `q` set, it shows the no-results Empty with a clear link to `blogHref({ tag, sort })`;
  - the active topic link has `aria-current="page"`;
  - the sort control shows "Nhiều tym"/"Most liked" when `sort === "top"`.
- [ ] **Step 2:** Run `npx vitest run __tests__/blog/blogFeed.test.jsx`. Expected: FAIL.
- [ ] **Step 3: Implement** following the spec §1, the checklist and `blog-index-v2.html`.
  - **Page:** reads `searchParams` through `blogFilters` inside Suspense. With `q` it calls the service (uncached); otherwise it calls the cached getters. `getBlogFeatured()` is only called on page 1 with no `q` and no `tag`.
  - **Header:** centred. The write button is wrapped in `SignedIn`; keep the mobile Write and My posts links.
  - **Filter rail:** sticky from `lg`. Search is a GET form that keeps `tag` and `sort`; the sort `Select` navigates with `router.push(blogHref(...))`; the topic list has a left rule. Below `lg` the topics become horizontal scrolling pills.
  - **Grid:** 1 column, 2 from `md`.
  - **Skeleton:** `BlogSkeleton` takes the new shape.
- [ ] **Step 4:** Run `npx vitest run __tests__/blog`. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(blog): grid feed with filter rail, search and featured post`.

### Task 8: Post page with sticky left rail

**Files:**
- Modify: `components/blog/postPage.jsx`, `components/blog/sharePostButton.jsx`, `app/[locale]/(shell)/blog/[slug]/page.jsx`
- Create: `components/blog/readingToc.jsx` (client), `lib/blog/shareLinks.mjs`
- Modify: `messages/*/blog.json` (`page.*`: author, posts, published, toc, share, copyLink, tags)
- Test: `__tests__/blog/shareLinks.test.js` (new), `__tests__/blog/readingToc.test.jsx` (new)

**Interfaces:**
- Consumes:
  - `post.cover` and `post.author.posts` (Tasks 1, 3);
  - `BlogMarkdown skipImage` (Task 5);
  - `PostGridCard` (Task 6) for related posts, at most 2.
- Produces:
  - `shareLinks(url: string, title: string) -> { x, facebook, linkedin }`. These are public share URLs built with `encodeURIComponent`:
    - `https://twitter.com/intent/tweet?url=&text=`;
    - `https://www.facebook.com/sharer/sharer.php?u=`;
    - `https://www.linkedin.com/sharing/share-offsite/?url=`.
  - `ReadingToc({ headings, variant: "rail" | "collapsible" })`:
    - shows a percentage and a bar based on scroll position inside `[data-post-body]`;
    - the active heading gets `aria-current="true"`;
    - it renders nothing below 2 headings;
    - under `prefers-reduced-motion` the bar has no transition.

- [ ] **Step 1: Write the failing tests.**
  - `shareLinks("https://x.dev/blog/a b", "T&C")` encodes both values.
  - `ReadingToc` with 1 heading renders null.
  - With 2 headings it renders 2 links and the `"0%"` text.
- [ ] **Step 2:** Run `npx vitest run __tests__/blog/shareLinks.test.js __tests__/blog/readingToc.test.jsx`. Expected: FAIL.
- [ ] **Step 3: Implement** following the spec §2, the checklist and `post-page-v2.html`.
  - **Header:** left-aligned (chip, h1, excerpt).
  - **From `lg`:** a grid of about `15rem` + up to `40rem`. The rail is sticky and holds author (with posts), date and read time, `ReadingToc variant="rail"`, Share (copy/`navigator.share` and the three links in a new tab, `rel="noopener noreferrer"`) and tags.
  - **Right column:** the cover (`priority`, 16:9), then the body with `skipImage={post.cover}` and `data-post-body`.
  - **End bar:** like and comment on the left, Report on the right. Remove the author card.
  - **Below `lg`:** a meta line, then the cover, then `ReadingToc variant="collapsible"` (a `<details>`), then the body. Share and tags move to the end bar.
  - **Related posts:** `RELATED = 2`.
- [ ] **Step 4:** Run `npx vitest run __tests__/blog`. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(blog): post page with sticky rail, reading progress and share links`.

### Task 9: Full-screen editor shell (routes, top bar, toolbar, page)

**Files:**
- Move:
  - `app/[locale]/(shell)/blog/new/page.jsx` → `app/[locale]/(focus)/blog/new/page.jsx`
  - `app/[locale]/(shell)/blog/edit/[id]/page.jsx` → `app/[locale]/(focus)/blog/edit/[id]/page.jsx`
- Create:
  - `app/[locale]/(focus)/blog/layout.jsx`: `PageMessages namespaces={["blog"]}` around `DefaultLayout enter={false}`, as `app/[locale]/learning/[id]/page.jsx` uses it;
  - `components/blog/editorTopBar.jsx`, `components/blog/editorToolbar.jsx`.
- Modify: `components/blog/postEditor.jsx`; `messages/*/blog.json` (`editor.*`: newPost, savedAt, close, leaveTitle, leaveBody, blockType, paragraph, heading2–4, italic, olist, quote, togglePanel)
- Test: `__tests__/blog/postEditorShell.test.jsx` (new), `__tests__/blog/postEditorRewards.test.jsx` (update)

**Interfaces:**
- Consumes: the `italic`, `olist`, `quote` and `paragraph` actions (Task 4).
- Produces:
  - `EditorTopBar({ title, status, savedAt, primaryLabel, onPrimary, onSaveDraft, busy, dirty })`. ✕ links to `/blog/me`; when `dirty` it opens `ConfirmDialog` first.
  - `EditorToolbar({ onAction(action), onImage(), tab, onTabChange, panelOpen, onTogglePanel, score })`. The block-type `Select` maps to `paragraph`/`h2`/`h3`/`h4`.
  - `postEditor.jsx` keeps the form state and adds `dirty` (state differs from the loaded post) and `savedAt` (the time of the last successful save).
  - A `beforeunload` handler is active only while `dirty`.

- [ ] **Step 1: Write the failing tests.**
  - The ✕ with `dirty` shows the leave dialog; without `dirty` it navigates.
  - After a successful save `dirty` is false and no dialog shows.
  - Choosing "Heading 2" in the block select turns the current line into `## …`.
  - "No app header or sidebar" is checked in the browser in Task 12, not in a unit test.
- [ ] **Step 2:** Run `npx vitest run __tests__/blog/postEditorShell.test.jsx`. Expected: FAIL.
- [ ] **Step 3: Implement** following the spec §3, the checklist and `editor-v2.html`.
  - **Top bar and toolbar:** both sticky. Below `sm`, Lưu nháp moves into a `⋯` `DropdownMenu`. The toolbar scrolls horizontally below `md`.
  - **Page:** a light `bg-muted/40` background, a centred `max-w-[40rem]`, a borderless title, and a borderless auto-growing textarea. The footer line shows shortcuts, words and minutes.
  - **Preview:** uses `READING_PROSE` in the same column.
  - Remove the sticky bottom bar.
  - **Check:** confirm that `[locale]/layout.jsx` provides the QueryClient and session providers outside `(shell)`; the learning page relies on them.
- [ ] **Step 4:** Run `npx vitest run __tests__/blog`, then `npm run build`. The build proves that `(shell)/blog/*` and `(focus)/blog/*` do not collide. Expected: PASS and the build succeeds.
- [ ] **Step 5:** Commit: `feat(blog): full-screen editor with top bar and toolbar`.

### Task 10: Editor side panel (readiness, tags, cover picker)

**Files:**
- Create: `components/blog/editorPanel.jsx`, `components/blog/readinessCard.jsx`, `components/blog/coverPicker.jsx`
- Modify: `components/blog/postEditor.jsx` (adds `coverUrl` state, sent on every save); `messages/*/blog.json` (`editor.readiness.*` per check id, `editor.cover.*`, `editor.check`)
- Test: `__tests__/blog/editorPanel.test.jsx` (new)

**Interfaces:**
- Consumes:
  - `readiness()` (Task 4);
  - `getOwn.coverUrl` and the `coverUrl` field of the actions (Task 1);
  - `useUploadBlogImage` (existing);
  - `extractImageUrls` (existing).
- Produces:
  - `ReadinessCard({ result, onFix(id) })`: an SVG semicircle gauge with `role="img"` and `aria-label` giving the score, and one row per check (✓ or ○). Clicking a failed row calls `onFix(id)`, which focuses the title, tag or cover control.
  - `CoverPicker({ value, bodyImages, onChange, onUpload })`: a preview, a thumbnail grid of the body images, Upload and Remove.
  - `EditorPanel(...)`: inline and sticky from `lg`, about `16rem` wide. Below `lg` it is a `Sheet` opened by the toolbar button "Kiểm tra ({score})". The open/closed state is stored in `localStorage` under `blog.editor.panel`, with every access inside try/catch.

- [ ] **Step 1: Write the failing tests.**
  - The gauge `aria-label` contains the score.
  - Clicking the failed "title" row focuses `#post-title`.
  - Picking a body image calls `onChange(url)`; Remove calls `onChange(null)`.
  - The save payload includes `coverUrl`: mock `updatePostAction` and assert its argument.
- [ ] **Step 2:** Run `npx vitest run __tests__/blog/editorPanel.test.jsx`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - Notices for appeal, rejected and hidden sit at the top of the panel.
  - The Tag input moves from the old form into the panel unchanged.
  - The editor skeleton matches the full-screen layout.
- [ ] **Step 4:** Run `npx vitest run __tests__/blog`. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(blog): editor panel with readiness score and cover picker`.

### Task 11: `/blog/me` rows

**Files:**
- Modify: `components/blog/myPosts.jsx`
- Test: `__tests__/blog/myPosts.test.jsx` (new)

**Interfaces:**
- Consumes: `listMine` items with `cover` and `tags` (Task 1); `PostCover` (Task 6).
- Produces: each row has a `PostCover` thumbnail on the left (about `6rem`, 16:9), then the title, the meta line (status badge, updated, ♥, 💬), and below the title the reason, deletion date or appeal. The actions sit at the end. `Empty`, `ErrorReload` and `ConfirmDialog` stay.

- [ ] **Step 1: Write the failing test.** A row without a cover shows the topic tile; a row with a cover shows the `img`.
- [ ] **Step 2:** Run `npx vitest run __tests__/blog/myPosts.test.jsx`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run `npx vitest run __tests__/blog`. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(blog): my posts rows with cover thumbnails`.

### Task 12: Clean-up and verification

**Files:**
- Delete `components/blog/postCard.jsx` once nothing imports its default export. First move `AuthorAvatar` into `components/blog/shared.js`, or keep it, depending on the remaining importers.
- Drop the unused message keys from both locales.

- [ ] **Step 1:** Run `npm test`. Expected: all suites pass. The memory note says the full suite takes 5–10 minutes on local PG, so run it in the background.
- [ ] **Step 2:** Run `npm run build`. Expected: success, with `/blog` and `/blog/[slug]` still prerendered (shown as partial prerender in the route table).
- [ ] **Step 3:** Browser check:
  - pages: `/blog` (sort, tag, `q`, posts with and without images), a post with and without a cover, the editor (pick a cover, remove it, leave with unsaved changes), and `/blog/me`;
  - at 375px and at desktop width, in light and dark themes.
- [ ] **Step 4:** Run `ui-consistency:verifying` against the Task 0 checklist and fix what it reports.
- [ ] **Step 5:** Commit: `chore(blog): remove old feed card and unused strings`.
