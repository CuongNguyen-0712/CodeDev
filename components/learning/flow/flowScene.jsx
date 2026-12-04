"use client";

import { useId, useMemo } from "react";
import { LuClock, LuCpu, LuGlobe, LuLock, LuMail, LuRepeat, LuSearch, LuServer, LuWallet } from "react-icons/lu";
import { DEPTH, H, PHONE_H, U, W, linkSegment, outline, project, viewBox } from "@/lib/flow/geometry.mjs";
import Block3d, { DROP, STATE, Tag, back, clamp, ease, f, mixed, rpoly, rhomb } from "./flowBlock3d";
import CellsLayer from "./flowCells";

// The picture of a flow at one instant. Pure in its props: every moving part comes from `scene` (sceneAt), `lift` and `fade`.
const ICON = { globe: LuGlobe, repeat: LuRepeat, wallet: LuWallet, server: LuServer, cpu: LuCpu, mail: LuMail, lock: LuLock, clock: LuClock, search: LuSearch };
const DOT = { req: "var(--flow-accent)", res: "var(--success)", evt: "var(--warning)" };
export const RESOURCE_TAG = { table: "sql", topic: "event" }; // a resource tag shares the colour of its link kind
const HL = 12, HW = 5.5;

const head = (x, y, ux, uy, s) =>
    `${f(x)},${f(y)} ${f(x - ux * HL * s - uy * HW * s)},${f(y - uy * HL * s + ux * HW * s)} ${f(x - ux * HL * s + uy * HW * s)},${f(y - uy * HL * s - ux * HW * s)}`;

// A one-way arrow shoots out from its source; a two-way arrow grows from the middle to both ends. p: 0 hidden .. 1 drawn.
function edgeAt(E, p) {
    const cx = (E.x1 + E.x2) / 2, cy = (E.y1 + E.y2) / 2, s = clamp(p * 4), k = HL * 0.8 * s;
    const ax = E.both ? cx + (E.x1 - cx) * p : E.x1, ay = E.both ? cy + (E.y1 - cy) * p : E.y1;
    const bx = E.both ? cx + (E.x2 - cx) * p : E.x1 + (E.x2 - E.x1) * p, by = E.both ? cy + (E.y2 - cy) * p : E.y1 + (E.y2 - E.y1) * p;
    return { ax, ay, bx, by, s, line: { x1: f(ax + (E.both ? E.ux * k : 0)), y1: f(ay + (E.both ? E.uy * k : 0)), x2: f(bx - E.ux * k), y2: f(by - E.uy * k) } };
}

// fade, while a jump runs: { from: scene before the jump, p: 0..1 cross-fade of what differs, k: 1..0 opacity of from's transient marks }.
export default function FlowScene({ flow, scene, tags, lift = 0, fade = null }) {
    const uid = useId().replace(/[^\w-]/g, "");
    const { vb, blocks, edges } = useMemo(() => {
        const byId = Object.fromEntries([...flow.nodes, ...(flow.rows ?? [])].map((n) => [n.id, n]));
        const blocks = flow.nodes.map((n) => {
            const { x, y } = project(n.at), d = DEPTH[n.kind];
            return { n, x, y, d, ty: y - d, sil: n.kind === "store" ? null : rpoly(outline(n), n.kind === "actor" ? 14 : 16), top: rpoly(rhomb(x, y - d), 14) };
        }).sort((a, b) => a.n.at[0] + a.n.at[1] - (b.n.at[0] + b.n.at[1]));
        const edges = flow.links.map((l) => {
            const s = linkSegment(byId[l.from], byId[l.to]), L = Math.hypot(s.x2 - s.x1, s.y2 - s.y1);
            return { ...s, id: `${l.from}-${l.to}`, link: l, both: !!l.both, ux: (s.x2 - s.x1) / L, uy: (s.y2 - s.y1) / L };
        });
        return { vb: viewBox(flow.nodes, flow.rows), blocks, edges };
    }, [flow]);

    const out = 1 - lift;
    const cells = flow.rows?.length ? { flow, scene, tags, fade, lift, uid } : null;
    // Transient marks (dot, dashes, badges, rings, spinner, tint) come from `marks`, at opacity k.
    const marks = fade ? fade.from : lift === 0 ? scene : null, k = fade ? fade.k : 1;
    const enterOf = (id) => (fade ? mixed(fade.from.nodes[id].enter, scene.nodes[id].enter, fade.p) : [scene.nodes[id].enter, 1]);
    const drawnEdges = edges.map((E) => {
        const ls = scene.links[E.id], was = fade?.from.links[E.id];
        const [d, o] = fade ? mixed(was.drawn, ls.drawn, fade.p) : [ls.drawn, 1], p = ease(d);
        return { E, removing: (ls.drawn > 0 || !was ? ls : was).removing, flow: marks?.links[E.id].flow, p, o, ...edgeAt(E, p) };
    });
    const dot = marks?.dot ? (() => {
        const E = edges.find((e) => e.id === marks.dot.link), { at, lost, fade: gone, reverse, kind } = marks.dot;
        const q = lost ? ease(at / 0.55) * 0.55 : ease(at), [x1, y1, x2, y2] = reverse ? [E.x2, E.y2, E.x1, E.y1] : [E.x1, E.y1, E.x2, E.y2];
        return { cx: f(x1 + (x2 - x1) * q), cy: f(y1 + (y2 - y1) * q), r: 7 + (lost ? 9 * gone : 0), opacity: (1 - gone) * k, fill: lost && at >= 0.55 ? "var(--destructive)" : DOT[kind] };
    })() : null;

    return (
        <g>
            <defs>
                <pattern id={`${uid}-grid`} width={U} height={U / 2} patternUnits="userSpaceOnUse" x={0} y={U / 4}>
                    <path d={`M0,${U / 4} L${U / 2},0 L${U},${U / 4} L${U / 2},${U / 2} Z`} className="flow_grid" />
                </pattern>
                {blocks.filter((b) => b.n.kind !== "store").map((b) => (
                    <clipPath key={b.n.id} id={`${uid}-c-${b.n.id}`}><path d={b.sil} /></clipPath>
                ))}
            </defs>
            <rect x={vb.x} y={vb.y} width={vb.width} height={vb.height} fill={`url(#${uid}-grid)`} />

            {/* ground: trays, shadows and state rings */}
            <g>
                {cells && <CellsLayer {...cells} parts="trays" />}
                {blocks.map(({ n, x, y }) => {
                    const tn = marks?.nodes[n.id], [en, eo] = enterOf(n.id);
                    return <Block3d key={n.id} parts="ground" x={x} y={y} enter={en} opacity={out * eo} k={k} state={tn?.state} e={tn?.stateT} />;
                })}
                {cells && <CellsLayer {...cells} parts="ground" />}
            </g>

            {/* arrows, with dashes running along the one a dot travels */}
            <g>
                {drawnEdges.map(({ E, removing, flow: fl, p, o, ax, ay, bx, by, s, line }) => p > 0 && o > 0 && (
                    <g key={E.id} opacity={out * o}>
                        <line className={removing ? "flow_edge flow_edge_removing" : "flow_edge"} {...line} />
                        {fl && marks.dot && !marks.dot.lost && (
                            <line className="flow_flowline" {...line} stroke={DOT[fl.kind]} opacity={f(Math.sin(Math.PI * clamp(marks.dot.at)) * k)}
                                strokeDashoffset={f((fl.reverse ? 1 : -1) * ((marks.dot.at * 140) % 14))} />
                        )}
                        <polygon className="flow_head" points={head(bx, by, E.ux, E.uy, s)} />
                        {E.both && <polygon className="flow_head" points={head(ax, ay, -E.ux, -E.uy, s)} />}
                    </g>
                ))}
            </g>

            {/* blocks and cell items, back to front */}
            <g>
                {(() => {
                    const bodies = blocks.map(({ n, x, y, d, ty, sil, top }) => {
                        const tn = marks?.nodes[n.id], [en, eo] = enterOf(n.id);
                        const Icon = n.icon && ICON[n.icon];
                        const resource = n.resource && tags.resource[n.id];
                        const actor = n.kind === "actor";
                        return {
                            depth: n.at[0] + n.at[1],
                            el: (
                                <Block3d key={n.id} x={x} y={y} d={d} kind={n.kind} r={actor ? 14 : 16} topR={14} sil={sil} top={top} clipId={`${uid}-c-${n.id}`}
                                    label={actor ? undefined : n.label} enter={en} opacity={out * eo} k={k} state={tn?.state} e={tn?.stateT} rise={ease(lift) * DROP}
                                    before={actor ? (
                                        <>
                                            <rect x={x - 15} y={ty - PHONE_H} width={30} height={PHONE_H} rx={7} fill="var(--flow-ink)" />
                                            <rect x={x - 11} y={ty - 47} width={22} height={42} rx={4} fill="var(--card)" />
                                            <rect x={x - 7} y={ty - 40} width={14} height={6} rx={3} fill="var(--flow-accent)" opacity={0.6} />
                                            <rect x={x - 7} y={ty - 29} width={10} height={4} rx={2} fill="var(--border)" />
                                            <rect x={x - 7} y={ty - 21} width={12} height={4} rx={2} fill="var(--border)" />
                                            <Tag kind="actor" text={n.label} at={tags.resource[n.id]} />
                                        </>
                                    ) : Icon ? <Icon className="flow_icon" x={x - 9} y={ty - 9} size={18} />
                                        : n.kind === "queue" && <path className="flow_glyph" d="M-8,-6 H8 M-8,0 H8 M-8,6 H8" transform={`translate(${x},${ty})`} />}>
                                    {resource && <Tag kind={RESOURCE_TAG[n.resource.kind] ?? "sql"} square text={scene.resources[n.id] ?? n.resource.label} at={resource} />}
                                </Block3d>
                            ),
                        };
                    });
                    if (!cells) return bodies.map((b) => b.el);
                    return <CellsLayer {...cells} parts="body" merge={bodies} />;
                })()}
            </g>

            {/* link tags drop in once their line is drawn */}
            <g>
                {drawnEdges.map(({ E, p, o }) => {
                    const pp = clamp((p - 0.6) / 0.4), at = tags.link[E.id];
                    return pp > 0 && o > 0 && at && <Tag key={E.id} kind={E.link.kind} text={E.link.label} at={at} dy={-(1 - back(pp)) * 14} opacity={f(pp * out * o)} />;
                })}
                {cells && <CellsLayer {...cells} parts="tags" />}
            </g>

            {/* travelling dot and state badges on top */}
            <g>
                {dot && <circle {...dot} stroke="var(--flow-ink)" strokeWidth={1.8} />}
                {marks && k > 0 && blocks.map(({ n, x, y, d }) => {
                    const ns = marks.nodes[n.id];
                    return <Block3d key={n.id} parts="badge" x={x} y={y} d={d} kind={n.kind} k={k} state={ns.state} e={ns.stateT} badge={ns.stateLabel} />;
                })}
                {cells && <CellsLayer {...cells} parts="badge" />}
            </g>
        </g>
    );
}
