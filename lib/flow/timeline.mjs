// Pure step schedule and scene-at-time for lesson flow diagrams. sceneAt is arithmetic on t only.
import { buildCells, cellMs, cellsAt, withSend } from "./cells.mjs";
const STAGGER = 150, LAND = 650, REST = 300, LINK_STAGGER = 90, LEAVE = 450, CUT_FROM = 600, CUT_TO = 1300;

const baseMs = (s) => s.ms ?? (s.send?.lost ? 2300 : s.send && s.effect ? 1900 : s.send ? 1700 : s.add || s.connect ? 1800 : 1500);
const beatsOf = (s) => s.beats ?? [s];
const lerp = (a, b, p) => a + (b - a) * Math.min(1, Math.max(0, p));
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// segs: [{ t0, t1, v0, v1 }] in time order. Value of the latest segment already begun, else 0.
function segValue(segs, t) {
    let seg = null;
    for (const s of segs) if (s.t0 <= t) seg = s;
    return seg ? lerp(seg.v0, seg.v1, (t - seg.t0) / (seg.t1 - seg.t0)) : 0;
}

export function buildTimeline(flow) {
    const nodeIds = new Set(flow.nodes.map((n) => n.id)), endIds = new Set([...nodeIds, ...(flow.rows ?? []).map((r) => r.id)]), linkIds = new Set(flow.links.map((l) => `${l.from}-${l.to}`));
    const node = (id) => { if (!nodeIds.has(id)) throw new Error(`unknown node "${id}"`); return id; };
    const link = (id) => { if (!linkIds.has(id)) throw new Error(`unknown link "${id}"`); return id; };
    const sendLink = (from, to) => {
        for (const id of [from, to]) if (!endIds.has(id)) throw new Error(`unknown node "${id}"`);
        const id = [`${from}-${to}`, `${to}-${from}`].find((k) => linkIds.has(k));
        return link(id ?? `${from}-${to}`);
    };

    const enter = Object.fromEntries([...nodeIds].map((id) => [id, []]));
    const drawn = Object.fromEntries([...linkIds].map((id) => [id, []]));
    const cuts = Object.fromEntries([...linkIds].map((id) => [id, []]));   // disconnect step starts
    const resources = Object.fromEntries(flow.nodes.map((n) => [n.id, n.resource ? [{ t: 0, label: n.resource.label }] : []]));
    const steps = [];
    let at = 0;

    flow.steps.forEach((s) => {
        const add = (s.add ?? []).map(node), connect = (s.connect ?? []).map(link);
        const linksAt = add.length ? (add.length - 1) * STAGGER + REST : 0;
        add.forEach((id, i) => { const t0 = at + i * STAGGER; enter[id].push({ t0, t1: t0 + LAND, v0: 0, v1: 1 }); });
        connect.forEach((id, i) => { const t0 = at + linksAt + i * LINK_STAGGER; drawn[id].push({ t0, t1: t0 + LAND, v0: 0, v1: 1 }); });
        (s.disconnect ?? []).map(link).forEach((id) => {
            drawn[id].push({ t0: at + CUT_FROM, t1: at + CUT_TO, v0: 1, v1: 0 });
            cuts[id].push(at);
        });
        (s.remove ?? []).map(node).forEach((id) => enter[id].push({ t0: at, t1: at + LEAVE, v0: 1, v1: 0 }));
        Object.entries(s.resource ?? {}).forEach(([id, label]) => resources[node(id)].push({ t: at + REST, label }));
        const bs = beatsOf(s).map(withSend);
        bs.forEach((b) => {
            if (b.send) sendLink(b.send.from, b.send.to);
            if (b.effect) node(b.effect.node);
        });
        // A step's own ms is split evenly over its beats.
        const lens = bs.map((b) => (s.ms != null ? s.ms / bs.length : b.ms != null ? b.ms : Math.max(baseMs(b), cellMs(b, baseMs(b)))));
        if (s.ms == null) {
            // add / connect run at the step start, so any extra time goes to the first beat.
            if (add.length) lens[0] = Math.max(lens[0], (add.length - 1) * STAGGER + LAND + REST);
            if (connect.length) lens[0] = Math.max(lens[0], linksAt + (connect.length - 1) * LINK_STAGGER + LAND + REST);
        }
        let end = at;
        const beats = lens.map((ms) => { const b = { start: end, ms }; end += ms; return b; });
        steps.push({ start: at, ms: end - at, beats });
        at = end;
    });
    return { total: at, steps, flow, enter, drawn, cuts, resources, cells: buildCells(flow, steps) };
}

export function stepAt(tl, t) {
    let i = 0;
    while (i + 1 < tl.steps.length && tl.steps[i + 1].start <= t) i++;
    return i;
}

// Window [from, to] of a beat's effect, as fractions of the beat length.
function effectWindow(beat) {
    const { send, effect } = beat;
    if (!effect) return null;
    return [send ? (send.lost ? 0.38 : 0.6) : 0, 1];
}

export function restTime(tl, i) {
    const { beats } = tl.steps[i], { start, ms } = beats[beats.length - 1], w = effectWindow(withSend(beatsOf(tl.flow.steps[i]).at(-1)));
    // No effect: the last ms of the step, since start + ms already belongs to the next step.
    const r = w ? start + (ms * (w[0] + w[1])) / 2 : start + ms - 1, { start: s0, ms: sMs } = tl.steps[i];
    // Never mid-shift or mid-arc: wait for the cell motion of the step to end.
    return Math.max(r, Math.min(tl.cells.stepEnd[i], s0 + sMs - 1));
}

export function sceneAt(tl, time) {
    const t = clamp(time, 0, tl.total), i = stepAt(tl, t), s = tl.flow.steps[i], { beats } = tl.steps[i];
    let k = 0;
    while (k + 1 < beats.length && beats[k + 1].start <= t) k++;
    const { start, ms } = beats[k], b = withSend(beatsOf(s)[k]), p = (t - start) / ms;
    const nodes = {}, links = {}, resources = {};

    for (const n of tl.flow.nodes) nodes[n.id] = { enter: segValue(tl.enter[n.id], t), state: null, stateT: 0, stateLabel: null };
    for (const l of tl.flow.links) {
        const id = `${l.from}-${l.to}`, d = segValue(tl.drawn[id], t);
        const lastCut = Math.max(-1, ...tl.cuts[id].filter((c) => c <= t));
        const reconnected = tl.drawn[id].some((g) => g.v0 === 0 && g.t0 > lastCut && g.t0 <= t);
        links[id] = { drawn: d, removing: lastCut >= 0 && d > 0 && !reconnected, flow: null };
    }
    for (const [id, list] of Object.entries(tl.resources)) {
        const cur = list.filter((r) => r.t <= t).pop();
        if (cur) resources[id] = cur.label;
    }

    let dot = null;
    if (b.send) {
        const { from, to, kind, lost } = b.send;
        const id = [`${from}-${to}`, `${to}-${from}`].find((k) => links[k]);
        const reverse = id !== `${from}-${to}`, span = lost ? 0.4 : 0.6;
        // A lost dot halts at 0.55 and fades out between 40% and 70% of the step.
        const gone = lost ? 0.7 : span;
        if (p < gone) {
            const fade = lost ? clamp((p - span) / (gone - span), 0, 1) : 0;
            dot = { link: id, reverse, at: lost ? Math.min(p / span, 1) * 0.55 : p / span, kind, lost: !!lost, fade };
            links[id].flow = { kind, reverse };
        }
    }
    const w = effectWindow(b);
    if (w) {
        const q = (p - w[0]) / (w[1] - w[0]);
        if (q >= 0 && q <= 1) Object.assign(nodes[b.effect.node], { state: b.effect.state, stateT: q, stateLabel: b.effect.label ?? null });
    }
    return { step: i, nodes, links, dot, resources, ...cellsAt(tl.cells, t) };
}
