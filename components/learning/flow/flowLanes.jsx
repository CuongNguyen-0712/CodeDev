"use client";

import { useId } from "react";
import { U, project } from "@/lib/flow/geometry.mjs";
import { EVENT, INTRO, LANE_W, TAG_BACK, laneLayout, stayedTimers } from "@/lib/flow/lanes.mjs";
import { badgeWidth, tagWidth } from "@/lib/flow/tags.mjs";
import Block3d, { Tag, back, clamp, ease, f, mixed, rpoly } from "./flowBlock3d";

// The picture of a timeline flow at one instant: pure in scene (lanesAt), lift, fade and reduced, as FlowScene is.
const LW = LANE_W / 2, TAG_GAP = 10, HEAD = 46, EVENT_DROP = 110;
const FLAT = (x, y) => `matrix(0.894,0.447,-0.894,0.447,${f(x)},${f(y)})`; // text lying along the grid x axis
const key = (e) => `${e.lane}@${e.at}`;

// fade: { from: scene before the jump, p: 0..1 cross-fade of what differs, k: 1..0 opacity of from's rings }.
// reduced: no rings or badges; every landed event stands in its final colour.
export default function LaneScene({ flow, scene: live, lift = 0, fade = null, reduced = false }) {
    // Reduced motion shows the finished record: timers that were cut short or ran out stay, as spans do.
    const scene = reduced ? { ...live, timers: stayedTimers(flow, live.ms) } : live;
    const uid = useId().replace(/[^\w-]/g, "");
    const { len, gx, laneY, viewBox: vb } = laneLayout(flow);
    const unit = flow.unit ?? "ms", n = flow.lanes.length, tone = Object.fromEntries(flow.lanes.map((l, i) => [l.id, { tone: l.tone, i }]));
    const at = (ms, lane, dgy = 0) => project([gx(ms), laneY(tone[lane].i) + dgy]);
    const strip = (a, b, lane, r = 8) => {
        const y = laneY(tone[lane].i);
        return rpoly([[a, y - LW], [b, y - LW], [b, y + LW], [a, y + LW]].map((p) => { const q = project(p); return [q.x, q.y]; }), r);
    };
    const out = 1 - lift, e0 = fade ? 1 : scene.enter, was = fade?.from;
    const marks = reduced ? null : fade ? fade.from : lift === 0 ? scene : null, k = fade ? fade.k : 1;
    // j of count fades in over 300 ms, starts spread from `start` so the last one ends with the intro.
    const intro = (j, count, start) => clamp((e0 * INTRO - start - (INTRO - 300 - start) * (count > 1 ? j / (count - 1) : 0)) / 300);

    // The union of what the two scenes show: a value on both sides moves, on one side only it fades (mixed).
    const merge = (list, id, value) => {
        const a = Object.fromEntries((was?.[list] ?? []).map((x) => [id(x), x])), b = Object.fromEntries(scene[list].map((x) => [id(x), x]));
        return [...new Set([...Object.keys(a), ...Object.keys(b)])].map((kk) => {
            const to = b[kk], from = a[kk], [v, o] = fade ? mixed(value(from), value(to), fade.p) : [value(to), 1];
            return { it: to ?? from, v, o };
        });
    };
    const events = merge("events", key, (x) => (x ? x.enter : 0)).map(({ it, v, o }) => {
        const m = marks?.events.find((x) => key(x) === key(it)), { x, y } = at(it.at, it.lane);
        const own = flow.events.find((x) => x.lane === it.lane && x.at === it.at)?.state;
        return { it, x, y, en: v, o, m, own, depth: gx(it.at) + laneY(tone[it.lane].i) };
    }).sort((a, b) => a.depth - b.depth);
    const spans = merge("spans", (x) => `${x.lane}@${x.from}`, (x) => (x ? x.to : 0));
    const timers = merge("timers", (x) => `${x.lane}#${x.timer}@${x.from}`, (x) => (x ? x.to : 0));
    const skips = merge("skips", key, (x) => (x ? 1 : 0));
    const ms = fade ? mixed(was.ms, scene.ms, fade.p)[0] : scene.ms;
    const g0 = at(ms, flow.lanes[0].id, -LW - 0.1), g1 = at(ms, flow.lanes[n - 1].id, LW + 0.1);
    const cube = { w: EVENT.w, h: EVENT.h, d: EVENT.d, r: EVENT.r, small: true, drop: EVENT_DROP };
    const ticks = Array.from({ length: Math.floor(flow.span / flow.tick) + 1 }, (_, j) => j * flow.tick);
    // A window's label lies flat on its strip, once the strip is long enough to hold it.
    const flat = (label, from, to, lane) => label && (to - from) * (len / flow.span) * U * 1.118 > tagWidth(label) - 32 && (
        <text className="flow_floor flow_strip_label" transform={FLAT(at(from, lane, -0.1).x, at(from, lane, -0.1).y)} dx={6} dy={4}>{label}</text>
    );
    const bars = (list, cls) => list.map(({ it, v, o }) => v > it.from && (
        <g key={`${it.lane}#${it.timer ?? ""}@${it.from}`} className={`flow_tone_${tone[it.lane].tone}`} opacity={f(o * out * (1 - (it.fade ?? 0)))}>
            <path className={cls} d={strip(gx(it.from), gx(v), it.lane, 6)} />
            {flat(it.label, it.from, v, it.lane)}
        </g>
    ));

    return (
        <g>
            <defs>
                <pattern id={`${uid}-grid`} width={U} height={U / 2} patternUnits="userSpaceOnUse" x={0} y={U / 4}>
                    <path d={`M0,${U / 4} L${U / 2},0 L${U},${U / 4} L${U / 2},${U / 2} Z`} className="flow_grid" />
                </pattern>
            </defs>
            <rect x={vb.x} y={vb.y} width={vb.width} height={vb.height} fill={`url(#${uid}-grid)`} />

            {/* ground: lane strips, ticks, spans, timers, skips, event shadows and rings */}
            <g>
                {flow.lanes.map((l, i) => <path key={l.id} className={`flow_strip flow_tone_${l.tone}`} d={strip(0, len, l.id)} opacity={f(intro(i, n, 0) * out)} />)}
                {ticks.map((m, j) => {
                    const o = intro(j, ticks.length, 100) * out;
                    if (o <= 0) return null;
                    const a = at(m, flow.lanes[0].id, -LW - 0.08), b = at(m, flow.lanes[n - 1].id, LW + 0.08), l = at(m + flow.span * 0.002, flow.lanes[n - 1].id, LW + 0.22);
                    return (
                        <g key={m} opacity={f(o)}>
                            <line className="flow_tick" x1={f(a.x)} y1={f(a.y)} x2={f(b.x)} y2={f(b.y)} />
                            <text className="flow_floor" transform={FLAT(l.x, l.y)}>{`${m} ${unit}`}</text>
                        </g>
                    );
                })}
                {bars(spans, "flow_span")}
                {bars(timers, "flow_timer")}
                {skips.map(({ it, o }) => {
                    const { x, y } = at(it.at, it.lane);
                    return <text key={key(it)} className="flow_floor" x={f(x)} y={f(y + 5)} textAnchor="middle" style={{ fontSize: 16 }} opacity={f(o * out)}>×</text>;
                })}
                {events.map(({ it, x, y, en, o, m }) => <Block3d key={key(it)} parts="ground" x={x} y={y} {...cube} enter={en} opacity={out * o} k={k} state={m?.state} e={m?.stateT} />)}
            </g>

            {/* the playhead: a pane of glass across the lanes */}
            {e0 >= 1 && (
                <g opacity={f(out)}>
                    <path className="flow_playhead" d={`M${f(g0.x)},${f(g0.y)} L${f(g1.x)},${f(g1.y)} L${f(g1.x)},${f(g1.y - HEAD)} L${f(g0.x)},${f(g0.y - HEAD)} Z`} />
                    <line className="flow_playhead_edge" x1={f(g0.x)} y1={f(g0.y - HEAD)} x2={f(g1.x)} y2={f(g1.y - HEAD)} />
                </g>
            )}

            {/* lane tags at the left ends, dropping in after the strips */}
            <g>
                {flow.lanes.map((l, i) => {
                    const p = project([-TAG_BACK, laneY(i) + LW]), w = tagWidth(l.label), pp = intro(i, n, 300);
                    return pp > 0 && <Tag key={l.id} kind={l.tone} square text={l.label} at={[p.x - TAG_GAP - w / 2, p.y]} dy={-(1 - back(pp)) * 14} opacity={f(pp * out)} />;
                })}
            </g>

            {/* event blocks, back to front */}
            <g>
                {events.map(({ it, x, y, en, o, m, own }) => (
                    <g key={key(it)} className="flow_event" data-at={it.at}>
                        <Block3d x={x} y={y} {...cube} className={reduced && own ? `flow_state_${own}` : `flow_tone_${tone[it.lane].tone}`} enter={en} opacity={out * o} k={k} state={m?.state} e={m?.stateT}
                            rise={ease(lift) * EVENT_DROP} clipId={`${uid}-e-${key(it).replace(/\W/g, "_")}`} ownClip />
                    </g>
                ))}
            </g>

            {/* badges: an event's label while its ring runs, and the playhead's time */}
            <g>
                {/* a labelled event keeps its label once landed (no ring, so reduced motion keeps it too); while its ring runs the ring's badge says it, held at full so it does not blink out before the persistent one */}
                {events.map(({ it, x, y, en, o, m, own }) => (m?.state
                    ? <Block3d key={key(it)} parts="badge" x={x} y={y} {...cube} k={k} state={m.state} e={it.label ? Math.min(m.stateT, 0.5) : m.stateT} badge={m.stateLabel ?? false} />
                    : it.label && en >= 1 && <Block3d key={key(it)} parts="badge" x={x} y={y} {...cube} k={o * out} state={own ?? "recv"} e={0.5} badge={it.label} rise={ease(lift) * EVENT_DROP} />))}
                {e0 >= 1 && (() => {
                    const label = `${Math.round(ms)} ${unit}`, bw = badgeWidth(label);
                    return (
                        <g transform={`translate(${f(g0.x)},${f(g0.y - HEAD - 18)})`} opacity={f(out)}>
                            <rect className="flow_playhead_pill" x={-bw / 2} y={-13} width={bw} height={26} rx={13} />
                            <text className="flow_playhead_badge" y={4.5} textAnchor="middle">{label}</text>
                        </g>
                    );
                })()}
            </g>
        </g>
    );
}
