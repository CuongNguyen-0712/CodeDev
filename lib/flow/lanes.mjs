// Timeline ("lanes") flows: layout, step schedule, scene-at-time, validation, translation. Pure: lanesAt is arithmetic on t only.
import { MAX_WIDTH, project, U } from "./geometry.mjs";
import { badgeWidth, tagWidth } from "./tags.mjs";
import { STATES, TONES } from "./validate.mjs";

export const LANE_GAP = 0.75, LANE_W = 0.48, EVENT = { w: 15, h: 7.5, d: 16, r: 5 }, MAX_LANES = 5;
const MIN_LEN = 2, MAX_LEN = 8, MARGIN = 24, TAG_GAP = 10;
// Lane tags stand this far before a lane's start, so the first tick's label below the last lane stays clear of them.
export const TAG_BACK = 0.2;
export const INTRO = 700;
const DROP = 300, RING_AT = 220, RING = 600, FADE = 120, MIN_STEP = 2 * DROP;

export const UNITS = ["ms", "s", "min", "h"];
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// Lane y is a grid row, x is time. The longest lane (multiples of a quarter unit) whose picture still fits the width budget.
export function laneLayout(flow) {
    const n = flow.lanes.length, gyMax = (n - 1) * LANE_GAP, tagW = Math.max(...flow.lanes.map((l) => tagWidth(l.label)));
    const x0 = -(gyMax + LANE_W / 2 + TAG_BACK) * U - TAG_GAP - tagW - MARGIN;
    const top = project([0, -LANE_W / 2]).y - EVENT.d - EVENT.h - 70;
    // the right edge clears the last event and the playhead's time badge at the span's end (the playhead stands 0.1 off lane 0)
    const right = (len) => Math.max((len + LANE_W / 2) * U + EVENT.w, (len + LANE_W / 2 + 0.1) * U + badgeWidth(`${flow.span} ${flow.unit ?? "ms"}`) / 2) + MARGIN;
    const box = (len) => ({ x: x0, y: top, width: right(len) - x0, height: project([len, gyMax + LANE_W / 2]).y + 70 - top });
    let len = MAX_LEN;
    while (len > MIN_LEN && box(len).width > MAX_WIDTH) len -= 0.25;
    return { len, gx: (ms) => (ms / flow.span) * len, laneY: (i) => i * LANE_GAP, viewBox: box(len) };
}

// A step plays the playhead over `move` ms, then holds DROP ms so every event it passed has landed (the rest scene).
const moveOf = (ms) => ms - DROP - 1;

export function buildLanes(flow) {
    let at = 0, from = 0;
    const steps = flow.steps.map((s, i) => {
        // real animation ms, not axis units: the clamp keeps a 2 s or 30 min step at 1200-4000
        const ms = s.ms ?? clamp(2.8 * (s.until - from), 1200, 4000), lead = i === 0 ? INTRO : 0;
        const step = { start: at, ms, from, until: s.until, lead, move: moveOf(ms) };
        at += lead + ms; from = s.until;
        return step;
    });
    const tl = { total: at, steps, flow };
    // Playback time at which the playhead reads `ms`; Infinity past the last step.
    tl.timeOf = (ms) => {
        const s = steps.find((x) => ms <= x.until);
        return s ? s.start + s.lead + ((ms - s.from) / (s.until - s.from)) * s.move : Infinity;
    };
    tl.timers = deriveTimers(flow);
    return tl;
}

// Timers are derived: each resetBy event starts one, ended by the next such event or by running out.
export const deriveTimers = (flow) => (flow.timers ?? []).flatMap((tm, timer) => {
    const resets = flow.events.filter((e) => e.lane === tm.resetBy).map((e) => e.at).sort((a, b) => a - b);
    return resets.map((from, k) => {
        const next = resets[k + 1], out = from + tm.ms, expired = next === undefined || out <= next;
        return { lane: tm.lane, timer, label: tm.label ?? null, from, end: expired ? out : next, expired };
    });
});

// Reduced motion: every timer started by `ms` stays drawn, clipped to the playhead, like a span.
export const stayedTimers = (flow, ms) => deriveTimers(flow).filter((x) => x.from <= ms)
    .map((x) => ({ lane: x.lane, timer: x.timer, label: x.label, from: x.from, to: Math.min(ms, x.end), fade: 0 }));

export function stepAt(tl, t) {
    let i = 0;
    while (i + 1 < tl.steps.length && tl.steps[i + 1].start <= t) i++;
    return i;
}

export const lanesRestTime = (tl, i) => tl.steps[i].start + tl.steps[i].lead + tl.steps[i].ms - 1;

export function lanesAt(tl, time) {
    const t = clamp(time, 0, tl.total), i = stepAt(tl, t), s = tl.steps[i], { flow } = tl;
    const local = t - s.start - s.lead, ms = local < 0 ? 0 : s.from + (s.until - s.from) * clamp(local / s.move, 0, 1);
    const events = flow.events.flatMap((e) => {
        const dt = t - tl.timeOf(e.at);
        if (dt < 0) return [];
        const q = (dt - RING_AT) / RING, ring = q >= 0 && q <= 1;
        return [{ lane: e.lane, at: e.at, label: e.label ?? null, enter: clamp(dt / DROP, 0, 1), state: ring ? e.state ?? "recv" : null, stateT: ring ? q : 0, stateLabel: ring ? e.label ?? null : null }];
    });
    const spans = (flow.spans ?? []).filter((x) => x.from <= ms).map((x) => ({ lane: x.lane, label: x.label ?? null, from: x.from, to: Math.min(x.to, ms) }));
    const timers = tl.timers.flatMap((x) => {
        if (t < tl.timeOf(x.from)) return [];
        const dt = t - tl.timeOf(x.end);
        if (dt < 0) return [{ lane: x.lane, timer: x.timer, label: x.label, from: x.from, to: Math.min(ms, x.end), fade: 0 }];
        // One cut short by the next reset is replaced at once; one that ran out fades.
        return x.expired && dt < FADE ? [{ lane: x.lane, timer: x.timer, label: x.label, from: x.from, to: x.end, fade: dt / FADE }] : [];
    });
    const skips = (flow.skips ?? []).filter((x) => x.at <= ms).map((x) => ({ lane: x.lane, at: x.at }));
    return { step: i, ms, enter: i === 0 ? clamp(t / INTRO, 0, 1) : 1, events, spans, timers, skips };
}

export function validateTimeline(flow, name) {
    const fail = (msg) => { throw new Error(`flow "${name}": ${msg}`); };
    const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
    for (const key of ["lanes", "events", "steps"]) if (!Array.isArray(flow[key])) fail(`${key} must be an array`);
    for (const key of ["timers", "spans", "skips"]) if (flow[key] !== undefined && !Array.isArray(flow[key])) fail(`${key} must be an array`);
    const timers = flow.timers ?? [], spans = flow.spans ?? [], skips = flow.skips ?? [];
    if (flow.unit !== undefined && !UNITS.includes(flow.unit)) fail(`unit "${flow.unit}" must be one of ${UNITS.join(", ")}`);
    if (!(Number.isFinite(flow.span) && flow.span > 0)) fail(`span must be a positive number of ${flow.unit ?? "ms"}`);
    if (!(Number.isFinite(flow.tick) && flow.tick > 0 && flow.span % flow.tick === 0)) fail(`tick must divide span (${flow.span})`);
    if (!flow.lanes.length) fail("has no lanes");
    if (flow.lanes.length > MAX_LANES) fail(`at most ${MAX_LANES} lanes`);
    const lanes = new Set();
    flow.lanes.forEach((l, i) => {
        if (!isObj(l)) fail(`lane ${i} is not an object`);
        if (typeof l.id !== "string" || !/^[A-Za-z]\w*$/.test(l.id)) fail(`lane id "${l.id}" must start with a letter and hold only letters, digits and _`);
        if (lanes.has(l.id)) fail(`duplicate lane id "${l.id}"`);
        lanes.add(l.id);
        if (!l.label) fail(`lane "${l.id}" has no label`);
        if (!TONES.includes(l.tone)) fail(`unknown tone "${l.tone}"`);
    });
    const lane = (id, what) => { if (!lanes.has(id)) fail(`${what}: unknown lane "${id}"`); };
    const inside = (v, what) => { if (!(Number.isFinite(v) && v >= 0 && v <= flow.span)) fail(`${what} at ${v} is outside the span (0-${flow.span})`); };
    flow.events.forEach((e, i) => {
        if (!isObj(e)) fail(`event ${i} is not an object`);
        lane(e.lane, `event ${i}`); inside(e.at, `event ${i}`);
        if (e.state !== undefined && !STATES.includes(e.state)) fail(`unknown state "${e.state}"`);
    });
    spans.forEach((x, i) => {
        lane(x.lane, `span ${i}`); inside(x.from, `span ${i}`); inside(x.to, `span ${i}`);
        if (!(x.from < x.to)) fail(`span ${i}: from must be before to`);
    });
    skips.forEach((x, i) => { lane(x.lane, `skip ${i}`); inside(x.at, `skip ${i}`); });
    timers.forEach((tm, i) => {
        lane(tm.lane, `timer ${i}`); lane(tm.resetBy, `timer ${i}`);
        if (!(Number.isFinite(tm.ms) && tm.ms > 0)) fail(`timer ${i}: ms must be a positive number`);
        const resets = flow.events.filter((e) => e.lane === tm.resetBy).map((e) => e.at);
        for (const e of flow.events.filter((x) => x.lane === tm.lane)) {
            const last = Math.max(-Infinity, ...resets.filter((r) => r < e.at));
            if (e.at - last !== tm.ms) fail(`timer ${i}: event at ${e.at} on "${tm.lane}" must fall exactly ${tm.ms} ms after the last "${tm.resetBy}" event`);
        }
    });
    if (!flow.steps.length) fail("has no steps");
    let prev = 0;
    flow.steps.forEach((s, i) => {
        if (!isObj(s)) fail(`step ${i} is not an object`);
        if (!s.caption) fail(`step ${i} has no caption`);
        if (!(Number.isFinite(s.until) && s.until > prev)) fail(`step ${i}: until must be greater than the one before (${prev})`);
        if (s.ms !== undefined && !(Number.isFinite(s.ms) && s.ms >= MIN_STEP)) fail(`step ${i}: ms must be at least ${MIN_STEP}`);
        prev = s.until;
    });
    if (prev !== flow.span) fail(`the last step must end at span (${flow.span}), not ${prev}`);
    const { viewBox, len } = laneLayout(flow), width = Math.round(viewBox.width);
    if (width > MAX_WIDTH || len < MIN_LEN) fail(`too wide (${width} > ${MAX_WIDTH} units): shorten the lane labels or use fewer lanes`);
    return flow;
}

export function translateTimeline(flow, text, locale, name) {
    if (text === null || typeof text !== "object" || Array.isArray(text)) throw new Error(`flow "${name}" (${locale}): text must be an object`);
    const out = structuredClone(flow), keep = new Set(flow.keep ?? []), used = new Set();
    const set = (obj, field, key) => {
        if (obj[field] === undefined) return;
        if (key in text) { used.add(key); obj[field] = text[key]; } else if (!keep.has(obj[field])) throw new Error(`flow "${name}" (${locale}): no translation for "${key}"`);
    };
    set(out, "title", "title");
    for (const l of out.lanes) set(l, "label", `lanes.${l.id}`);
    out.events.forEach((e, i) => set(e, "label", `events.${i}.label`));
    (out.spans ?? []).forEach((x, i) => set(x, "label", `spans.${i}.label`));
    (out.timers ?? []).forEach((x, i) => set(x, "label", `timers.${i}.label`));
    out.steps.forEach((s, i) => set(s, "caption", `steps.${i}.caption`));
    for (const key of Object.keys(text)) if (!used.has(key)) throw new Error(`flow "${name}" (${locale}): unknown key "${key}"`);
    return out;
}
