import { describe, expect, it } from "vitest";

import { canRedo, canUndo, historyReducer } from "@/lib/blog/editHistory.mjs";

const e = (body, at = 0, title = "") => ({
    title,
    body,
    selStart: body.length,
    selEnd: body.length,
    at,
});
const init = (entry = e("")) => ({ past: [], present: entry, future: [] });
const run = (state, ...actions) => actions.reduce(historyReducer, state);

describe("historyReducer", () => {
    it("coalesces quick typing into one undo step", () => {
        const s = run(
            init(),
            { type: "type", entry: e("a", 100) },
            { type: "type", entry: e("ab", 200) },
            { type: "type", entry: e("abc", 300) },
        );
        expect(s.past).toHaveLength(1);
        expect(historyReducer(s, { type: "undo" }).present.body).toBe("");
    });

    it("starts a new step across a space, a newline or a pause", () => {
        const s = run(
            init(),
            { type: "type", entry: e("a", 100) },
            { type: "type", entry: e("a ", 200) },
            { type: "type", entry: e("a b", 300) },
        );
        expect(s.past).toHaveLength(2);
        const n = run(
            init(),
            { type: "type", entry: e("a", 100) },
            { type: "type", entry: e("a\n", 200) },
            { type: "type", entry: e("a\nb", 300) },
        );
        expect(n.past).toHaveLength(2);
        const slow = run(init(), { type: "type", entry: e("a", 100) }, { type: "type", entry: e("ab", 900) });
        expect(slow.past).toHaveLength(2);
    });

    it("commit is always its own entry", () => {
        const s = run(
            init(),
            { type: "type", entry: e("a", 100) },
            { type: "commit", entry: e("**a**", 150) },
            { type: "type", entry: e("**a**b", 200) },
        );
        expect(s.past).toHaveLength(3);
    });

    it("undo and redo walk the stack; a new entry clears redo", () => {
        let s = run(init(), { type: "commit", entry: e("one", 1) }, { type: "commit", entry: e("two", 2) });
        s = historyReducer(s, { type: "undo" });
        expect(s.present.body).toBe("one");
        expect(canRedo(s)).toBe(true);
        expect(historyReducer(s, { type: "redo" }).present.body).toBe("two");
        s = historyReducer(s, { type: "type", entry: e("onex", 5000) });
        expect(canRedo(s)).toBe(false);
    });

    it("undo/redo at the ends are no-ops", () => {
        const s = init();
        expect(canUndo(s)).toBe(false);
        expect(historyReducer(s, { type: "undo" })).toBe(s);
        expect(historyReducer(s, { type: "redo" })).toBe(s);
    });

    it("caps past at 200", () => {
        let s = init();
        for (let i = 1; i <= 205; i++) s = historyReducer(s, { type: "commit", entry: e(`v${i}`, i) });
        expect(s.past).toHaveLength(200);
        expect(s.past[0].body).toBe("v5");
        expect(s.present.body).toBe("v205");
    });

    it("reset replaces everything", () => {
        const s = run(init(), { type: "commit", entry: e("x", 1) }, { type: "reset", entry: e("fresh", 2) });
        expect(s).toEqual({ past: [], present: e("fresh", 2), future: [] });
    });
});
