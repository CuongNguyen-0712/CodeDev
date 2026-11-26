import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Learner code navigates through @/i18n/navigation so links, redirects and the router keep the
 * /vi prefix. Admin and studio are English-only and keep the plain Next.js imports.
 */
const ROOTS = ["app/[locale]", "components", "contexts", "hooks", "router"].map((dir) => path.resolve(dir));
const SKIP_DIR = path.resolve("components/admin");
// footer.jsx renders next/link with getPathname() hrefs on purpose (see the comment in that file).
const ALLOWED_LINK = new Set([path.resolve("components/ui/footer.jsx")]);
// signInLink.jsx reads the prefixed pathname on purpose: its server snapshot must equal window.location
// (with /vi) or hydration mismatches; __tests__/auth/signInLink.test.jsx pins that. useRouter/redirect stay banned.
const ALLOWED_RAW_PATHNAME = new Set([path.resolve("components/auth/signInLink.jsx")]);

function sourceFiles(dir) {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) return full === SKIP_DIR ? [] : sourceFiles(full);
        return /\.jsx?$/.test(entry.name) ? [full] : [];
    });
}

describe("learner navigation imports", () => {
    const files = ROOTS.flatMap(sourceFiles);

    it("finds the learner files", () => {
        expect(files.length).toBeGreaterThan(100);
    });

    it.each(files.map((file) => [path.relative(process.cwd(), file).replaceAll("\\", "/"), file]))("%s", (_name, file) => {
        const source = readFileSync(file, "utf8");
        if (!ALLOWED_LINK.has(file)) expect(source).not.toMatch(/import\s+Link\b[^;]*from\s+["']next\/link["']/);
        const banned = ALLOWED_RAW_PATHNAME.has(file) ? "useRouter|redirect" : "useRouter|usePathname|redirect";
        expect(source).not.toMatch(new RegExp(`import\\s*\\{[^}]*\\b(${banned})\\b[^}]*\\}\\s*from\\s+["']next\\/navigation["']`));
    });
});
