import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const read = (path) => readFileSync(join(process.cwd(), path), "utf8");
const css = read("app/globals.css");

// Files this work touched: none may use transition-all (docs/ui-ux/DESIGN_SYSTEM_SPEC.md section 5).
const TOUCHED = [
    "components/shadcn/button.jsx",
    "components/shadcn/dialog.jsx",
    "components/shadcn/alert-dialog.jsx",
    "components/shadcn/sheet.jsx",
    "components/shadcn/skeleton.jsx",
    "components/ui/loading.jsx",
    "components/learning/[id]/challenges/codingChallenge.jsx",
    "components/learning/[id]/challenges/quizChallenge.jsx",
    "components/ui/level.jsx",
    "components/ui/navbar.jsx",
    "components/blog/postActions.jsx",
    "components/course/courseItem.jsx",
];
// Files whose motion is fully on tokens: no raw duration-<n>.
const RAW_FREE = [
    "components/shadcn/skeleton.jsx",
    "components/shadcn/button.jsx",
    "components/shadcn/dialog.jsx",
    "components/shadcn/alert-dialog.jsx",
    "components/shadcn/sheet.jsx",
];

describe("motion tokens", () => {
    it.each([
        ["--duration-instant", "100ms"],
        ["--duration-fast", "160ms"],
        ["--duration-normal", "240ms"],
        ["--duration-slow", "360ms"],
        ["--duration-count", "600ms"],
        ["--curve-standard", "cubic-bezier(0.2, 0, 0, 1)"],
        ["--curve-enter", "cubic-bezier(0, 0, 0.2, 1)"],
        ["--curve-exit", "cubic-bezier(0.4, 0, 1, 1)"],
        ["--curve-spring", "cubic-bezier(0.16, 1, 0.3, 1)"],
        ["--curve-bounce", "cubic-bezier(0.34, 1.56, 0.64, 1)"],
    ])("%s is %s", (name, value) => {
        expect(css).toContain(`${name}: ${value};`);
    });

    it.each(["standard", "enter", "exit", "spring", "bounce"])("maps ease-%s to its curve", (name) => {
        expect(css).toContain(`--ease-${name}: var(--curve-${name});`);
    });

    it.each([
        ["shake", "cd-shake"],
        ["pop", "cd-pop"],
        ["shimmer", "cd-shimmer"],
        ["sheen", "cd-shimmer"],
        ["slide-in", "cd-slide-in"],
    ])("animate-%s runs %s, which exists", (name, keyframes) => {
        expect(css).toMatch(new RegExp(`--animate-${name}:\\s*${keyframes}\\s`));
        expect(css).toContain(`@keyframes ${keyframes} {`);
    });

    it("no keyframe leaves a value behind", () => {
        for (const name of ["cd-shake", "cd-pop", "cd-shimmer", "cd-slide-in"]) {
            const start = css.indexOf(`@keyframes ${name} {`);
            expect(start, name).toBeGreaterThan(-1);
            const body = css.slice(start).split(/\r?\n}\r?\n/)[0];
            expect(body, name).not.toMatch(/animation-fill-mode|forwards/);
        }
    });
});

describe("button press", () => {
    const button = read("components/shadcn/button.jsx");
    it("scales under a press, only when motion is allowed", () => {
        expect(button).toContain("motion-safe:active:scale-[0.98]");
        expect(button).toContain("active:duration-(--duration-instant)");
    });
    it("the link variant cancels the press", () => {
        expect(button).toMatch(/link:.*motion-safe:active:scale-100/);
    });
});

describe("loading placeholders", () => {
    it("no hand-written pulse placeholder is left", () => {
        expect(read("components/shadcn/skeleton.jsx")).not.toContain("animate-pulse");
        expect(read("components/ui/loading.jsx")).not.toContain("animate-pulse");
    });
});

describe("learning workspace", () => {
    it("coding results pop and shake", () => {
        const file = read("components/learning/[id]/challenges/codingChallenge.jsx");
        expect(file).toContain("animate-pop");
        expect(file).toContain("animate-shake");
    });
    it("the quiz question slides in by direction, through one step setter", () => {
        const file = read("components/learning/[id]/challenges/quizChallenge.jsx");
        expect(file).toContain("animate-slide-in");
        expect(file).toContain("--slide-from");
        // Only goToStep may set the step, or a change would skip its direction.
        expect(file.match(/setCurrentStep\(/g)).toHaveLength(1);
    });
});

describe("grid cards", () => {
    // The blog feed cards (postGridCard) deliberately do not lift or cast a shadow: only their border changes.
    it.each(["components/course/courseItem.jsx"])("%s lifts on hover", (file) => {
        const source = read(file);
        expect(source).toContain("motion-safe:hover:-translate-y-0.5");
        expect(source).toContain("hover:shadow-sm");
        expect(source).toContain("transition-[border-color,box-shadow,translate]");
    });
});

describe("files this work touched", () => {
    it("have no transition-all", () => {
        for (const file of TOUCHED) expect(read(file), file).not.toContain("transition-all");
    });
    it("have no raw duration where motion is fully on tokens", () => {
        for (const file of RAW_FREE) expect(read(file), file).not.toMatch(/\bduration-\d+\b/);
    });
});
