"use strict";
/**
 * Runs ONE test case of untrusted JavaScript. Started by server.mjs for every test as
 *
 *   node --frozen-intrinsics --permission --allow-fs-read=<this file> --max-old-space-size=<mb> runner.cjs
 *
 * with an empty environment. The Node permission model denies file system access (except
 * reading this file), child processes, worker threads, native addons and WASI.
 *
 * Protocol: the payload { code, harness, entry, input, nonce } arrives on stdin; the result is
 * written to fd 3 as `<nonce><json>\n`. The nonce only lives in this closure, so whatever user
 * code prints (or writes to fd 3 itself) cannot pass for the result.
 *
 * Same harness contract as the browser runner (lib/challenges/runner.js):
 *   async function __harness(input, ctx) { ...call the user's functions...; return output; }
 * Without a harness, the entry function is called with the input mapped onto its parameters.
 *
 * Grading integrity (L16): --frozen-intrinsics freezes the built-ins, the web APIs the harness uses are
 * frozen below, and the harness runs in its own scope with globals captured before user code runs.
 * User code and the harness still share one realm and exchange live objects (docs/sandbox.md).
 */
const fs = require("node:fs");
const { performance } = require("node:perf_hooks");
const { Script } = require("node:vm");

// Captured before user code runs: user code can replace globals (`globalThis.JSON = ...`), so the
// runner (below) and the harness (as parameters of its factory) only use these references.
const { JSON, Object, Function, Array, Promise, String, Error, Math, setTimeout } = globalThis;
// Rule: every ECMAScript global plus the Node web APIs a harness may use. A global missing here is
// still read live by the harness, so add it before a harness relies on it.
const HARNESS_GLOBALS = [
    "Object", "Function", "Array", "Number", "Boolean", "String", "Symbol", "BigInt", "Date", "Promise", "RegExp",
    "Error", "TypeError", "RangeError", "SyntaxError", "ReferenceError", "EvalError", "URIError", "AggregateError",
    "JSON", "Math", "Reflect", "Proxy", "Intl", "Map", "Set", "WeakMap", "WeakSet", "WeakRef", "FinalizationRegistry", "Iterator",
    "ArrayBuffer", "SharedArrayBuffer", "DataView", "Atomics", "Int8Array", "Uint8Array", "Uint8ClampedArray", "Int16Array",
    "Uint16Array", "Int32Array", "Uint32Array", "Float32Array", "Float64Array", "BigInt64Array", "BigUint64Array",
    "parseInt", "parseFloat", "isNaN", "isFinite", "encodeURI", "decodeURI", "encodeURIComponent", "decodeURIComponent",
    "setTimeout", "clearTimeout", "setInterval", "clearInterval", "setImmediate", "clearImmediate", "queueMicrotask",
    "structuredClone", "atob", "btoa", "Buffer", "URL", "URLSearchParams", "DOMException", "AbortController", "AbortSignal",
    "Event", "EventTarget", "TextEncoder", "TextDecoder", "ReadableStream", "WritableStream", "TransformStream",
];
const HARNESS_VALUES = HARNESS_GLOBALS.map((name) => globalThis[name]);
// Names the harness and the user code share: identifiers one side mentions that are neither globals at
// start-up nor keywords (the entry, `__source`, helpers such as `take` or a harness-provided `memo`).
const START_GLOBALS = new Set(Object.getOwnPropertyNames(globalThis));
const KEYWORDS = new Set(("await break case catch class const continue debugger default delete do else enum export extends " +
    "false finally for function if implements import in instanceof interface let new null package private protected " +
    "public return static super switch this throw true try typeof var void while with yield arguments eval").split(" "));
const identifiers = (source) => [...new Set(String(source || "").match(/[A-Za-z_$][\w$]*/g) || [])]
    .filter((name) => !KEYWORDS.has(name) && !START_GLOBALS.has(name) && !name.startsWith("__"));
const valuesOf = (names) => "[" + names.map((name) => "typeof " + name + " !== \"undefined\" ? " + name + " : undefined").join(", ") + "]";

// --frozen-intrinsics freezes the ECMAScript built-ins, not Node's web APIs: freeze the ones above.
// Their data properties become accessors first, so an instance can still get its own copy
// (`signal.addEventListener = wrapper`, as harnesses do) while the prototype itself stays fixed.
function freezeWithOverrides(target) {
    for (const key of Reflect.ownKeys(target)) {
        const desc = Object.getOwnPropertyDescriptor(target, key);
        if (!desc.configurable || !desc.writable) continue;
        const { value } = desc;
        Object.defineProperty(target, key, {
            enumerable: desc.enumerable,
            configurable: false,
            get() { return value; },
            set(next) {
                if (this === target) throw new TypeError("Cannot assign to read only property '" + String(key) + "'");
                Object.defineProperty(this, key, { value: next, writable: true, enumerable: true, configurable: true });
            },
        });
    }
    Object.freeze(target);
}
for (const value of HARNESS_VALUES) {
    if (typeof value !== "function" || Object.isFrozen(value)) continue;
    if (value.prototype) freezeWithOverrides(value.prototype);
    freezeWithOverrides(value);
}

const MAX_LOGS = 50;
const MAX_LOG_CHARS = 1000;
const MAX_OUTPUT_CHARS = 256 * 1024;

const writeFd = fs.writeSync;
const exit = process.exit.bind(process);

function format(value) {
    if (typeof value === "string") return value;
    try { return JSON.stringify(value); } catch { return String(value); }
}

function toJson(value) {
    if (value === undefined) return null;
    try { return JSON.parse(JSON.stringify(value)); } catch { return String(value); }
}

function paramNames(fn) {
    const source = Function.prototype.toString.call(fn);
    const match = source.match(/^[^(]*\(([^)]*)\)/) || source.match(/^\s*(?:async\s*)?([A-Za-z_$][\w$]*)\s*=>/);
    if (!match) return [];
    return match[1]
        .split(",")
        .map((part) => part.replace(/\/\*[\s\S]*?\*\//g, "").split("=")[0].trim())
        .filter((name) => /^[A-Za-z_$][\w$]*$/.test(name));
}

function mapArgs(fn, input) {
    if (Array.isArray(input)) return input;
    if (input === null || typeof input !== "object") return [input];
    const names = paramNames(fn);
    if (names.length > 0 && names.every((name) => Object.prototype.hasOwnProperty.call(input, name))) {
        return names.map((name) => input[name]);
    }
    return [input];
}

let payload;
try {
    payload = JSON.parse(fs.readFileSync(0, "utf8"));
} catch {
    exit(2);
}

const { code, harness, entry, input, nonce } = payload;
let reported = false;

function report(result) {
    if (reported) return;
    reported = true;
    let line = JSON.stringify(result);
    if (line.length > MAX_OUTPUT_CHARS) {
        line = JSON.stringify({ ok: false, error: "Output too large", logs: [], unhandled: [], timeMs: result.timeMs });
    }
    writeFd(3, nonce + line + "\n");
    exit(0);
}

const logs = [];
const unhandled = [];
const push = (level) => (...args) => {
    if (logs.length < MAX_LOGS) logs.push({ level, text: args.map(format).join(" ").slice(0, MAX_LOG_CHARS) });
};
globalThis.console = { log: push("log"), info: push("info"), warn: push("warn"), error: push("error"), debug: push("log") };

process.on("unhandledRejection", (reason) => {
    unhandled.push(reason && reason.message ? reason.message : String(reason));
});

const started = performance.now();
const elapsed = () => Math.round(performance.now() - started);
const failure = (error) => ({
    ok: false,
    error: (error && error.name ? error.name + ": " : "") + (error && error.message ? error.message : String(error)),
    logs,
    unhandled,
    timeMs: elapsed(),
});

process.on("uncaughtException", (error) => report(failure(error)));

// Nothing below may hand user code a way back to this module's scope.
delete payload.nonce;
process.mainModule = undefined;

// No environment (the OS may still add a few variables) and no way to signal other processes:
// same-uid processes could otherwise kill the runner server or other learners' runs.
for (const key of Object.keys(process.env)) delete process.env[key];
for (const name of ["kill", "_kill", "binding", "_linkedBinding", "dlopen", "_debugProcess", "abort"]) {
    try {
        Object.defineProperty(process, name, { value: undefined, writable: false, configurable: false });
    } catch { /* not present on this platform */ }
}

// The nonce is in this process's memory: nothing may read it back. --permission already denies the
// inspector and /proc/self/*; v8 heap snapshots, object queries, V8 flags (natives syntax) and the
// diagnostic report are removed here, on the module object and on its ESM namespace
// (import("node:v8")), then process.getBuiltinModule goes too.
const lockDown = (target, names) => {
    for (const name of names) {
        try {
            Object.defineProperty(target, name, { value: undefined, writable: false, configurable: false });
        } catch { /* already locked */ }
    }
};
lockDown(require("node:v8"), ["getHeapSnapshot", "writeHeapSnapshot", "queryObjects", "setFlagsFromString", "setHeapSnapshotNearHeapLimit"]);
require("node:module").syncBuiltinESMExports();
lockDown(process, ["report", "getBuiltinModule"]);

(async () => {
    try {
        // A top-level `return` in the user code would replace what its factory hands to the harness.
        // Compiled alone as a script, that is a SyntaxError ("Illegal return statement"); compiling
        // does not run anything.
        new Script(String(code));

        // The harness has its own scope. Every global it uses is a parameter bound to the value captured
        // above; it sees the user code only through the user bindings it names (filled in once the user
        // code has run) and `__source`. User code cannot reach the harness's bindings (`__harness`
        // included), so the per-run harness name of 2f910dae is no longer needed.
        const fromUser = identifiers(harness);
        if (entry && !fromUser.includes(entry)) fromUser.push(entry);
        const globals = HARNESS_GLOBALS.filter((name) => !fromUser.includes(name));
        const toUser = identifiers(code);
        let bindUser = () => {};
        let harnessFn = null;
        let shared = [];
        if (harness) {
            [bindUser, harnessFn, shared] = new Function(...globals,
                "var __source" + fromUser.map((name) => ", " + name).join("") + ";\n" +
                "return [function (__runnerValues) { [__source" + fromUser.map((name) => ", " + name).join("") + "] = __runnerValues; },\n" +
                "...(function () {\n" + String(harness) + "\n;\n" +
                "return [typeof __harness === \"function\" ? __harness : null, " + valuesOf(toUser) + "];\n})()];"
            )(...globals.map((name) => HARNESS_VALUES[HARNESS_GLOBALS.indexOf(name)]));
        }

        // The user code gets what the harness declares for it (e.g. `memo`), then hands over its bindings.
        // Only functions: the harness's data (expected cases, counters) stays private. They are parameters
        // of an outer function and the user code runs in an inner one, so its own top-level declarations
        // of the same names shadow them instead of failing as redeclarations.
        const isShared = (value) => typeof value === "function";
        const given = toUser.filter((_, i) => isShared(shared[i]));
        const fromUserValues = new Function(...given,
            "return (function () {\n" + code + "\n;\nreturn [typeof __source !== \"undefined\" ? __source : undefined, ..." + valuesOf(fromUser) + "];\n})();"
        )(...shared.filter(isShared));
        bindUser(fromUserValues);
        const exported = { entry: entry ? fromUserValues[1 + fromUser.indexOf(entry)] ?? null : null, harness: harnessFn };

        const ctx = {
            entry: exported.entry,
            mapArgs,
            callEntry: (value) => {
                if (typeof exported.entry !== "function") throw new Error("Entry function \"" + entry + "\" was not found");
                return exported.entry(...mapArgs(exported.entry, value));
            },
            sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
            unhandledRejections: () => unhandled.slice(),
        };

        const output = exported.harness ? await exported.harness(input, ctx) : await ctx.callEntry(input);

        // Let pending rejections surface before reporting (same as the browser runner).
        await new Promise((resolve) => setTimeout(resolve, 0));

        report({ ok: true, output: toJson(output), logs, unhandled, timeMs: elapsed() });
    } catch (error) {
        report(failure(error));
    }
})();
