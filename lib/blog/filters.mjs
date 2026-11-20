import { TAG_PATTERN } from "./tags.mjs";

const first = (value) => (Array.isArray(value) ? value[0] : value);

/** The feed's filters from URL search params; anything invalid falls back to its default. */
export function blogFilters(searchParams = {}) {
    const tag = first(searchParams.tag);
    const q = first(searchParams.q);
    const trimmed = typeof q === "string" ? q.trim() : "";
    return {
        tag: typeof tag === "string" && TAG_PATTERN.test(tag) ? tag : null,
        sort: first(searchParams.sort) === "top" ? "top" : "new",
        q: trimmed.length >= 2 && trimmed.length <= 100 ? trimmed : null,
    };
}

/** /blog with only the non-default filters, in the order q, tag, sort. */
export function blogHref({ tag, sort, q } = {}) {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (tag) params.set("tag", tag);
    if (sort === "top") params.set("sort", "top");
    const query = params.toString();
    return query ? `/blog?${query}` : "/blog";
}

/** An ILIKE pattern matching `q` literally anywhere. */
export const likePattern = (q) => `%${q.replace(/[\\%_]/g, "\\$&")}%`;
