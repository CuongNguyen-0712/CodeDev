// The blog's fixed topics ("majors"), in display order; labels are in messages/*/blog.json under `majors`.
// Each class string is written out in full so Tailwind finds it. Red stays out: it means destructive.
// Contrast: -800 text on -100 and -300 text on -950 are well above 4.5:1 for every hue below.
export const MAJORS = [
    { slug: "frontend", badge: "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300", dot: "bg-sky-500" },
    { slug: "backend", badge: "bg-indigo-100 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-300", dot: "bg-indigo-500" },
    { slug: "mobile", badge: "bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-300", dot: "bg-violet-500" },
    { slug: "devops", badge: "bg-orange-100 text-orange-800 dark:bg-orange-950 dark:text-orange-300", dot: "bg-orange-500" },
    { slug: "cloud", badge: "bg-cyan-100 text-cyan-800 dark:bg-cyan-950 dark:text-cyan-300", dot: "bg-cyan-500" },
    { slug: "database", badge: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300", dot: "bg-amber-500" },
    { slug: "ai-ml", badge: "bg-fuchsia-100 text-fuchsia-800 dark:bg-fuchsia-950 dark:text-fuchsia-300", dot: "bg-fuchsia-500" },
    { slug: "data", badge: "bg-teal-100 text-teal-800 dark:bg-teal-950 dark:text-teal-300", dot: "bg-teal-500" },
    { slug: "security", badge: "bg-slate-100 text-slate-800 dark:bg-slate-950 dark:text-slate-300", dot: "bg-slate-500" },
    { slug: "testing", badge: "bg-lime-100 text-lime-800 dark:bg-lime-950 dark:text-lime-300", dot: "bg-lime-500" },
    { slug: "algorithms", badge: "bg-pink-100 text-pink-800 dark:bg-pink-950 dark:text-pink-300", dot: "bg-pink-500" },
    { slug: "career", badge: "bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-300", dot: "bg-green-500" },
];

export const MAJOR_SLUGS = MAJORS.map((major) => major.slug);

const BY_SLUG = new Map(MAJORS.map((major) => [major.slug, major]));

export const isMajor = (slug) => BY_SLUG.has(slug);

// A tag from before the migration (or bad data) falls back to the neutral look.
export const majorClass = (slug) => BY_SLUG.get(slug)?.badge ?? "bg-muted text-muted-foreground";
export const majorDot = (slug) => BY_SLUG.get(slug)?.dot ?? "bg-muted-foreground";

/** Every major in display order with its published post count ({ tag, posts } rows; other tags drop). */
export function majorTopics(rows) {
    const counts = new Map(rows.map((row) => [row.tag, row.posts]));
    return MAJOR_SLUGS.map((name) => ({ name, posts: counts.get(name) ?? 0 }));
}

/** The editor's picker: removes a selected major, or appends it while fewer than `max` are picked. */
export function toggleMajor(current, slug, max) {
    if (current.includes(slug)) return current.filter((item) => item !== slug);
    if (!isMajor(slug) || current.length >= max) return current;
    return [...current, slug];
}
