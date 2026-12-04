import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { TINT_MAX } from "@/lib/flow/tags.mjs";

// First `selector { ... }` block's custom properties. Values that are var(--x) are resolved in the same theme.
function vars(css, selector) {
    const at = css.indexOf(`${selector} {`), body = css.slice(css.indexOf("{", at) + 1, css.indexOf("}", at));
    return Object.fromEntries([...body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
}
const globals = fs.readFileSync("app/globals.css", "utf8"), flow = fs.readFileSync("styles/learning/flow.css", "utf8");
const themes = {
    light: { ...vars(globals, ":root"), ...vars(flow, ".flow_figure") },
    dark: { ...vars(globals, ":root"), ...vars(globals, ".dark"), ...vars(flow, ".flow_figure"), ...vars(flow, ".dark .flow_figure") },
};
const resolve = (t, v) => { while (/^var\(/.test(v)) v = t[v.slice(4, -1).trim()]; return v; };
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const lum = (c) => { const [r, g, b] = c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const mix = (c, pct, base) => c.map((v, i) => v * pct + base[i] * (1 - pct));

describe.each(Object.entries(themes))("flow contrast, %s", (_, t) => {
    const c = (name) => rgb(resolve(t, t[name])), pct = (name) => parseFloat(t[name]) / 100;
    const card = c("--card"), fg = c("--foreground");
    it.each(["--flow-accent", "--success", "--warning", "--muted-foreground"])("label on every face of a %s block is at least 4.5", (kind) => {
        for (const face of ["--flow-face-top", "--flow-face-left", "--flow-face-right"]) expect(ratio(fg, mix(c(kind), pct(face), card))).toBeGreaterThanOrEqual(4.5);
    });
    it.each(["--flow-accent", "--success", "--warning", "--info", "--muted-foreground"])("%s tag: text at least 4.5, border at least 3", (tag) => {
        expect(ratio(fg, mix(c(tag), pct("--flow-tag-mix"), card))).toBeGreaterThanOrEqual(4.5);
        expect(ratio(c(tag), card)).toBeGreaterThanOrEqual(3);
    });
    it.each(["--flow-accent", "--success", "--destructive"])("badge text on %s is at least 4.5", (state) => expect(ratio(c("--flow-on-state"), c(state))).toBeGreaterThanOrEqual(4.5));
    it.each(["--flow-accent", "--success", "--destructive"])("label on a store top face under the strongest %s tint is at least 4.5", (state) => {
        const top = mix(c("--success"), pct("--flow-face-top"), card);
        expect(ratio(fg, mix(c(state), TINT_MAX, top))).toBeGreaterThanOrEqual(4.5);
    });
    it("lines and outlines are at least 3 on the card", () => expect(ratio(c("--flow-ink"), card)).toBeGreaterThanOrEqual(3));
    it.each(["--flow-accent", "--success", "--warning", "--destructive"])("%s dot is at least 3 on the card", (dot) => expect(ratio(c(dot), card)).toBeGreaterThanOrEqual(3));
});

// Cells: item labels sit on an item top, tinted by a state at most TINT_MAX over the face mix of the item's tone.
describe.each(Object.entries(themes))("flow cell contrast, %s", (_, t) => {
    const c = (name) => rgb(resolve(t, t[name])), pct = (name) => parseFloat(t[name]) / 100;
    const card = c("--card"), fg = c("--foreground");
    // flow_tone_<tone> in flow.css: the colour each tone gives --flow-c
    const TONE = { http: "--flow-accent", sql: "--success", event: "--warning", job: "--info", muted: "--muted-foreground" };
    const cases = Object.entries(TONE).flatMap(([tone, v]) => ["--destructive", "--success", "--flow-accent"].map((state) => [tone, v, state]));
    it.each(cases)("item label on a %s item top (%s) under the strongest %s tint is at least 4.5", (_tone, v, state) => {
        const top = mix(c(v), pct("--flow-face-top"), card);
        expect(ratio(fg, mix(c(state), TINT_MAX, top))).toBeGreaterThanOrEqual(4.5);
    });
    it.each(Object.entries(TONE))("item label on a %s item's faces is at least 4.5", (_tone, v) => {
        for (const face of ["--flow-face-top", "--flow-face-left", "--flow-face-right"]) expect(ratio(fg, mix(c(v), pct(face), card))).toBeGreaterThanOrEqual(4.5);
    });
    it("floor tick labels (muted foreground) on the card are at least 4.5", () => expect(ratio(c("--muted-foreground"), card)).toBeGreaterThanOrEqual(4.5));
    it("the tone classes in flow.css map every tone to the colour this test assumes", () => {
        for (const [tone, v] of Object.entries(TONE)) expect(flow).toMatch(new RegExp(String.raw`\.flow_tone_${tone}\s*\{\s*--flow-c:\s*var\(${v}\)`));
    });
});

// An item tinted red by a mark (tone "err"): the label on its faces and under the strongest state tint.
describe.each(Object.entries(themes))("flow err item contrast, %s", (_, t) => {
    const c = (name) => rgb(resolve(t, t[name])), pct = (name) => parseFloat(t[name]) / 100;
    const card = c("--card"), fg = c("--foreground");
    it("item label on an err item's faces is at least 4.5", () => {
        for (const face of ["--flow-face-top", "--flow-face-left", "--flow-face-right"]) expect(ratio(fg, mix(c("--destructive"), pct(face), card))).toBeGreaterThanOrEqual(4.5);
    });
    it.each(["--destructive", "--success", "--flow-accent"])("item label on an err item top under the strongest %s tint is at least 4.5", (state) => {
        const top = mix(c("--destructive"), pct("--flow-face-top"), card);
        expect(ratio(fg, mix(c(state), TINT_MAX, top))).toBeGreaterThanOrEqual(4.5);
    });
    it("flow.css maps the err tone to --destructive", () => expect(flow).toMatch(/\.flow_tone_err\s*\{\s*--flow-c:\s*var\(--destructive\)/));
    // M6: a label lying on a span (18%) or timer (22%) strip uses --foreground: --muted-foreground fell to 4.3 on the timer fill of an event lane
    const FILL = { span: 0.18, timer: 0.22 };
    const lanes = { http: "--flow-accent", sql: "--success", event: "--warning", job: "--info", muted: "--muted-foreground" };
    const cases = Object.entries(FILL).flatMap(([k, p]) => Object.entries(lanes).map(([tone, v]) => [k, tone, v, p]));
    it.each(cases)("strip label on a %s fill of a %s lane is at least 4.5", (_k, _tone, v, p) => expect(ratio(fg, mix(c(v), p, card))).toBeGreaterThanOrEqual(4.5));
    it("flow.css gives strip labels --foreground, and the lane scene uses that class", () => {
        expect(flow).toMatch(/\.flow_strip_label\s*\{\s*fill:\s*var\(--foreground\)/);
        expect(fs.readFileSync("components/learning/flow/flowLanes.jsx", "utf8")).toContain("flow_floor flow_strip_label");
    });
});

