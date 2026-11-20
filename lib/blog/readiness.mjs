import { extractHeadings, extractImageUrls } from "./text.mjs";

export const READINESS_CHECKS = [
    { id: "title", weight: 20 },
    { id: "tags", weight: 15 },
    { id: "image", weight: 15 },
    { id: "headings", weight: 20 },
    { id: "words", weight: 20 },
    { id: "codeLang", weight: 10 },
];

// Opening fences without a language. Lines inside a fence are skipped, so a closing ``` is not counted.
// shortcut: only ``` fences of any length are matched, not ~~~; upgrade if writers use tildes.
function bareFences(body) {
    let open = false;
    let bare = 0;
    for (const line of body.split("\n")) {
        const m = /^```(\S*)/.exec(line);
        if (!m) continue;
        if (!open && !m[1]) bare++;
        open = !open;
    }
    return bare;
}

/** How ready a post is to publish: weighted pass/fail checks, score 0-100. Linear in the body length. */
export function readiness({ title, tags, body, coverUrl }) {
    const len = (title ?? "").trim().length;
    const words = body.split(/\s+/).filter(Boolean).length;
    const bare = bareFences(body);
    const passed = {
        title: len >= 20 && len <= 100,
        tags: tags.length >= 1,
        image: Boolean(coverUrl) || extractImageUrls(body).length > 0,
        headings: extractHeadings(body).length >= 2,
        words: words >= 300,
        codeLang: bare === 0,
    };
    const checks = READINESS_CHECKS.map((c) => ({ ...c, passed: passed[c.id], ...(c.id === "codeLang" && bare ? { missing: bare } : {}) }));
    return { score: checks.reduce((sum, c) => sum + (c.passed ? c.weight : 0), 0), checks };
}
