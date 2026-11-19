// Formatting shared by learner and admin screens. Relative times for "last active" and inbox
// items: whole units only, so 36 hours ago is "1 day ago", not a rounded-up "2 days ago".

const formatters = new Map();
const relativeFor = (locale) => {
    if (!formatters.has(locale)) formatters.set(locale, new Intl.RelativeTimeFormat(locale, { numeric: "auto" }));
    return formatters.get(locale);
};

const STEPS = [["year", 31536000], ["month", 2592000], ["week", 604800], ["day", 86400], ["hour", 3600], ["minute", 60]];

// `locale` is the displayed locale (callers pass useLocale()); admin screens stay English by default.
export function formatRelative(value, locale = "en", now = Date.now()) {
    if (!value) return "—";
    const seconds = Math.round((new Date(value).getTime() - now) / 1000);
    if (Number.isNaN(seconds)) return "—";
    const relative = relativeFor(locale);
    for (const [unit, size] of STEPS) {
        if (Math.abs(seconds) >= size) return relative.format(Math.trunc(seconds / size), unit);
    }
    // "now" in English would read as a bare word; the English phrase stays "just now" as before.
    return locale === "en" ? "just now" : relative.format(0, "second");
}
