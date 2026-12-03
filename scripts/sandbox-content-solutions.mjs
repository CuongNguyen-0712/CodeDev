#!/usr/bin/env node
/**
 * Runs the reference solution of every content challenge that has a harness.js (javascript and
 * config languages) through sandbox/runner.cjs, one Node process per test exactly as
 * sandbox/server.mjs starts it, and reports which challenges pass all their tests.
 *
 *   node scripts/sandbox-content-solutions.mjs [--out result.json] [--only <publicId regex>]
 *
 * Use it before and after a runner.cjs change: the two PASS/FAIL lists must be identical.
 * Exit code 1 when a solution fails.
 */
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { deepEqual, toJsonValue } from "../lib/challenges/compare.js";
import { detectEntryName } from "../lib/challenges/entry.js";
import { isConfigLanguage, toRunnableCode } from "../lib/challenges/languages.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const RUNNER = path.join(root, "sandbox", "runner.cjs");
const arg = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : null; };
const only = arg("--only") ? new RegExp(arg("--only")) : null;

function runTest({ code, harness, entry, input, timeLimitMs, memoryLimitMb }) {
    return new Promise((resolve) => {
        const nonce = randomBytes(24).toString("hex");
        const child = spawn(process.execPath, [
            "--frozen-intrinsics", "--permission", `--allow-fs-read=${RUNNER}`, `--max-old-space-size=${memoryLimitMb}`,
            "--max-semi-space-size=4", "--stack-size=984", "--disable-proto=delete", RUNNER,
        ], { env: {}, stdio: ["pipe", "ignore", "pipe", "pipe"], windowsHide: true });
        let fd3 = "";
        let stderr = "";
        const timer = setTimeout(() => child.kill("SIGKILL"), timeLimitMs + 1000);
        child.stdio[3].on("data", (c) => { fd3 += c; });
        child.stderr.on("data", (c) => { if (stderr.length < 2000) stderr += c; });
        child.on("close", () => {
            clearTimeout(timer);
            const line = fd3.split("\n").find((l) => l.startsWith(nonce));
            try { resolve(JSON.parse(line.slice(nonce.length))); } catch { resolve({ ok: false, error: `no result: ${stderr.slice(0, 300)}` }); }
        });
        child.stdin.on("error", () => {});
        child.stdin.end(JSON.stringify({ code, harness, entry, input, nonce }));
    });
}

function challenges() {
    const found = [];
    const walk = (dir) => {
        for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
            const p = path.join(dir, e.name);
            if (e.isDirectory()) walk(p);
            else if (e.name === "challenges.json") {
                for (const c of JSON.parse(fs.readFileSync(p, "utf8")).challenges || []) {
                    const dir = path.join(path.dirname(p), "challenges", c.publicId);
                    if (fs.existsSync(path.join(dir, "harness.js")) && (!only || only.test(c.publicId))) found.push({ c, dir });
                }
            }
        }
    };
    walk(path.join(root, "content"));
    return found.sort((a, b) => a.c.publicId.localeCompare(b.c.publicId));
}

async function check({ c, dir }) {
    const files = fs.readdirSync(dir);
    const read = (prefix) => { const f = files.find((n) => n.startsWith(`${prefix}.`)); return f ? fs.readFileSync(path.join(dir, f), "utf8") : null; };
    const language = c.coding?.language || "javascript";
    const solution = read("solution");
    if (solution === null) return { id: c.publicId, status: "FAIL", note: "no solution file" };
    const job = {
        code: toRunnableCode(language, solution),
        harness: fs.readFileSync(path.join(dir, "harness.js"), "utf8"),
        entry: isConfigLanguage(language) ? null : detectEntryName(read("starter") || solution),
        timeLimitMs: Math.min(10_000, Number(c.coding?.timeLimitMs) || 2000),
        memoryLimitMb: Math.min(256, Number(c.coding?.memoryLimitMb) || 128),
    };
    const failed = [];
    for (const [i, t] of (c.tests || []).entries()) {
        const r = await runTest({ ...job, input: t.input ?? null });
        if (!r.ok || !deepEqual(toJsonValue(r.output), toJsonValue(t.expected))) failed.push(`#${i}: ${r.ok ? "wrong output" : r.error}`.slice(0, 200));
    }
    return { id: c.publicId, language, tests: (c.tests || []).length, status: failed.length ? "FAIL" : "PASS", failed };
}

const list = challenges();
const results = new Array(list.length);
let next = 0;
await Promise.all(Array.from({ length: Math.max(1, Math.min(8, os.availableParallelism() - 1)) }, async () => {
    while (next < list.length) {
        const i = next++;
        results[i] = await check(list[i]);
    }
}));

for (const r of results) console.log(`${r.status} ${r.id} (${r.language}, ${r.tests} tests)${r.failed?.length ? `\n     ${r.failed.join("\n     ")}` : ""}`);
const failures = results.filter((r) => r.status !== "PASS").length;
console.log(`\n${results.length - failures}/${results.length} solutions pass`);
if (arg("--out")) fs.writeFileSync(arg("--out"), JSON.stringify(results.map(({ id, status }) => ({ id, status })), null, 2) + "\n");
process.exit(failures ? 1 : 0);
