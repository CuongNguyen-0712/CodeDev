// Validation and translation of lesson flow definitions. Pure: no DOM, no clock.
import { linkSegment, project, viewBox } from "./geometry.mjs";
import { placeTags } from "./tags.mjs";

export const NODE_KINDS = ["service", "store", "queue", "actor"];
export const LINK_KINDS = ["http", "sql", "event", "job"];
export const RESOURCE_KINDS = ["table", "topic"];
export const SEND_KINDS = ["req", "res", "evt"];
export const STATES = ["recv", "work", "ok", "err"];
export const ICONS = ["globe", "repeat", "wallet", "server", "cpu", "mail", "lock", "clock", "search"];

const MIN_ARROW = 40, MAX_LABEL = 15, MAX_EFFECT = 24, MAX_WIDTH = 870;

export function validateFlow(flow, name) {
    const fail = (msg) => { throw new Error(`flow "${name}": ${msg}`); };
    const oneOf = (list, what, v) => { if (v !== undefined && !list.includes(v)) fail(`unknown ${what} "${v}"`); };
    const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

    // 0. shape: later checks assume these hold
    if (!isObj(flow)) fail("is not an object");
    for (const key of ["nodes", "links", "steps"]) if (!Array.isArray(flow[key])) fail(`${key} must be an array`);
    flow.nodes.forEach((n, i) => {
        if (!isObj(n)) fail(`node ${i} is not an object`);
        // ids build link ids ("a-b") and url(#...) references, so no "-" or spaces
        if (typeof n.id !== "string" || !/^[A-Za-z]\w*$/.test(n.id)) fail(`node id "${n.id}" must start with a letter and hold only letters, digits and _`);
        if (!Array.isArray(n.at) || n.at.length !== 2 || !n.at.every(Number.isInteger)) fail(`node "${n.id}": at must be [gx, gy]`);
    });
    flow.links.forEach((l, i) => { if (!isObj(l)) fail(`link ${i} is not an object`); });
    flow.steps.forEach((s, i) => { if (!isObj(s)) fail(`step ${i} is not an object`); });
    const steps = flow.steps;

    // 1. kinds
    for (const n of flow.nodes) {
        if (!n.kind) fail(`node "${n.id}" has no kind`);
        oneOf(NODE_KINDS, "node kind", n.kind); oneOf(ICONS, "icon", n.icon); oneOf(RESOURCE_KINDS, "resource kind", n.resource?.kind);
        if (n.kind === "actor" && n.resource) fail(`node "${n.id}": an actor has no resource`);
    }
    for (const l of flow.links) { if (!l.kind) fail(`link "${l.from}-${l.to}" has no kind`); oneOf(LINK_KINDS, "link kind", l.kind); }
    steps.forEach((s, i) => {
        if (s.send && !s.send.kind) fail(`step ${i}: send has no kind`);
        oneOf(SEND_KINDS, "send kind", s.send?.kind); oneOf(STATES, "state", s.effect?.state);
    });

    // 2. nodes, cells, steps present
    const nodes = new Map(), cells = new Map();
    for (const n of flow.nodes) {
        if (nodes.has(n.id)) fail(`duplicate node id "${n.id}"`);
        nodes.set(n.id, n);
        const cell = n.at.join(",");
        if (cells.has(cell)) fail(`nodes "${cells.get(cell)}" and "${n.id}" share cell ${cell}`);
        cells.set(cell, n.id);
    }
    if (!steps.length) fail("has no steps");
    steps.forEach((s, i) => { if (s.ms !== undefined && !(Number.isFinite(s.ms) && s.ms > 0)) fail(`step ${i}: ms must be a positive number`); });
    for (const n of flow.nodes) if (!n.label) fail(`node "${n.id}" has no label`);
    // wider than this, a 702 px lesson column shrinks the text below a readable size
    const width = Math.round(viewBox(flow.nodes).width);
    if (width > MAX_WIDTH) fail(`too wide (${width} > ${MAX_WIDTH} units): keep the gx - gy span at most 6`);

    // 3. label length
    for (const n of flow.nodes) if (n.label.length > MAX_LABEL) fail(`label "${n.label}" is longer than ${MAX_LABEL} characters`);
    // labels the picture draws: a missing one would throw in placeTags or show a raw id
    for (const l of flow.links) if (!l.label) fail(`link "${l.from}-${l.to}" has no label`);
    for (const n of flow.nodes) if (n.resource && !n.resource.label) fail(`node "${n.id}": resource has no label`);
    steps.forEach((s, i) => {
        if (!s.effect) return;
        if (!s.effect.label) fail(`step ${i}: effect has no label`);
        if (s.effect.label.length > MAX_EFFECT) fail(`step ${i}: effect label "${s.effect.label}" is longer than ${MAX_EFFECT} characters`);
    });

    // 4. links
    const links = new Map();
    for (const l of flow.links) {
        const id = `${l.from}-${l.to}`;
        for (const end of [l.from, l.to]) if (!nodes.has(end)) fail(`link "${id}" has unknown node "${end}"`);
        if (links.has(id)) fail(`duplicate link id "${id}"`);
        links.set(id, l);
        const a = nodes.get(l.from), b = nodes.get(l.to), pa = project(a.at), pb = project(b.at);
        const { x1, y1, x2, y2 } = linkSegment(a, b), d = Math.hypot(pb.x - pa.x, pb.y - pa.y);
        if (((x2 - x1) * (pb.x - pa.x) + (y2 - y1) * (pb.y - pa.y)) / d < MIN_ARROW) fail(`link "${id}" has no room for an arrow`);
    }

    // 5. captions
    steps.forEach((s, i) => { if (!s.caption) fail(`step ${i} has no caption`); });

    // 6. unknown ids
    steps.forEach((s, i) => {
        const node = (id) => { if (!nodes.has(id)) fail(`step ${i}: unknown node "${id}"`); };
        const link = (id) => { if (!links.has(id)) fail(`step ${i}: unknown link "${id}"`); };
        (s.add ?? []).forEach(node); (s.remove ?? []).forEach(node); (s.connect ?? []).forEach(link); (s.disconnect ?? []).forEach(link);
        if (s.send) { node(s.send.from); node(s.send.to); }
        if (s.effect) node(s.effect.node);
        Object.keys(s.resource ?? {}).forEach(node);
    });

    // 7. walk the steps
    const present = new Set(), connected = new Set();
    steps.forEach((s, i) => {
        (s.add ?? []).forEach((id) => present.add(id));
        (s.connect ?? []).forEach((id) => {
            const { from, to } = links.get(id);
            if (!present.has(from) || !present.has(to)) fail(`step ${i}: link "${id}" connects a node not on stage`);
            connected.add(id);
        });
        const onStage = (id) => { if (!present.has(id)) fail(`step ${i}: node "${id}" is not on stage`); };
        if (s.send) {
            const { from, to } = s.send;
            onStage(from); onStage(to);
            const fwd = connected.has(`${from}-${to}`), back = connected.has(`${to}-${from}`);
            if (!fwd && !back) fail(`step ${i}: no connected link between "${from}" and "${to}"`);
            if (!fwd && !links.get(`${to}-${from}`).both) fail(`step ${i}: link "${to}-${from}" is one-way`);
        }
        if (s.effect) onStage(s.effect.node);
        // Cuts and removals come last: a send drawn in the same step still runs before they fade.
        (s.disconnect ?? []).forEach((id) => connected.delete(id));
        (s.remove ?? []).forEach((id) => {
            const still = [...connected].find((lid) => { const { from, to } = links.get(lid); return from === id || to === id; });
            if (still) fail(`step ${i}: node "${id}" still has connected link "${still}"`);
            present.delete(id);
        });
    });

    // 8. tags
    const [spot] = placeTags(flow).unplaced;
    if (spot) fail(`no free spot for ${spot}`);
    return flow;
}

export function translateFlow(flow, text, locale, name) {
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
    for (const l of out.links) set(l, "label", `links.${l.from}-${l.to}`);
    out.steps.forEach((s, i) => {
        set(s, "caption", `steps.${i}.caption`);
        if (s.effect) set(s.effect, "label", `steps.${i}.effect`);
        for (const id of Object.keys(s.resource ?? {})) set(s.resource, id, `steps.${i}.resource.${id}`);
    });
    for (const key of Object.keys(text)) if (!used.has(key)) throw new Error(`flow "${name}" (${locale}): unknown key "${key}"`);
    return out;
}
