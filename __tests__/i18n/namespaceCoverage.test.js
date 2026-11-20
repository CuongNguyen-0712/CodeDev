import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { ADMIN_NAMESPACES, ROOT_NAMESPACES } from "@/i18n/clientMessages";

// Static guard: every client module reachable from a route entry (page, layout, error, not-found,
// global-*) may only call useTranslations() on namespaces that the root document, the layouts above
// it or the page's own <PageMessages> ship to the browser. Plain regex parsing, not a full parser.
// shortcut: a <PageMessages> anywhere in a file is assumed to wrap that file's whole import graph.

const ROOT = process.cwd();
const APP = path.join(ROOT, "app");
const EXTS = ["", ".js", ".jsx", "/index.js", "/index.jsx"];
const ENTRY = /^(page|layout|error|not-found|global-[\w-]+)\.jsx?$/;

const cache = new Map();
const read = (file) => {
    if (!cache.has(file)) cache.set(file, fs.readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, ""));
    return cache.get(file);
};

function walk(dir) {
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) return full === path.join(APP, "studio") ? [] : walk(full);
        return ENTRY.test(entry.name) ? [full] : [];
    });
}

function resolve(from, spec) {
    let base;
    if (spec.startsWith("@/")) base = path.join(ROOT, spec.slice(2));
    else if (spec.startsWith(".")) base = path.resolve(path.dirname(from), spec);
    else return null;
    return EXTS.map((ext) => base + ext).find((file) => fs.existsSync(file) && fs.statSync(file).isFile()) ?? null;
}

const importCache = new Map();
const importsOf = (file, src) => {
    if (!importCache.has(file)) importCache.set(file, importsUncached(file, src));
    return importCache.get(file);
};
const importsUncached = (file, src) =>
    [...src.matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*)["']([^"']+)["']/g)].map((m) => resolve(file, m[1])).filter(Boolean);

// What a client module needs: per useTranslations call its namespace plus the literal keys of the
// t("...") calls on that translator (used when only a branch of the namespace is shipped).
// shortcut: a translator handed to another function is checked by its direct calls only.
function neededBy(src, client) {
    if (!client && !/^\s*["']use client["']/.test(src)) return [];
    const decls = [...src.matchAll(/(?:const|let)\s+(\w+)\s*=\s*useTranslations\(\s*(?:(["'`])([^"'`$]*)\2)?\s*\)/g)];
    return decls.map((m, i) => {
        // the same variable name is reused by several components in a file: scope to the text up to its next declaration
        const next = decls.slice(i + 1).find((d) => d[1] === m[1]);
        const scope = src.slice(m.index, next ? next.index : src.length);
        const call = new RegExp(String.raw`\b${m[1]}(?:\.\w+)?\(\s*["'` + "`" + String.raw`]([\w.-]+)`, "g");
        return { ns: m[3] ?? "", keys: [...scope.matchAll(call)].map((k) => k[1].replace(/\.$/, "")) };
    });
}

function pageMessagesOf(file) {
    const src = read(file);
    if (!src.includes("<PageMessages")) return [];
    const found = [...src.matchAll(/<PageMessages\s+namespaces=\{\[([^\]]*)\]\}/g)];
    if (found.length !== (src.match(/<PageMessages/g) || []).length) throw new Error(`${file}: <PageMessages> namespaces must be a literal array`);
    const names = found.flatMap((m) => [...m[1].matchAll(/["']([^"']+)["']/g)].map((x) => x[1]));
    // PageMessages merges shallowly, so a dotted entry would replace its namespace, not add to it
    if (names.some((n) => n.includes("."))) throw new Error(`${file}: <PageMessages> takes whole namespaces, not dotted paths`);
    return names;
}

const covers = (available, need) => available.some((a) => need === a || need.startsWith(`${a}.`));

function availableFor(entry) {
    const rel = path.relative(APP, entry).split(path.sep);
    if (rel[0] === "global-error.jsx") return [];
    if (rel[0] === "global-not-found.jsx") return ["errors"];
    const available = [...(rel[0] === "admin" ? ADMIN_NAMESPACES : ROOT_NAMESPACES)];
    // every layout from app/ down to the entry's own folder, plus the entry itself
    let dir = APP;
    for (const part of [".", ...rel.slice(0, -1)]) {
        dir = path.join(dir, part);
        const layout = ["layout.jsx", "layout.js"].map((n) => path.join(dir, n)).find(fs.existsSync);
        if (layout) available.push(...pageMessagesOf(layout));
    }
    available.push(...pageMessagesOf(entry));
    return available;
}

function missingFor(entry) {
    const available = availableFor(entry);
    const seen = new Set(); // keyed on file + client flag
    const missing = new Map();
    // a module imported by a client module is a client module too
    const visit = (file, inherited = false) => {
        const src = read(file);
        const client = inherited || /^\s*["']use client["']/.test(src);
        const id = `${file}|${client}`;
        if (seen.has(id)) return;
        seen.add(id);
        for (const { ns, keys } of neededBy(src, client)) {
            const full = keys.map((key) => (ns ? `${ns}.${key}` : key));
            const ok = ns ? covers(available, ns) || (full.length > 0 && full.every((p) => covers(available, p))) : full.every((p) => covers(available, p));
            if (!ok) missing.set(ns || full.join(","), path.relative(ROOT, file).replaceAll("\\", "/"));
        }
        importsOf(file, src).forEach((f) => visit(f, client));
    };
    visit(entry);
    return [...missing].map(([need, file]) => `${need} (${file})`);
}

describe("page namespace coverage", () => {
    const entries = walk(APP);

    it("finds the route entries", () => {
        expect(entries.length).toBeGreaterThan(50);
    });

    it.each(entries.map((e) => [path.relative(ROOT, e).replaceAll("\\", "/"), e]))("%s ships every namespace its client code uses", (_name, entry) => {
        expect(missingFor(entry)).toEqual([]);
    });
});
