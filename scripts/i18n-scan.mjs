#!/usr/bin/env node
/**
 * Lists hard-coded UI strings, one `file:line: text` per string; exit 1 when any.
 *
 *   node scripts/i18n-scan.mjs <path…> [--exclude <path>]… [--props]
 *
 * Reported:
 * - JSX text that holds a letter;
 * - string children: {"…"}, both branches of {a ? "…" : "…"}, the value of {a && "…"} / {a || "…"};
 * - string values (every branch) of the ATTRIBUTES below;
 * - string arguments of toast(...) / toast.*(...), and title / description in its options object;
 * - with --props, string values (every branch) of PROPS keys in any object literal.
 * Skipped: lines containing `i18n-ignore`, and strings made only of untranslated names (ALLOWED)
 * plus digits and punctuation.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { extname, relative, resolve } from "node:path";
import * as espree from "espree";

// Never translated (global constraints): brand, units, plan and rank names.
const ALLOWED = ["CodeDev", "EXP", "Premium", "Rookie", "Learner", "Practitioner", "Elite", "Master", "Legend"];
const ATTRIBUTES = new Set([
    "placeholder", "aria-label", "title", "alt", "label",
    "errorTitle", "hint", "message", "placeholderText", "noneLabel", "confirmLabel", "tooltip",
]);
const PROPS = new Set(["label", "title", "description", "message", "placeholder", "hint", "tooltip", "emptyText", "errorTitle"]);
const TOAST_OPTIONS = new Set(["title", "description"]);
const EXTENSIONS = new Set([".js", ".jsx"]);
const allowed = new RegExp(`\\b(${ALLOWED.join("|")})\\b`, "g");

const args = process.argv.slice(2);
const roots = [];
const excludes = [];
let props = false;
for (let i = 0; i < args.length; i++) {
    if (args[i] === "--exclude") excludes.push(resolve(args[++i] ?? ""));
    else if (args[i] === "--props") props = true;
    else roots.push(resolve(args[i]));
}
if (roots.length === 0) {
    console.error("usage: node scripts/i18n-scan.mjs <path…> [--exclude <path>]… [--props]");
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

// String nodes a value can render: literals, template text, and every branch of ?: / && / || / ??.
const strings = (node) => {
    if (!node) return [];
    if (node.type === "Literal") return typeof node.value === "string" ? [node] : [];
    if (node.type === "TemplateLiteral") return [node];
    if (node.type === "JSXExpressionContainer") return strings(node.expression);
    if (node.type === "ConditionalExpression") return [...strings(node.consequent), ...strings(node.alternate)];
    // The left side of && is only a condition.
    if (node.type === "LogicalExpression") return [...(node.operator === "&&" ? [] : strings(node.left)), ...strings(node.right)];
    return [];
};
const textOf = (node) => (node.type === "TemplateLiteral" ? node.quasis.map((q) => q.value.cooked).join(" ") : node.value);

const keyName = (property) =>
    property.type === "Property" && !property.computed ? (property.key.name ?? property.key.value) : undefined;

const isToast = (callee) =>
    (callee.type === "Identifier" && callee.name === "toast")
    || (callee.type === "MemberExpression" && callee.object.type === "Identifier" && callee.object.name === "toast");

// Every hard-coded string in one parsed file, as [line, text].
function collect(ast) {
    const found = [];
    const seen = new Set();
    const add = (line, text) => {
        const clean = text.replace(/\s+/g, " ").trim();
        if (clean && needsTranslation(clean)) found.push([line, clean]);
    };
    // A toast option can also match --props: report each string node once.
    const addAll = (nodes) => {
        for (const node of nodes) {
            if (seen.has(node)) continue;
            seen.add(node);
            add(node.loc.start.line, textOf(node));
        }
    };
    const visit = (node) => {
        if (!node || typeof node.type !== "string") return;
        if (node.type === "JSXText") {
            const text = node.value.trim();
            // Report the line the words are on, not the line the node (leading whitespace) starts on.
            const leading = node.value.slice(0, node.value.indexOf(text)).split("\n").length - 1;
            add(node.loc.start.line + leading, text);
        } else if (node.type === "JSXElement" || node.type === "JSXFragment") {
            for (const child of node.children) if (child.type === "JSXExpressionContainer") addAll(strings(child));
        } else if (node.type === "JSXAttribute" && ATTRIBUTES.has(node.name.name)) {
            addAll(strings(node.value));
        } else if (node.type === "CallExpression" && isToast(node.callee)) {
            for (const arg of node.arguments) {
                if (arg.type === "ObjectExpression") {
                    for (const property of arg.properties) if (TOAST_OPTIONS.has(keyName(property))) addAll(strings(property.value));
                } else {
                    addAll(strings(arg));
                }
            }
        } else if (props && node.type === "ObjectExpression") {
            for (const property of node.properties) if (PROPS.has(keyName(property))) addAll(strings(property.value));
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
