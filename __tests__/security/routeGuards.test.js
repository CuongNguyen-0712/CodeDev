import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";

// Static check: every API route goes through the shared guards or is a reviewed exception.
// Accepted limit: checks match per file, not per export, and a comment containing `csrf: true` would satisfy the regex.
const API_DIR = join(process.cwd(), "app", "api");

// Route dirs (relative to app/api) that run their own protocol-level auth.
const ALLOWED_RAW = [
    "auth/[...nextauth]",
    "auth/link",
    "auth/link/confirm",
    "auth/link/email",
    "auth/logout", // own handler: must accept an expired session; assertSameOrigin + withAuthAudit
    "auth/refresh",
    "auth/status",
    "auth/verify-email",
    "health",
    "inngest",
    "internal/account-maintenance",
    "internal/exp-audit",
    "webhooks/payments/[provider]",
    "webhooks/sanity",
];

// Route dirs that export a write through apiRoute without `csrf: true`.
const ALLOWED_NO_CSRF = [
];

function routeFiles(dir) {
    return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
        const p = join(dir, e.name);
        if (e.isDirectory()) return routeFiles(p);
        return e.name === "route.js" ? [p] : [];
    });
}

const routes = routeFiles(API_DIR).map((file) => ({
    id: relative(API_DIR, join(file, "..")).split(sep).join("/"),
    src: readFileSync(file, "utf8"),
}));

describe("API route guards", () => {
    it("finds routes", () => {
        expect(routes.length).toBeGreaterThan(50);
    });

    it("every route uses apiRoute / requirePermission or is in ALLOWED_RAW", () => {
        const bad = routes.filter((r) => !/apiRoute\(|requirePermission\(/.test(r.src) && !ALLOWED_RAW.includes(r.id)).map((r) => r.id);
        expect(bad).toEqual([]);
    });

    it("ALLOWED_RAW has no stale entries", () => {
        const ids = routes.map((r) => r.id);
        expect(ALLOWED_RAW.filter((id) => !ids.includes(id))).toEqual([]);
    });

    it("ALLOWED_NO_CSRF has no stale entries", () => {
        const stale = ALLOWED_NO_CSRF.filter((id) => {
            const r = routes.find((x) => x.id === id);
            return !r || /csrf:\s*true/.test(r.src);
        });
        expect(stale).toEqual([]);
    });

    it("apiRoute writes set csrf: true or are in ALLOWED_NO_CSRF", () => {
        const bad = routes
            .filter((r) => /apiRoute\(/.test(r.src)
                && /export\s+(?:const|async function|function)\s+(?:POST|PUT|PATCH|DELETE)\b|export\s*\{[^}]*\b(?:POST|PUT|PATCH|DELETE)\b/.test(r.src)
                && !/csrf:\s*true/.test(r.src) && !ALLOWED_NO_CSRF.includes(r.id))
            .map((r) => r.id);
        expect(bad).toEqual([]);
    });
});
