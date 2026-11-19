#!/usr/bin/env node
/**
 * Lists hard-coded UI strings left in JSX, one `file:line: text` per string; exit 1 when any.
 *
 *   node scripts/i18n-scan.mjs <path…> [--exclude <path>]…
 *
 * Reported: JSX text starting with a letter; string values of placeholder, aria-label, title, alt
 * and label; string arguments of toast(...) / toast.*(...). Skipped: lines containing
 * `i18n-ignore`, and strings made only of untranslated names (ALLOWED) plus digits and punctuation.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { extname, relative, resolve } from "node:path";
import * as espree from "espree";

// Never translated (global constraints): brand, units, plan and rank names.
const ALLOWED = ["CodeDev", "EXP", "Premium", "Rookie", "Learner", "Practitioner", "Elite", "Master", "Legend"];
const ATTRIBUTES = new Set(["placeholder", "aria-label", "title", "alt", "label"]);
const EXTENSIONS = new Set([".js", ".jsx"]);
const allowed = new RegExp(`\\b(${ALLOWED.join("|")})\\b`, "g");

const args = process.argv.slice(2);
const roots = [];
const excludes = [];
for (let i = 0; i < args.length; i++) {
    if (args[i] === "--exclude") excludes.push(resolve(args[++i] ?? ""));
    else roots.push(resolve(args[i]));
}
if (roots.length === 0) {
    console.error("usage: node scripts/i18n-scan.mjs <path…> [--exclude <path>]…");
    process.exit(2);
}

const isExcluded = (path) => excludes.some((ex) => path === ex || path.startsWith(ex + "\\") || path.startsWith(ex + "/"));

function* files(path) {
    if (isExcluded(path)) return;
    if (statSync(path).isDirectory()) {
        for (const name of readdirSync(path)) {
            if (name !== "node_modules" && !name.startsWith(".")) yield* files(resolve(path, name));
        }
    } else if (EXTENSIONS.has(extname(path))) {
        yield path;
    }
}

const needsTranslation = (text) => /\p{L}/u.test(text.replace(allowed, ""));

const stringOf = (node) => {
    if (node?.type === "Literal" && typeof node.value === "string") return node.value;
    if (node?.type === "TemplateLiteral") return node.quasis.map((q) => q.value.cooked).join(" ");
    if (node?.type === "JSXExpressionContainer") return stringOf(node.expression);
    return null;
};

// Every hard-coded string in one parsed file, as [line, text].
function collect(ast) {
    const found = [];
    const add = (line, text) => {
        const clean = text.replace(/\s+/g, " ").trim();
        if (clean && needsTranslation(clean)) found.push([line, clean]);
    };
    const visit = (node) => {
        if (!node || typeof node.type !== "string") return;
        if (node.type === "JSXText") {
            const text = node.value.trim();
            if (/^\p{L}/u.test(text)) {
                // Report the line the words are on, not the line the node (leading whitespace) starts on.
                const leading = node.value.slice(0, node.value.indexOf(text)).split("\n").length - 1;
                add(node.loc.start.line + leading, text);
            }
        } else if (node.type === "JSXAttribute" && ATTRIBUTES.has(node.name.name)) {
            const text = stringOf(node.value);
            if (text !== null) add(node.loc.start.line, text);
        } else if (node.type === "CallExpression" && isToast(node.callee)) {
            for (const arg of node.arguments) {
                const text = stringOf(arg);
                if (text !== null) add(arg.loc.start.line, text);
            }
        }
        for (const key of Object.keys(node)) {
            if (key === "parent" || key === "loc" || key === "range") continue;
            const child = node[key];
            if (Array.isArray(child)) child.forEach(visit);
            else if (child && typeof child === "object") visit(child);
        }
    };
    visit(ast);
    return found.sort((a, b) => a[0] - b[0]);
}

const isToast = (callee) =>
    (callee.type === "Identifier" && callee.name === "toast")
    || (callee.type === "MemberExpression" && callee.object.type === "Identifier" && callee.object.name === "toast");

let count = 0;
let failed = false;
for (const root of roots) {
    for (const file of files(root)) {
        const source = readFileSync(file, "utf8");
        const name = relative(process.cwd(), file).replaceAll("\\", "/");
        let ast;
        try {
            ast = espree.parse(source, { ecmaVersion: "latest", sourceType: "module", loc: true, ecmaFeatures: { jsx: true } });
        } catch (error) {
            console.error(`${name}: parse error: ${error.message}`);
            failed = true;
            continue;
        }
        const lines = source.split(/\r?\n/);
        for (const [line, text] of collect(ast)) {
            if (lines[line - 1]?.includes("i18n-ignore")) continue;
            console.log(`${name}:${line}: ${text}`);
            count++;
        }
    }
}

process.exit(count > 0 || failed ? 1 : 0);
