// Validation and translation of lesson flow definitions. Pure: no DOM, no clock.
import { beatsOf, buildCells, cellMs, withSend } from "./cells.mjs";
import { MAX_WIDTH, endPoint, linkSegment, outline, trayOutline, viewBox } from "./geometry.mjs";
import { translateTimeline, validateTimeline } from "./lanes.mjs";
import { placeTags } from "./tags.mjs";

export const NODE_KINDS = ["service", "store", "queue", "actor"];
export const LINK_KINDS = ["http", "sql", "event", "job"];
export const RESOURCE_KINDS = ["table", "topic"];
export const SEND_KINDS = ["req", "res", "evt"];
export const STATES = ["recv", "work", "ok", "err"];
export const ICONS = ["globe", "repeat", "wallet", "server", "cpu", "mail", "lock", "clock", "search"];
export const TONES = [...LINK_KINDS, "muted"];
// A mark or move may also tint an item red until it moves on; a row is never red.
const ITEM_TONES = [...TONES, "err"];
export const DIRS = ["+x", "-x", "+y", "-y"];
export const MAX_SLOTS = 8, MAX_GRID_ROWS = 4, MAX_ITEM = 6;

const MIN_ARROW = 40, MAX_LABEL = 15, MAX_EFFECT = 24;
const CELL_ACTIONS = ["push", "pop", "put", "clear", "move", "mark"];

// Convex polygons overlap unless some edge normal separates them (touching does not count).
function overlap(p, q) {
    const axes = [p, q].flatMap((poly) => poly.map(([x, y], i) => { const [x2, y2] = poly[(i + 1) % poly.length]; return [y2 - y, x - x2]; }));
    return !axes.some(([ax, ay]) => {
        const a = p.map(([x, y]) => x * ax + y * ay), b = q.map(([x, y]) => x * ax + y * ay);
        return Math.max(...a) <= Math.min(...b) || Math.max(...b) <= Math.min(...a);
    });
}

export function validateFlow(flow, name) {
    const fail = (msg) => { throw new Error(`flow "${name}": ${msg}`); };
    const oneOf = (list, what, v) => { if (v !== undefined && !list.includes(v)) fail(`unknown ${what} "${v}"`); };
    const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

    // 0. shape: later checks assume these hold
    if (!isObj(flow)) fail("is not an object");
    if (flow.type === "timeline") return validateTimeline(flow, name);
    for (const key of ["nodes", "links", "steps"]) if (!Array.isArray(flow[key])) fail(`${key} must be an array`);
    for (const key of ["rows", "items"]) if (flow[key] !== undefined && !Array.isArray(flow[key])) fail(`${key} must be an array`);
    flow.nodes.forEach((n, i) => {
        if (!isObj(n)) fail(`node ${i} is not an object`);
        // ids build link ids ("a-b") and url(#...) references, so no "-" or spaces
        if (typeof n.id !== "string" || !/^[A-Za-z]\w*$/.test(n.id)) fail(`node id "${n.id}" must start with a letter and hold only letters, digits and _`);
        if (!Array.isArray(n.at) || n.at.length !== 2 || !n.at.every(Number.isInteger)) fail(`node "${n.id}": at must be [gx, gy]`);
    });
    const rows = flow.rows ?? [], items = flow.items ?? [];
    rows.forEach((r, i) => {
        if (!isObj(r)) fail(`row ${i} is not an object`);
        if (typeof r.id !== "string" || !/^[A-Za-z]\w*$/.test(r.id)) fail(`row id "${r.id}" must start with a letter and hold only letters, digits and _`);
        if (!Array.isArray(r.at) || r.at.length !== 2 || !r.at.every((v) => Number.isFinite(v) && Number.isInteger(v * 2))) fail(`row "${r.id}": at must be [gx, gy] in half grid units`);
    });
    items.forEach((it, i) => { if (!isObj(it) || typeof it.id !== "string" || !it.id) fail(`item ${i} needs an id`); });
    flow.links.forEach((l, i) => { if (!isObj(l)) fail(`link ${i} is not an object`); });
    flow.steps.forEach((s, i) => {
        if (!isObj(s)) fail(`step ${i} is not an object`);
        if (s.beats !== undefined) {
            if (!Array.isArray(s.beats) || !s.beats.length) fail(`step ${i}: beats must not be empty`);
            s.beats.forEach((b, k) => { if (!isObj(b)) fail(`step ${i}: beat ${k} is not an object`); });
            for (const key of [...CELL_ACTIONS, "send", "effect"]) if (s[key] !== undefined) fail(`step ${i}: "${key}" must go inside a beat when the step has beats`);
        }
        beatsOf(s).forEach((b) => {
            if (b !== s && b.hold !== undefined) fail(`step ${i}: hold is a step-level key`);
            for (const key of ["send", "effect", ...CELL_ACTIONS]) {
                if (Array.isArray(b[key])) fail(`step ${i}: one ${key} per beat`);
                if (b[key] !== undefined && !isObj(b[key])) fail(`step ${i}: ${key} must be an object`);
            }
        });
        if (s.hold !== undefined && !isObj(s.hold)) fail(`step ${i}: hold must be an object`);
    });
    const steps = flow.steps;

    // 1. kinds
    for (const n of flow.nodes) {
        if (!n.kind) fail(`node "${n.id}" has no kind`);
        oneOf(NODE_KINDS, "node kind", n.kind); oneOf(ICONS, "icon", n.icon); oneOf(RESOURCE_KINDS, "resource kind", n.resource?.kind);
        if (n.kind === "actor" && n.resource) fail(`node "${n.id}": an actor has no resource`);
    }
    for (const l of flow.links) { if (!l.kind) fail(`link "${l.from}-${l.to}" has no kind`); oneOf(LINK_KINDS, "link kind", l.kind); }
    steps.forEach((s, i) => beatsOf(s).forEach((b) => {
        if (b.send && !b.send.kind) fail(`step ${i}: send has no kind`);
        oneOf(SEND_KINDS, "send kind", b.send?.kind); oneOf(STATES, "state", b.effect?.state);
        if (b.mark) { if (!b.mark.state) fail(`step ${i}: mark has no state`); oneOf(STATES, "state", b.mark.state); oneOf(ITEM_TONES, "tone", b.mark.tone); }
        oneOf(ITEM_TONES, "tone", b.move?.tone);
    }));

    // 2. nodes, rows, items, cells, steps present
    const nodes = new Map(), cells = new Map(), ends = new Map(), itemIds = new Set();
    for (const n of flow.nodes) {
        if (nodes.has(n.id)) fail(`duplicate node id "${n.id}"`);
        nodes.set(n.id, n); ends.set(n.id, n);
        const cell = n.at.join(",");
        if (cells.has(cell)) fail(`nodes "${cells.get(cell)}" and "${n.id}" share cell ${cell}`);
        cells.set(cell, n.id);
    }
    for (const r of rows) {
        if (ends.has(r.id)) fail(`duplicate id "${r.id}"`);
        ends.set(r.id, r);
        if (!r.label) fail(`row "${r.id}" has no label`);
        if (!r.tone) fail(`row "${r.id}" has no tone`);
        oneOf(TONES, "tone", r.tone); oneOf(DIRS, "dir", r.dir ?? "?");
        const [c, g] = Array.isArray(r.size) ? r.size : [r.size, 1];
        if (!Number.isInteger(c) || !Number.isInteger(g) || c < 1 || g < 1 || (Array.isArray(r.size) && r.size.length !== 2)) fail(`row "${r.id}": size must be n or [cols, rows]`);
        if (c > MAX_SLOTS) fail(`row "${r.id}": at most ${MAX_SLOTS} slots along a row`);
        if (g > MAX_GRID_ROWS) fail(`row "${r.id}": at most ${MAX_GRID_ROWS} rows in a grid`);
    }
    for (const it of items) {
        if (!/^[A-Za-z]\w*$/.test(it.id)) fail(`item id "${it.id}" must start with a letter and hold only letters, digits and _`);
        if (itemIds.has(it.id)) fail(`duplicate item id "${it.id}"`);
        itemIds.add(it.id);
        if (!it.label) fail(`item "${it.id}" has no label`);
        if (it.label.length > MAX_ITEM) fail(`item label "${it.label}" is longer than ${MAX_ITEM} characters`);
    }
    if (!steps.length) fail("has no steps");
    steps.forEach((s, i) => beatsOf(s).concat(s).forEach((b) => { if (b.ms !== undefined && !(Number.isFinite(b.ms) && b.ms > 0)) fail(`step ${i}: ms must be a positive number`); }));
    for (const n of flow.nodes) if (!n.label) fail(`node "${n.id}" has no label`);
    // a tray must not sit on another tray or a block
    const shapes = [...flow.nodes.map((n) => [n.id, outline(n), false]), ...rows.map((r) => [r.id, trayOutline(r), true])];
    shapes.forEach(([a, pa, ta], i) => shapes.slice(i + 1).forEach(([b, pb, tb]) => {
        if ((ta || tb) && overlap(pa, pb)) fail(`"${a}" and "${b}" overlap`);
    }));
    // wider than this, a 702 px lesson column shrinks the text below a readable size
    const width = Math.round(viewBox(flow.nodes, rows).width);
    if (width > MAX_WIDTH) fail(`too wide (${width} > ${MAX_WIDTH} units): keep the gx - gy span at most 6`);

    // 3. label length
    for (const n of flow.nodes) if (n.label.length > MAX_LABEL) fail(`label "${n.label}" is longer than ${MAX_LABEL} characters`);
    // labels the picture draws: a missing one would throw in placeTags or show a raw id
    for (const l of flow.links) if (!l.label) fail(`link "${l.from}-${l.to}" has no label`);
    for (const n of flow.nodes) if (n.resource && !n.resource.label) fail(`node "${n.id}": resource has no label`);
    const short = (i, what, label) => { if (label.length > MAX_EFFECT) fail(`step ${i}: ${what} label "${label}" is longer than ${MAX_EFFECT} characters`); };
    steps.forEach((s, i) => {
        beatsOf(s).forEach((b) => {
            if (b.effect) { if (!b.effect.label) fail(`step ${i}: effect has no label`); short(i, "effect", b.effect.label); }
            if (b.mark?.label) short(i, "mark", b.mark.label);
        });
        if (s.hold) { if (!s.hold.label) fail(`step ${i}: hold has no label`); short(i, "hold", s.hold.label); }
    });

    // 4. links
    const links = new Map();
    for (const l of flow.links) {
        const id = `${l.from}-${l.to}`;
        for (const end of [l.from, l.to]) if (!ends.has(end)) fail(`link "${id}" has unknown node "${end}"`);
        if (links.has(id)) fail(`duplicate link id "${id}"`);
        links.set(id, l);
        const a = ends.get(l.from), b = ends.get(l.to), pa = endPoint(a), pb = endPoint(b);
        const { x1, y1, x2, y2 } = linkSegment(a, b), d = Math.hypot(pb.x - pa.x, pb.y - pa.y);
        if (((x2 - x1) * (pb.x - pa.x) + (y2 - y1) * (pb.y - pa.y)) / d < MIN_ARROW) fail(`link "${id}" has no room for an arrow`);
    }

    // 5. captions
    steps.forEach((s, i) => { if (!s.caption) fail(`step ${i} has no caption`); });

    // 6. unknown ids
    const row = new Map(rows.map((r) => [r.id, r]));
    steps.forEach((s, i) => {
        const node = (id) => { if (!nodes.has(id)) fail(`step ${i}: unknown node "${id}"`); };
        const link = (id) => { if (!links.has(id)) fail(`step ${i}: unknown link "${id}"`); };
        const end = (id) => { if (!ends.has(id)) fail(`step ${i}: unknown node "${id}"`); };
        const rowOf = (id) => { if (!row.has(id)) fail(`step ${i}: unknown row "${id}"`); return row.get(id); };
        const item = (id) => { if (!itemIds.has(id)) fail(`step ${i}: unknown item "${id}"`); };
        // a slot is a flat index or [col, row], inside the row's size
        const slot = (r, k) => {
            const [c, g] = Array.isArray(r.size) ? r.size : [r.size, 1];
            const ok = Array.isArray(k) ? k.length === 2 && k.every(Number.isInteger) && k[0] >= 0 && k[0] < c && k[1] >= 0 && k[1] < g : Number.isInteger(k) && k >= 0 && k < c * g;
            if (!ok) fail(`step ${i}: slot ${JSON.stringify(k)} is outside row "${r.id}" (size ${JSON.stringify(r.size)})`);
        };
        (s.add ?? []).forEach(node); (s.remove ?? []).forEach(node); (s.connect ?? []).forEach(link); (s.disconnect ?? []).forEach(link);
        Object.keys(s.resource ?? {}).forEach(node);
        if (s.hold) rowOf(s.hold.row);
        beatsOf(s).map(withSend).forEach((b) => {
            if (b.push) rowOf(b.push.row);
            if (b.pop) rowOf(b.pop.row);
            if (b.send) { end(b.send.from); end(b.send.to); }
            if (b.effect) node(b.effect.node);
            if (b.push) item(b.push.item);
            if (b.put) { slot(rowOf(b.put.row), b.put.slot); item(b.put.item); }
            if (b.clear) slot(rowOf(b.clear.row), b.clear.slot);
            if (b.move) { item(b.move.item); const r = rowOf(b.move.row); if (b.move.slot != null) slot(r, b.move.slot); }
            if (b.mark) item(b.mark.item);
        });
    });

    // 7. walk the steps; rows are always on stage
    const present = new Set(rows.map((r) => r.id)), connected = new Set();
    steps.forEach((s, i) => {
        (s.add ?? []).forEach((id) => present.add(id));
        (s.connect ?? []).forEach((id) => {
            const { from, to } = links.get(id);
            if (!present.has(from) || !present.has(to)) fail(`step ${i}: link "${id}" connects a node not on stage`);
            connected.add(id);
        });
        const onStage = (id) => { if (!present.has(id)) fail(`step ${i}: node "${id}" is not on stage`); };
        beatsOf(s).forEach((raw, k, all) => {
            const b = withSend(raw);
            if ((raw.send ? 1 : 0) + (raw.push?.from ? 1 : 0) + (raw.pop?.to ? 1 : 0) > 1) fail(`step ${i}: one send per beat`);
            if (b.send) {
                const { from, to } = b.send;
                onStage(from); onStage(to);
                const fwd = connected.has(`${from}-${to}`), back = connected.has(`${to}-${from}`);
                if (!fwd && !back) fail(`step ${i}: no connected link between "${from}" and "${to}"`);
                if (!fwd && !links.get(`${to}-${from}`).both) fail(`step ${i}: link "${to}-${from}" is one-way`);
            }
            if (b.effect) onStage(b.effect.node);
            // The beat's length: the step's ms split evenly, else its own, else round 1's default (always long enough).
            const len = s.ms != null ? s.ms / all.length : b.ms;
            if (len != null && cellMs(b, len) > len) fail(`step ${i}: ms ${len} is shorter than its cell motion (${Math.ceil(cellMs(b, len))} ms)`);
        });
        // Cuts and removals come last: a send drawn in the same step still runs before they fade.
        (s.disconnect ?? []).forEach((id) => connected.delete(id));
        (s.remove ?? []).forEach((id) => {
            const still = [...connected].find((lid) => { const { from, to } = links.get(lid); return from === id || to === id; });
            if (still) fail(`step ${i}: node "${id}" still has connected link "${still}"`);
            present.delete(id);
        });
    });

    // 7b. walk the cells: occupancy decides full / empty / taken / not on stage. The first step that throws names itself.
    if (rows.length) {
        const timing = steps.map((s) => ({ start: 0, ms: 1000, beats: beatsOf(s).map(() => ({ start: 0, ms: 1000 })) }));
        for (let i = 0; i < steps.length; i++) {
            try { buildCells({ ...flow, steps: steps.slice(0, i + 1) }, timing); } catch (e) { fail(`step ${i}: ${e.message}`); }
        }
    }

    // 8. tags
    const [spot] = placeTags(flow).unplaced;
    if (spot) fail(`no free spot for ${spot}`);
    return flow;
}

export function translateFlow(flow, text, locale, name) {
    if (flow?.type === "timeline") return translateTimeline(flow, text, locale, name);
    if (text === null || typeof text !== "object" || Array.isArray(text)) throw new Error(`flow "${name}" (${locale}): text must be an object`);
    const out = structuredClone(flow), keep = new Set(flow.keep ?? []), used = new Set();
    const tr = (key, en) => {
        if (key in text) { used.add(key); return text[key]; }
        if (keep.has(en)) return en;
        throw new Error(`flow "${name}" (${locale}): no translation for "${key}"`);
    };
    const set = (obj, field, key) => { if (obj[field] !== undefined) obj[field] = tr(key, obj[field]); };

    set(out, "title", "title");
    for (const n of out.nodes) {
        set(n, "label", `nodes.${n.id}`);
        if (n.resource) set(n.resource, "label", `resources.${n.id}`);
    }
    for (const r of out.rows ?? []) set(r, "label", `rows.${r.id}`);
    for (const it of out.items ?? []) set(it, "label", `items.${it.id}`);
    for (const l of out.links) set(l, "label", `links.${l.from}-${l.to}`);
    out.steps.forEach((s, i) => {
        set(s, "caption", `steps.${i}.caption`);
        if (s.hold) set(s.hold, "label", `steps.${i}.hold`);
        // A step without beats is its own beat, with round 1's key.
        (s.beats ?? [s]).forEach((b, j) => {
            const key = s.beats ? `steps.${i}.beats.${j}` : `steps.${i}`;
            if (b.effect) set(b.effect, "label", `${key}.effect`);
            if (b.mark) set(b.mark, "label", `${key}.mark`);
        });
        for (const id of Object.keys(s.resource ?? {})) set(s.resource, id, `steps.${i}.resource.${id}`);
    });
    for (const key of Object.keys(text)) if (!used.has(key)) throw new Error(`flow "${name}" (${locale}): unknown key "${key}"`);
    return out;
}
