// Pure cell model for lesson flow diagrams: items in the slots of row trays, as functions of time.
import { linkSegment, project, rowSlot } from "./geometry.mjs";

export const LAND = 650, SHIFT = 500, ARC = 900, RECV = 500, REST = 300, LIFT = 36;
const ACTIONS = ["push", "pop", "put", "clear", "move", "mark"];

// A push `from` / pop `to` a node implies the dot that carries it.
export function withSend(b) {
    if (b.send) return b;
    if (b.push?.from) return { ...b, send: { from: b.push.from, to: b.push.row, kind: "evt" } };
    if (b.pop?.to) return { ...b, send: { from: b.pop.row, to: b.pop.to, kind: "evt" } };
    return b;
}

// Least duration a beat needs for its cell motion; 0 for a beat without cell actions. `base` is round 1's baseMs.
export function cellMs(b, base) {
    if (!ACTIONS.some((k) => b[k])) return 0;
    const wait = b.push?.from || b.pop?.to ? 0.6 * base : 0;   // the drop or lift starts when the dot lands
    return wait + Math.max(b.move ? ARC : 0, b.push || b.put ? LAND : 0, b.pop || b.clear ? SHIFT : 0) + REST;
}

const lerp = (a, b, p) => a + (b - a) * Math.min(1, Math.max(0, p));
const prog = (s, t) => (s.t1 > s.t0 ? lerp(0, 1, (t - s.t0) / (s.t1 - s.t0)) : 1);
const latest = (list, t) => list.reduce((r, s) => (s.t0 <= t ? s : r), null);
const val = (segs, t) => { const s = latest(segs, t); return s ? lerp(s.v0, s.v1, prog(s, t)) : 0; };
const dims = (r) => (Array.isArray(r.size) ? r.size : [r.size, 1]);
const cellOf = (r, i) => [i % dims(r)[0], Math.floor(i / dims(r)[0])];
const idxOf = (r, k) => (Array.isArray(k) ? k[0] + k[1] * dims(r)[0] : k);

export function buildCells(flow, steps) {
    const rows = Object.fromEntries((flow.rows ?? []).map((r) => [r.id, r])), itemIds = new Set((flow.items ?? []).map((i) => i.id));
    const occ = Object.fromEntries(Object.keys(rows).map((id) => [id, []])), where = {}, live = new Set();
    const out = { rows: Object.keys(rows), items: {}, holds: [], stepEnd: [] };
    const row = (id) => rows[id] ?? (() => { throw new Error(`unknown row "${id}"`); })();
    const item = (id) => { if (!itemIds.has(id)) throw new Error(`unknown item "${id}"`); return (out.items[id] ??= { enter: [], leave: [], pos: [], arc: [], tone: [], state: [], holds: [] }); };
    const onStage = (id) => where[id] ?? (() => { throw new Error(`item "${id}" is not on stage`); })();
    const free = (id) => { const a = occ[id], r = row(id); const i = a.findLastIndex(Boolean) + 1; if (i >= dims(r)[0] * dims(r)[1]) throw new Error(`row "${id}" is full`); return i; };

    // Item takes slot i of a row: its position and tone from t, its recv ring from tr.
    const land = (id, rid, i, t, tr, tone) => {
        const r = row(rid), q = item(id), p = cellOf(r, i);
        occ[rid][i] = id; where[id] = { row: rid, idx: i };
        q.pos.push({ t0: t, t1: t, row: rid, grid: Array.isArray(r.size), from: p, to: p });
        q.tone.push({ t0: t, tone: tone ?? r.tone });
        q.state.push({ t0: tr, t1: tr + RECV, state: "recv", label: null });
    };
    const drop = (id, rid, i, t) => { land(id, rid, i, t, t + LAND); out.items[id].enter.push({ t0: t, t1: t + LAND, v0: 0, v1: 1 }); out.items[id].leave.push({ t0: t, t1: t, v0: 0, v1: 0 }); return t + LAND; };
    const lift = (id, t) => { out.items[id].leave.push({ t0: t, t1: t + SHIFT, v0: 0, v1: 1 }); delete where[id]; };
    // Everything behind slot i moves one slot toward the head.
    const close = (rid, i, t) => {
        const a = occ[rid], r = rows[rid];
        a[i] = null;
        for (let j = i + 1; j < a.length; j++) if (a[j]) {
            const id = a[j];
            a[j - 1] = id; a[j] = null; where[id].idx = j - 1;
            out.items[id].pos.push({ t0: t, t1: t + SHIFT, row: rid, grid: Array.isArray(r.size), from: cellOf(r, j), to: cellOf(r, j - 1) });
        }
    };

    (flow.steps ?? []).forEach((s, i) => {
        (s.connect ?? []).forEach((id) => live.add(id));
        const st = steps[i];
        let end = 0;
        if (s.hold) {
            const { row: rid, label } = s.hold, t0 = st.start, t1 = st.start + st.ms;
            row(rid);
            occ[rid].filter(Boolean).slice(1).forEach((id, n) => out.items[id].holds.push({ t0, t1, label: n === 0 ? label : null }));
            out.holds.push({ row: rid, t0, t1, label });
        }
        beatsOf(s).map(withSend).forEach((b, k) => {
            const { start, ms } = st.beats[k], dot = start + 0.6 * ms;
            if (b.pop) {
                row(b.pop.row); const a = occ[b.pop.row], h = a.findIndex(Boolean), t = b.pop.to ? dot : start;
                if (h < 0) throw new Error(`pop: row "${b.pop.row}" is empty`);
                lift(a[h], t); close(b.pop.row, h, t); end = Math.max(end, t + SHIFT);
            }
            if (b.move) {
                const { item: id, row: rid, slot, tone } = b.move, w = onStage(id), src = row(w.row), dst = row(rid), from = cellOf(src, w.idx), t1 = start + ARC;
                close(w.row, w.idx, start);
                const di = slot != null ? idxOf(dst, slot) : free(rid);
                if (occ[rid][di]) throw new Error(`move: slot is taken in "${rid}"`);
                const l = flow.links.find((x) => (x.from === w.row && x.to === rid) || (x.from === rid && x.to === w.row));
                const link = l && live.has(`${l.from}-${l.to}`) ? `${l.from}-${l.to}` : null, seg = link && linkSegment(src, dst);
                item(id).arc.push({ t0: start, t1, link, from: project(rowSlot(src, from)), to: project(rowSlot(dst, cellOf(dst, di))), via: seg ? [{ x: seg.x1, y: seg.y1 }, { x: seg.x2, y: seg.y2 }] : [], lift: link ? 0 : LIFT });
                land(id, rid, di, t1, t1, tone); end = Math.max(end, t1);
            }
            if (b.clear) {
                const r = row(b.clear.row), id = occ[b.clear.row][idxOf(r, b.clear.slot)];
                if (!id) throw new Error(`clear: slot is empty in "${b.clear.row}"`);
                occ[b.clear.row][idxOf(r, b.clear.slot)] = null; lift(id, start); end = Math.max(end, start + SHIFT);
            }
            if (b.put) {
                const { row: rid, slot, item: id } = b.put, ix = idxOf(row(rid), slot);
                if (occ[rid][ix]) throw new Error(`put: slot is taken in "${rid}"`);
                if (where[id]) throw new Error(`put: item "${id}" is already on stage`);
                item(id); end = Math.max(end, drop(id, rid, ix, start));
            }
            if (b.push) {
                const { row: rid, item: id, from } = b.push;
                if (where[id]) throw new Error(`push: item "${id}" is already on stage`);
                item(id); end = Math.max(end, drop(id, rid, free(rid), from ? dot : start));
            }
            if (b.mark) {
                const { item: id, state, label, tone } = b.mark, q = item(id);
                onStage(id);
                // Same window as a round 1 effect: after the dot lands when the beat sends.
                q.state.push({ t0: start + ms * (b.send ? (b.send.lost ? 0.38 : 0.6) : 0), t1: start + ms, state, label: label ?? null });
                if (tone) q.tone.push({ t0: start, tone });
            }
        });
        out.stepEnd.push(end);
        (s.disconnect ?? []).forEach((id) => live.delete(id));
    });
    return out;
}

export function cellsAt(c, t) {
    const items = {}, hold = Object.fromEntries(c.rows.map((id) => [id, null]));
    for (const h of c.holds) if (h.t0 <= t && t < h.t1) hold[h.row] = h.label;
    for (const [id, q] of Object.entries(c.items)) {
        const ps = latest(q.pos, t);
        if (!ps) continue;
        const p = prog(ps, t), slot = ps.from.map((v, n) => lerp(v, ps.to[n], p)), a = q.arc.find((x) => x.t0 <= t && t < x.t1);
        const on = (x) => x.t0 <= t && t < x.t1, h = q.holds.find(on), act = q.state.filter(on), w = act.find((x) => x.state === "recv") ?? act.pop() ?? (h && { ...h, state: "work" });
        items[id] = {
            row: ps.row, slot: ps.grid ? slot : slot[0], enter: val(q.enter, t), leave: val(q.leave, t),
            arc: a ? { t: (t - a.t0) / (a.t1 - a.t0), link: a.link, from: a.from, to: a.to, via: a.via, lift: a.lift } : null,
            tone: latest(q.tone, t).tone, state: w?.state ?? null, stateT: w ? prog(w, t) : 0, stateLabel: w?.label ?? null,
        };
    }
    return { items, hold };
}

export const beatsOf = (s) => s.beats ?? [s];
