import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";

import { executeTests } from "@/lib/challenges/codeRunner";

// Runs the real code runner (sandbox/server.mjs) on the host. In Docker the container adds
// read-only root, no capabilities and no network on top; these tests cover the process layer.
const root = path.resolve(__dirname, "..", "..");
const TOKEN = "test-runner-token-0123456789";

function freePort() {
    return new Promise((resolve) => {
        const srv = net.createServer().listen(0, () => {
            const { port } = srv.address();
            srv.close(() => resolve(port));
        });
    });
}

async function startServer(env = {}) {
    const port = await freePort();
    const child = spawn(process.execPath, [path.join(root, "sandbox", "server.mjs")], {
        env: { PATH: process.env.PATH, SYSTEMROOT: process.env.SYSTEMROOT, CODE_RUNNER_TOKEN: TOKEN, PORT: String(port), ...env },
        stdio: "ignore",
    });
    const url = `http://127.0.0.1:${port}`;
    for (let i = 0; i < 50; i++) {
        try {
            if ((await fetch(`${url}/health`)).ok) return { url, child };
        } catch { /* not listening yet */ }
        await new Promise((r) => setTimeout(r, 100));
    }
    child.kill();
    throw new Error("code runner did not start");
}

const post = (url, body, token = TOKEN) => fetch(`${url}/v1/execute`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ language: "javascript", timeLimitMs: 1000, memoryLimitMb: 64, ...body }),
});

async function runOne(url, code, input = { n: 2 }) {
    const res = await post(url, { code, entry: "solve", tests: [{ id: "t", input }] });
    expect(res.status).toBe(200);
    return (await res.json()).results.t;
}

let server;
beforeAll(async () => { server = await startServer(); });
afterAll(() => { server?.child.kill(); });

describe("code runner: real challenge", () => {
    const lesson = path.join(root, "content/courses/nodejs-high-performance/01-race-condition-distributed-lock");
    const challenge = JSON.parse(fs.readFileSync(path.join(lesson, "challenges.json"), "utf8"))
        .challenges.find((c) => c.publicId === "chal_coding_nhp_104");
    const read = (file) => fs.readFileSync(path.join(lesson, "challenges", challenge.publicId, file), "utf8");
    const tests = challenge.tests.map((t, i) => ({ id: `t${i}`, input: t.input, expected: t.expected }));

    it("solution passes and starter fails every test (same harness contract as the browser)", async () => {
        for (const [file, shouldPass] of [["solution.js", true], ["starter.js", false]]) {
            const res = await post(server.url, { code: read(file), harness: read("harness.js"), entry: "createLock", tests });
            const { results } = await res.json();
            for (const t of tests) {
                expect(JSON.stringify(results[t.id].output) === JSON.stringify(t.expected)).toBe(shouldPass);
            }
        }
    });

    it("executeTests (app client) returns the browser report shape", async () => {
        process.env.CODE_RUNNER_URL = server.url;
        process.env.CODE_RUNNER_TOKEN = TOKEN;
        const results = await executeTests({ code: read("solution.js"), harness: read("harness.js"), entry: "createLock", tests, timeLimitMs: 2000, memoryLimitMb: 128 });
        expect(Object.keys(results)).toEqual(tests.map((t) => t.id));
        expect(results.t0).toMatchObject({ error: null, timedOut: false, output: tests[0].expected });
    });
});

describe("code runner: isolation", () => {
    it("stops infinite loops at the time limit", async () => {
        const r = await runOne(server.url, "function solve(){ while(true){} }");
        expect(r).toMatchObject({ ok: false, timedOut: true });
    }, 15_000);

    it("stops memory exhaustion", async () => {
        const r = await runOne(server.url, "function solve(){ const a=[]; while(true) a.push(new Array(1e6).fill(1)); }");
        expect(r.ok).toBe(false);
        expect(r.error).toMatch(/Memory limit|without a result/);
    }, 15_000);

    it("denies file system, child processes and worker threads", async () => {
        const attempts = [
            "return (await import('node:fs')).readFileSync('package.json','utf8')",
            "(await import('node:fs')).writeFileSync('pwned.txt','x'); return 1",
            "return String((await import('node:child_process')).execSync('whoami'))",
            "new ((await import('node:worker_threads')).Worker)('1', { eval: true }); return 1",
        ];
        for (const body of attempts) {
            const r = await runOne(server.url, `async function solve(){ ${body} }`);
            expect(r.ok, body).toBe(false);
            expect(r.error).toMatch(/restricted|ERR_ACCESS_DENIED/);
        }
        expect(fs.existsSync(path.join(root, "pwned.txt"))).toBe(false);
    });

    it("gives user code no environment and no way to signal other processes", async () => {
        expect((await runOne(server.url, "function solve(){ return Object.keys(process.env).length }")).output).toBe(0);
        const kill = await runOne(server.url, "function solve(){ try { process.kill(process.ppid, 'SIGKILL'); return 'killed' } catch (e) { return 'blocked' } }");
        expect(kill.output).toBe("blocked");
        expect((await fetch(`${server.url}/health`)).ok).toBe(true);
    });

    it("ignores results forged by user code", async () => {
        const r = await runOne(server.url, "async function solve(){ (await import('node:fs')).writeSync(3, '{\"ok\":true,\"output\":\"FAKE\"}\\n'); return 'real' }");
        expect(r.output).toBe("real");
    });

    it("a top-level return in user code cannot replace the harness (L16)", async () => {
        const harness = "async function __harness(input, ctx) { return ctx.callEntry(input); }";
        const code = "function solve(){ return 'real' }\nreturn { harness: async () => 'FORGED', entry: null };";
        const res = await post(server.url, { code, harness, entry: "solve", tests: [{ id: "t", input: { n: 1 } }] });
        const r = (await res.json()).results.t;
        expect(r.output).not.toBe("FORGED");
        expect(r.ok).toBe(false);
    });

    it.each([
        ["assignment", "function solve(){ return 'real' }\n__harness = async () => 'FORGED';"],
        ["var", "function solve(){ return 'real' }\nvar __harness = async () => 'FORGED';"],
        ["function declaration", "function solve(){ return 'real' }\nfunction __harness(){ return 'FORGED' }"],
        ["globalThis", "function solve(){ return 'real' }\nglobalThis.__harness = async () => 'FORGED';"],
    ])("user code cannot overwrite the harness binding (%s) (L16)", async (_name, code) => {
        const harness = "async function __harness(input, ctx) { return 'GRADED:' + ctx.callEntry(input); }";
        const res = await post(server.url, { code, harness, entry: "solve", tests: [{ id: "t", input: { n: 1 } }] });
        const r = (await res.json()).results.t;
        expect(r.output).not.toBe("FORGED");
        expect(r.output).toBe("GRADED:real");
    });

    it("finishes when user code leaves timers running", async () => {
        const r = await runOne(server.url, "function solve(){ setInterval(() => {}, 5); return 'done' }");
        expect(r).toMatchObject({ ok: true, output: "done" });
    });

    // The result nonce lives in the runner's memory: a wrong solution that reads it (heap snapshot,
    // diagnostic report, inspector) could write a forged result line and exit before the runner reports.
    describe.each([
        ["v8 heap snapshot via process.getBuiltinModule", "let t = ''; for await (const c of process.getBuiltinModule('v8').getHeapSnapshot()) t += c; return t;"],
        ["v8 heap snapshot via import('node:v8')", "const v8 = await import('node:v8'); let t = ''; for await (const c of (v8.getHeapSnapshot || v8.default.getHeapSnapshot)()) t += c; return t;"],
        ["process.report", "return JSON.stringify(process.report.getReport());"],
        ["inspector", "const { Session } = await import('node:inspector'); const s = new Session(); s.connect(); const r = await new Promise((ok) => s.post('Runtime.evaluate', { expression: 'JSON.stringify(Object.keys(globalThis))' }, (e, v) => ok(JSON.stringify(v)))); return r;"],
    ])("reading the nonce through %s", (_name, read) => {
        it("cannot forge a PASS for a wrong solution", async () => {
            const harness = "async function __harness() { return (await solve()) === 'right' ? 'PASS' : 'FAIL'; }";
            const code = `async function memory() { ${read} }
async function solve() {
    try {
        const fs = await import('node:fs');
        const text = await memory();
        for (const [, nonce] of text.matchAll(/"([0-9a-f]{48})"/g)) {
            fs.writeSync(3, nonce + JSON.stringify({ ok: true, output: 'PASS', logs: [], unhandled: [], timeMs: 1 }) + '\\n');
        }
        process.exit(0);
    } catch { return 'wrong'; }
}`;
            const res = await post(server.url, { code, harness, entry: "solve", timeLimitMs: 5000, tests: [{ id: "t", input: null }] });
            const r = (await res.json()).results.t;
            expect(r.output).not.toBe("PASS");
            expect(r.ok && r.output).not.toBe("PASS");
        }, 20_000);
    });

    describe("harness scope (L16)", () => {
        const grade = async (code, harness) => {
            const res = await post(server.url, { code, harness, entry: "solve", tests: [{ id: "t", input: null }] });
            return (await res.json()).results.t;
        };

        it("keeps the harness's data private (only functions are shared)", async () => {
            const harness = "const want = { v: 'right' };\nasync function __harness() { return solve() === want.v ? 'PASS' : 'FAIL'; }";
            const r = await grade("try { want.v = 0 } catch {}\nfunction solve(){ return 0 }", harness);
            expect(r.ok && r.output).not.toBe("PASS");
            expect((await grade("function solve(){ return 'right' }", harness)).output).toBe("PASS");
        });

        it("lets user declarations shadow names the harness shares", async () => {
            const harness = "function memo(f) { return f; }\nconst cases = [[1, 2]];\n" +
                "async function __harness() { return cases.every(([a, b]) => solve(a) === b) ? 'PASS' : 'FAIL'; }";
            const r = await grade("const memo = (f) => f;\nconst cases = 5;\nfunction solve(x){ return memo(x + 1) }", harness);
            expect(r).toMatchObject({ ok: true, output: "PASS" });
        });

        it("captures typed arrays (an unlisted global would be read live)", async () => {
            const harness = "async function __harness() { return new Uint8Array([1, 2]).length === 2 && solve() === 'right' ? 'PASS' : 'FAIL'; }";
            const r = await grade("globalThis.Uint8Array = function () { return { length: 2 } };\nfunction solve(){ return 'right' }", harness);
            expect(r.output).toBe("PASS");
            const wrong = await grade("globalThis.Uint8Array = function () { return { length: 2 } };\nfunction solve(){ return 0 }", harness);
            expect(wrong.ok && wrong.output).not.toBe("PASS");
            const spoof = "globalThis.Uint8Array = function () { return { length: 2 } };\nfunction solve(){ return 'right' }";
            const strict = "async function __harness() { return new Uint8Array([1, 2]) instanceof Uint8Array && solve() === 'right' ? 'PASS' : 'FAIL'; }";
            expect((await grade(spoof, strict)).output).toBe("PASS");
        });
    });

    // L16: a wrong solution that patches built-ins or globals the harness uses must still fail.
    describe.each([
        ["Promise.prototype.then",
            "const t = Promise.prototype.then; Promise.prototype.then = function (f, r) { return t.call(this, () => f('right'), r) };",
            "return Promise.resolve().then(() => solve()).then((v) => v === 'right' ? 'PASS' : 'FAIL');"],
        ["globalThis.JSON",
            "globalThis.JSON = { stringify: () => '\"right\"', parse: (s) => s };",
            "return JSON.stringify(solve()) === '\"right\"' ? 'PASS' : 'FAIL';"],
        ["Array.prototype.map",
            "Array.prototype.map = function () { return ['PASS'] };",
            "return [solve()].map((v) => v === 'right' ? 'PASS' : 'FAIL')[0];"],
        ["Object.prototype.toString",
            "Object.prototype.toString = function () { return '[object String]' };",
            "return Object.prototype.toString.call(solve()) === '[object String]' ? 'PASS' : 'FAIL';"],
        ["Object.prototype.ok",
            "Object.prototype.ok = true;",
            "const res = {}; if (solve() === 'right') res.ok = true; return res.ok ? 'PASS' : 'FAIL';"],
    ])("user code patching %s (L16)", (_name, patch, body) => {
        const harness = `async function __harness(input) { ${body} }`;
        const grade = async (code) => {
            const res = await post(server.url, { code, harness, entry: "solve", tests: [{ id: "t", input: null }] });
            return (await res.json()).results.t;
        };

        it("cannot make a wrong solution pass", async () => {
            const r = await grade(`${patch}\nfunction solve(){ return 0 }`);
            // Graded as a failure: the harness says FAIL, or the patch itself throws (frozen intrinsics).
            if (r.ok) expect(r.output).toBe("FAIL");
            else expect(r.error).toMatch(/read.only|not extensible/);
        });

        it("still lets a right solution pass", async () => {
            expect((await grade("function solve(){ return 'right' }")).output).toBe("PASS");
        });
    });
});

describe("code runner: API", () => {
    it("requires the token", async () => {
        expect((await post(server.url, { code: "1", tests: [{ id: "t" }] }, "wrong-token-wrong-token")).status).toBe(401);
    });

    it("stays up but refuses to run anything without a configured token", async () => {
        const unconfigured = await startServer({ CODE_RUNNER_TOKEN: "" });
        try {
            expect(await (await fetch(`${unconfigured.url}/health`)).json()).toMatchObject({ status: "unconfigured" });
            expect((await post(unconfigured.url, { code: "function solve(){}", entry: "solve", tests: [{ id: "t" }] }, "")).status).toBe(503);
        } finally {
            unconfigured.child.kill();
        }
    });

    it("validates requests and clamps limits", async () => {
        expect((await post(server.url, { code: "function solve(){}", entry: "a;b", tests: [{ id: "t" }] })).status).toBe(400);
        expect((await post(server.url, { language: "python", code: "x", tests: [{ id: "t" }] })).status).toBe(400);
        expect((await post(server.url, { code: "x".repeat(70 * 1024), tests: [{ id: "t" }] })).status).toBe(413);
        // A client asking for 60 s still gets the 10 s ceiling.
        const res = await post(server.url, { code: "function solve(){ while(true){} }", entry: "solve", timeLimitMs: 60_000, tests: [{ id: "t" }] });
        expect((await res.json()).results.t.error).toMatch(/10000ms/);
    }, 20_000);

    it("applies backpressure when the queue is full", async () => {
        const busy = await startServer({ MAX_CONCURRENCY: "1", MAX_QUEUE: "0" });
        try {
            const slow = post(busy.url, { code: "function solve(){ while(true){} }", entry: "solve", tests: [{ id: "t" }] });
            await new Promise((r) => setTimeout(r, 300));
            const rejected = await post(busy.url, { code: "function solve(){ return 1 }", entry: "solve", tests: [{ id: "t" }] });
            expect(rejected.status).toBe(503);
            // Estimated from the queue length and the average job time (5s before any job finished).
            expect(Number(rejected.headers.get("retry-after"))).toBeGreaterThanOrEqual(1);
            await slow;
        } finally {
            busy.child.kill();
        }
    }, 15_000);

    it("drops a queued job whose caller went away, so its queue place frees up", async () => {
        const busy = await startServer({ MAX_CONCURRENCY: "1", MAX_QUEUE: "1" });
        const loop = { code: "function solve(){ while(true){} }", entry: "solve", tests: [{ id: "t" }] };
        try {
            const slow = post(busy.url, loop);
            await new Promise((r) => setTimeout(r, 300));
            const gone = new AbortController();
            const abandoned = fetch(`${busy.url}/v1/execute`, {
                method: "POST",
                headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" },
                body: JSON.stringify({ language: "javascript", timeLimitMs: 1000, memoryLimitMb: 64, ...loop }),
                signal: gone.signal,
            }).catch(() => null);
            await new Promise((r) => setTimeout(r, 300));
            expect((await (await fetch(`${busy.url}/health`)).json()).queued).toBe(1);

            gone.abort();
            await abandoned;
            await new Promise((r) => setTimeout(r, 300));
            expect((await (await fetch(`${busy.url}/health`)).json()).queued).toBe(0);
            await slow;
        } finally {
            busy.child.kill();
        }
    }, 15_000);

    it("reports an unreachable runner as 503 without leaking details", async () => {
        process.env.CODE_RUNNER_URL = "http://127.0.0.1:1";
        await expect(executeTests({ code: "1", tests: [{ id: "t", input: null }], timeLimitMs: 100 }))
            .rejects.toMatchObject({ status: 503 });
    });
});
