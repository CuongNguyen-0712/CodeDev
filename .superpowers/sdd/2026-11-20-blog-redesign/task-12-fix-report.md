# Task 12 fix report

## Changes
- readingToc.jsx: scroll listener moved to `document` with `{passive:true, capture:true}` (add and remove). Maths already used getBoundingClientRect, unchanged. Resize stays on window.
- blog.jsx: COLUMNS base is now `grid-cols-[minmax(0,1fr)]` (also fixes BlogSkeleton, same constant). postPage.jsx is flex-col below lg, so no change needed.
- postGridCard.jsx AuthorRow: avatar, then a column with the name and, below it, a text-xs line with read time and counts. Arrow stays right. sr-only units and live counts kept. Used by FeaturedPost too.
- readingToc.test.jsx: new test dispatching scroll on an inner element (h0); progress goes 41% -> 81%. No markup assertions in postGridCard/blogFeed tests broke.

## Tests
`npx vitest run __tests__/blog __tests__/i18n --exclude "**/*.integration.test.js"`: first run 449 passed, 1 failed (my new test had a wrong expected value, 100% vs 81%, jsdom innerHeight 768). Fixed; readingToc.test.jsx re-run 6/6 pass. Other 51 files passed. eslint on the 4 files: clean.

## Browser (port 3107)
- 375px: scrollWidth 375 (no overflow); search input (45-206) and sort select (215-359) on one row at y=226; cards span 16-359.
- 1024px: author links not truncated (scrollWidth == clientWidth, e.g. "blogqa_ae0098").
- Not verified in browser: ToC live progress on a post page (covered by unit test only); FeaturedPost visual at 1024.
