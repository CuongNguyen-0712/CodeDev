"use client";

import { CELL, U, project, rowSlot, trayOutline } from "@/lib/flow/geometry.mjs";
import { LIFT } from "@/lib/flow/cells.mjs";
import Block3d, { Tag, ease, mixed, rpoly } from "./flowBlock3d";

// Row trays, the items standing in them and the row tags: the cells of a flow, drawn with the round 1 block (flowBlock3d.jsx).
const ITEM_DROP = 130;

// What an item shows during a jump: on both sides it keeps drawing from the new scene; on one side only it fades. A lifted item (leave 1) counts as absent.
const present = (it) => (it && it.leave < 1 ? it.enter : 0);

// Ground point, lift and sort depth of an item now. A move follows the link's polyline, or a free arc raised by `lift`.
function placeOf(rows, it) {
    const a = it.arc;
    if (!a) { const { x, y } = project(rowSlot(rows[it.row], it.slot)); return { x, y, rise: 0 }; }
    const pts = [a.from, ...a.via, a.to], len = pts.slice(1).map((p, i) => Math.hypot(p.x - pts[i].x, p.y - pts[i].y));
    const q = ease(a.t), total = len.reduce((s, v) => s + v, 0);
    let at = q * total, i = 0;
    while (i < len.length - 1 && at > len[i]) at -= len[i++];
    const u = len[i] > 0 ? at / len[i] : 1;
    return { x: pts[i].x + (pts[i + 1].x - pts[i].x) * u, y: pts[i].y + (pts[i + 1].y - pts[i].y) * u, rise: a.lift * Math.sin(Math.PI * q) };
}

// fade, lift: as in FlowScene. Transient marks (rings, badges, tint) come from `marks`, at opacity k.
function cellsOf({ flow, scene, fade, lift }) {
    const rows = Object.fromEntries((flow.rows ?? []).map((r) => [r.id, r])), labels = Object.fromEntries((flow.items ?? []).map((i) => [i.id, i.label]));
    const marks = fade ? fade.from : lift === 0 ? scene : null, k = fade ? fade.k : 1, out = 1 - lift;
    const was = fade?.from.items ?? {}, now = scene.items ?? {};
    const items = [...new Set([...Object.keys(was), ...Object.keys(now)])].map((id) => {
        const to = now[id], from = was[id], it = (to && to.leave < 1) || !from ? to : from;
        const [en, eo] = fade ? mixed(present(from), present(to), fade.p) : [it.enter, 1];
        const m = marks?.items?.[id], pos = placeOf(rows, it), rise = pos.rise + LIFT * ease(it.leave);
        return { id, it, m, en, eo: eo * (1 - it.leave), k: k * (1 - (m?.leave ?? 0)), label: labels[id], ...pos, rise, depth: (2 * pos.y) / U };
    });
    return { rows, items, out, marks };
}

export default function CellsLayer({ flow, scene, tags, fade = null, lift = 0, uid = "", parts, merge = [] }) {
    const { rows, items, out, marks } = cellsOf({ flow, scene, fade, lift });
    if (parts === "trays") {
        return Object.values(rows).map((r) => <path key={r.id} className={`flow_tray flow_tone_${r.tone}`} d={rpoly(trayOutline(r), 10)} opacity={out} />);
    }
    if (parts === "tags") {
        return Object.values(rows).map((r) => <Tag key={r.id} kind={r.tone} square text={r.label} at={tags.row[r.id]} opacity={out} />);
    }
    const cell = { w: CELL.w, h: CELL.h, d: CELL.d, r: CELL.r, small: true, drop: ITEM_DROP };
    if (parts === "ground") {
        return items.map(({ id, m, x, y, en, eo, k }) => <Block3d key={id} parts="ground" x={x} y={y} {...cell} enter={en} opacity={out * eo} k={k} state={m?.state} e={m?.stateT} />);
    }
    if (parts === "badge") {
        return marks && items.map(({ id, m, x, y, k, rise }) => (
            <Block3d key={id} parts="badge" x={x} y={y} {...cell} k={k} state={m?.state} e={m?.stateT} badge={m?.stateLabel ?? false} rise={rise} />
        ));
    }
    // body: items stand among the blocks of `merge` ({ depth, el }), back to front
    const bodies = items.map(({ id, it, m, x, y, en, eo, k, label, rise, depth }) => ({
        depth,
        el: (
            <Block3d key={id} x={x} y={y} {...cell} className={`flow_item flow_tone_${it.tone}`} label={label} enter={en} opacity={out * eo} k={k} state={m?.state} e={m?.stateT}
                rise={ease(lift) * ITEM_DROP + rise} clipId={`${uid}-i-${id}`} ownClip />
        ),
    }));
    return [...merge, ...bodies].sort((a, b) => a.depth - b.depth).map((b) => b.el);
}
