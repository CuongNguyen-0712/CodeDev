import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { localizedLessonId } from "../../lib/localization/lessonId.js";

const script = path.resolve("content/tools/build-lesson.mjs");
const dirs = [];
const env = { starterAssetKey: "starter-1", setupSteps: [{ label: "Install", command: "npm ci" }] };

function lesson({ vi = true, viSource } = {}) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lesson-"));
    dirs.push(dir);
    fs.writeFileSync(path.join(dir, "lesson.source.mjs"), `export default ({ p, challenge }) => ({ _id: "lesson-x-1-1", title: "Title", slug: { _type: "slug", current: "s" }, estimatedTime: 7, environmentSetup: ${JSON.stringify(env)}, content: [p("Hi"), challenge("chal_a")] });\n`);
    fs.writeFileSync(path.join(dir, "challenges.json"), JSON.stringify({ challenges: [{ publicId: "chal_a" }] }));
    if (vi) fs.writeFileSync(path.join(dir, "lesson.vi.mjs"), viSource ?? `export default ({ p, challenge }) => ({ title: "Tiêu đề", content: [p("Chào"), challenge("chal_a")] });\n`);
    return dir;
}
const build = (dir, ...flags) => execFileSync(process.execPath, [script, dir, ...flags], { encoding: "utf8", stdio: "pipe" });
const read = (dir, name) => JSON.parse(fs.readFileSync(path.join(dir, name), "utf8"));
const fail = (fn) => { try { fn(); } catch (e) { return e; } throw new Error("expected failure"); };

afterEach(() => dirs.splice(0).forEach((d) => fs.rmSync(d, { recursive: true, force: true })));

describe("localizedLessonId", () => {
    it("suffixes the locale", () => expect(localizedLessonId("lesson-rdp-1-1", "vi")).toBe("lesson-rdp-1-1-vi"));
    it("rejects en and unsupported locales", () => {
        expect(() => localizedLessonId("a", "en")).toThrow();
        expect(() => localizedLessonId("a", "xx")).toThrow();
    });
});

describe("build-lesson --locale", () => {
    it("writes lesson.sanity.vi.json with translated id, own title, English fallbacks, locale-suffixed slug", () => {
        const dir = lesson();
        build(dir, "--locale", "vi");
        const doc = read(dir, "lesson.sanity.vi.json");
        expect(doc).toMatchObject({ _type: "lesson", published: true, _id: "lesson-x-1-1-vi", title: "Tiêu đề", slug: { _type: "slug", current: "s-vi" }, estimatedTime: 7 });
        expect(doc.environmentSetup.starterAssetKey).toBe("starter-1");
        expect(doc.content[1].challengePublicId).toBe("chal_a");
    });

    it("honours --target payload", () => {
        const dir = lesson();
        build(dir, "--target", "payload", "--locale", "vi");
        expect(fs.existsSync(path.join(dir, "lesson.payload.vi.json"))).toBe(true);
    });

    it("rejects an unknown challenge id", () => {
        const dir = lesson({ viSource: `export default ({ challenge }) => ({ title: "x", content: [challenge("không-có")] });\n` });
        expect(String(fail(() => build(dir, "--locale", "vi")).stderr)).toContain("không-có");
    });

    it("fails clearly when lesson.<locale>.mjs is missing", () => {
        const dir = lesson({ vi: false });
        const err = fail(() => build(dir, "--locale", "vi"));
        expect(err.status).not.toBe(0);
        expect(String(err.stderr)).toContain("lesson.vi.mjs");
    });

    it("merges environmentSetup per field", () => {
        const dir = lesson({ viSource: `export default ({ p }) => ({ title: "x", environmentSetup: { setupSteps: [{ label: "Cài", command: "npm ci" }] }, content: [p("a")] });
` });
        build(dir, "--locale", "vi");
        const e = read(dir, "lesson.sanity.vi.json").environmentSetup;
        expect(e.starterAssetKey).toBe("starter-1");
        expect(e.setupSteps[0]).toMatchObject({ _type: "setupStep", label: "Cài" });
    });

    it("keeps the translation's own estimatedTime and slug", () => {
        const dir = lesson({ viSource: `export default ({ p }) => ({ title: "x", slug: { _type: "slug", current: "chu" }, estimatedTime: 9, content: [p("a")] });
` });
        build(dir, "--locale", "vi");
        expect(read(dir, "lesson.sanity.vi.json")).toMatchObject({ slug: { _type: "slug", current: "chu" }, estimatedTime: 9 });
    });

    it("rejects an _id in the translated file", () => {
        const dir = lesson({ viSource: `export default ({ p }) => ({ _id: "own", title: "x", content: [p("a")] });
` });
        expect(String(fail(() => build(dir, "--locale", "vi")).stderr)).toContain("must not declare _id");
    });

    it("rejects --locale without a value", () => {
        expect(String(fail(() => build(lesson(), "--locale")).stderr)).toContain("--locale needs a value");
    });

    it("rejects en", () => {
        expect(fail(() => build(lesson(), "--locale", "en")).status).not.toBe(0);
    });

    it("without --locale still writes lesson.sanity.json only", () => {
        const dir = lesson();
        build(dir);
        expect(read(dir, "lesson.sanity.json")._id).toBe("lesson-x-1-1");
        expect(fs.existsSync(path.join(dir, "lesson.sanity.vi.json"))).toBe(false);
    });
});
