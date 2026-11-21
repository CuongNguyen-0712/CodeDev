// Class strings and helpers shared by the blog's server and client components.
// No "use client" here: a server component must receive these as plain values.

// Action bar buttons (feed card and post page): 40px tall, 18px icons. No hover change: the bar reads
// as counts, not a toolbar, so it stays still under the pointer; keyboard focus keeps its ring.
export const BAR_BUTTON = "h-10 gap-1.5 px-2.5 text-muted-foreground hover:bg-transparent hover:text-muted-foreground dark:hover:bg-transparent [&_svg:not([class*='size-'])]:size-[1.125rem]";

// Like and Comment keep their width when the count goes from none to one.
export const BAR_COUNT_BUTTON = `${BAR_BUTTON} min-w-14 justify-start`;

// Post body, and the editor preview of it: 17px on a 40rem column, headings clear of the body size.
// The heading rules select by tag: in an arbitrary variant Tailwind reads `_` as a space, so `.lesson_h2` would not match.
// The body's first block starts flush: the header above already leaves its gap, and a heading's own
// top margin on top of it made 80px of empty space.
export const READING_PROSE = "text-[1.0625rem] leading-[1.75] [&_h2]:mt-10 [&_h2]:text-2xl [&_h3]:mt-8 [&_h3]:text-xl [&_h4]:text-lg [&>div>*:first-child]:mt-0";

// Group labels in the post page's rail and its contents list: one small-caps style for all of them.
export const RAIL_LABEL = "text-xs font-semibold tracking-wide text-muted-foreground uppercase";

// A post's topic badges on the post page: 28px drawn, with a 40px tap area that does not move the text around them.
export const TAG_BADGE = "relative h-7 overflow-visible px-2.5 after:absolute after:inset-x-0 after:-inset-y-2";

// UTC so the server and the browser print the same day; `locale` is the displayed one.
export const formatPostDate = (value, locale) =>
    new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" }).format(new Date(value));

// A scheduled time in the reader's own clock, short (hour, minute, day, month), through the locale.
export const formatScheduleTime = (value, locale) =>
    new Date(value).toLocaleString(locale, { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" });

// The editor's container, shared by its toolbar, page and skeleton so their left edges meet.
export const EDITOR_FRAME = "mx-auto w-full max-w-[96rem] px-4 sm:px-5 lg:px-6";
