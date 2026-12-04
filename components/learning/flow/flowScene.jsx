"use client";

import { useId, useMemo } from "react";
import { LuClock, LuCpu, LuGlobe, LuLock, LuMail, LuRepeat, LuSearch, LuServer, LuWallet } from "react-icons/lu";
import { DEPTH, H, PHONE_H, STORE_R, U, W, linkSegment, outline, project, viewBox } from "@/lib/flow/geometry.mjs";
import { BADGE_H, TAG_H, TINT_MAX, badgeWidth, tagWidth } from "@/lib/flow/tags.mjs";

// The picture of a flow at one instant. Pure in its props: every moving part comes from `scene` (sceneAt), `lift` and `fade`.
const ICON = { globe: LuGlobe, repeat: LuRepeat, wallet: LuWallet, server: LuServer, cpu: LuCpu, mail: LuMail, lock: LuLock, clock: LuClock, search: LuSearch };
const DOT = { req: "var(--flow-accent)", res: "var(--success)", evt: "var(--warning)" };
const STATE = { recv: "var(--flow-accent)", work: "var(--flow-accent)", ok: "var(--success)", err: "var(--destructive)" };
const MARK = { recv: "↓", work: "⋯", ok: "✓", err: "✕" };
export const RESOURCE_TAG = { table: "sql", topic: "event" }; // a resource tag shares the colour of its link kind
const HL = 12, HW = 5.5, DROP = 280;

const clamp = (v) => Math.max(0, Math.min(1, v));
const back = (p) => 1 + 2.70158 * (p - 1) ** 3 + 1.70158 * (p - 1) ** 2;
const ease = (p) => (p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2);
const f = (v) => +v.toFixed(1);
// During a jump: a value on both sides moves from a to b; on one side only it keeps its value and fades. [value, opacity]
const mixed = (a, b, p) => (a > 0 && b > 0 ? [a + (b - a) * p, 1] : b > 0 ? [b, p] : [a, 1 - p]);

// Polygon with corners rounded by r, as an SVG path.
function rpoly(pts, r) {
    const n = pts.length;
    return pts.map((v, i) => {
        const cut = (p) => { const dx = p[0] - v[0], dy = p[1] - v[1], l = Math.hypot(dx, dy), k = Math.min(r, l / 2) / l; return [f(v[0] + dx * k), f(v[1] + dy * k)]; };
        const [a, b] = [cut(pts[(i + n - 1) % n]), cut(pts[(i + 1) % n])];
        return `${i ? "L" : "M"}${a} Q${f(v[0])},${f(v[1])} ${b}`;
    }).join(" ") + " Z";
}
const rhomb = (x, y) => [[x, y - H], [x + W, y], [x, y + H], [x - W, y]];
const head = (x, y, ux, uy, s) =>
    `${f(x)},${f(y)} ${f(x - ux * HL * s - uy * HW * s)},${f(y - uy * HL * s + ux * HW * s)} ${f(x - ux * HL * s + uy * HW * s)},${f(y - uy * HL * s - ux * HW * s)}`;

function Tag({ kind, text, square, at: [x, y], dy = 0, opacity = 1 }) {
    const w = tagWidth(text);
    return (
        <g className={`flow_stag flow_tag_${kind}`} transform={`translate(${f(x)},${f(y + dy)})`} opacity={opacity}>
            <rect className="flow_stag_box" x={-w / 2} y={-TAG_H / 2} width={w} height={TAG_H} rx={square ? 5 : 10} />
            {square ? <rect className="flow_stag_mark" x={-w / 2 + 8} y={-3.5} width={7} height={7} rx={1.5} /> : <circle className="flow_stag_mark" cx={-w / 2 + 11.5} r={3.5} />}
            <text x={-w / 2 + 21} y={4.5}>{text}</text>
        </g>
    );
}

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
        const byId = Object.fromEntries(flow.nodes.map((n) => [n.id, n]));
        const blocks = flow.nodes.map((n) => {
            const { x, y } = project(n.at), d = DEPTH[n.kind];
            return { n, x, y, d, ty: y - d, sil: n.kind === "store" ? null : rpoly(outline(n), n.kind === "actor" ? 14 : 16), top: rpoly(rhomb(x, y - d), 14) };
        }).sort((a, b) => a.n.at[0] + a.n.at[1] - (b.n.at[0] + b.n.at[1]));
        const edges = flow.links.map((l) => {
            const s = linkSegment(byId[l.from], byId[l.to]), L = Math.hypot(s.x2 - s.x1, s.y2 - s.y1);
            return { ...s, id: `${l.from}-${l.to}`, link: l, both: !!l.both, ux: (s.x2 - s.x1) / L, uy: (s.y2 - s.y1) / L };
        });
        return { vb: viewBox(flow.nodes), blocks, edges };
    }, [flow]);

    const out = 1 - lift;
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

            {/* ground: shadows and state rings */}
            <g>
                {blocks.map(({ n, x, y }) => {
                    const tn = marks?.nodes[n.id], st = tn?.state, e = tn?.stateT, [en, eo] = enterOf(n.id);
                    return (
                        <g key={n.id}>
                            <ellipse cx={x} cy={y + 8} rx={W * 0.95} ry={H * 0.85} fill="var(--flow-shadow)" opacity={0.15 * clamp(en * 1.4) * out * eo} />
                            {st && st !== "work" && e > 0 && (
                                <path d={rpoly(rhomb(0, 0), 10)} fill="none" strokeWidth={3} stroke={STATE[st]} opacity={(1 - e) * 0.9 * k} transform={`translate(${x},${y}) scale(${f(1 + 0.75 * e)})`} />
                            )}
                        </g>
                    );
                })}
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

            {/* blocks, back to front */}
            <g>
                {blocks.map(({ n, x, y, d, ty, sil, top }) => {
                    const tn = marks?.nodes[n.id], st = tn?.state, e = tn?.stateT, [en, eo] = enterOf(n.id), p = clamp(en);
                    const pulse = st ? Math.sin(Math.PI * e) * k : 0, show = st ? Math.min(1, e * 6, (1 - e) * 6) * k : 0;
                    let dy = -(1 - back(p)) * DROP - ease(lift) * DROP, dx = 0;
                    if (st === "recv" || st === "ok") dy += 6 * pulse;
                    if (st === "work") dy -= 3 * pulse;
                    if (st === "err") dx = 7 * Math.sin(e * Math.PI * 7) * (1 - e) * k;
                    const tint = st ? { fill: STATE[st], opacity: f(st === "work" ? 0.18 * show : TINT_MAX * pulse) } : { fill: "none", opacity: 0 };
                    const Icon = n.icon && ICON[n.icon];
                    const resource = n.resource && tags.resource[n.id];
                    const opacity = clamp(p * 2.5) * out * eo;
                    if (opacity <= 0) return null;
                    return (
                        <g key={n.id} className={`flow_kind_${n.kind}`} transform={`translate(${f(dx)},${f(dy)})`} opacity={f(opacity)}>
                            {n.kind === "store" ? (() => {
                                const rx = W * STORE_R, ry = H * STORE_R;
                                return (
                                    <>
                                        <path className="flow_face_right flow_outline_fill" d={`M${f(x - rx)},${ty} v${d} a${f(rx)},${f(ry)} 0 0 0 ${f(2 * rx)},0 v${-d} Z`} />
                                        <path className="flow_seam" d={`M${f(x - rx)},${ty + d / 2} a${f(rx)},${f(ry)} 0 0 0 ${f(2 * rx)},0`} />
                                        <ellipse className="flow_face_top flow_outline_fill" cx={x} cy={ty} rx={f(rx)} ry={f(ry)} />
                                        <ellipse cx={x} cy={ty} rx={f(rx - 3)} ry={f(ry - 2)} {...tint} />
                                        <text className="flow_label" x={x} y={ty + 4} textAnchor="middle">{n.label}</text>
                                    </>
                                );
                            })() : (
                                <>
                                    <path className="flow_face_left" d={sil} />
                                    <rect className="flow_face_right" x={x} y={y - d - H} width={W + 4} height={d + 2 * H} clipPath={`url(#${uid}-c-${n.id})`} />
                                    <path className="flow_face_top" d={top} />
                                    <path d={top} {...tint} />
                                    <path className="flow_outline" d={sil} />
                                    {n.kind === "actor" ? (
                                        <>
                                            <rect x={x - 15} y={ty - PHONE_H} width={30} height={PHONE_H} rx={7} fill="var(--flow-ink)" />
                                            <rect x={x - 11} y={ty - 47} width={22} height={42} rx={4} fill="var(--card)" />
                                            <rect x={x - 7} y={ty - 40} width={14} height={6} rx={3} fill="var(--flow-accent)" opacity={0.6} />
                                            <rect x={x - 7} y={ty - 29} width={10} height={4} rx={2} fill="var(--border)" />
                                            <rect x={x - 7} y={ty - 21} width={12} height={4} rx={2} fill="var(--border)" />
                                            <Tag kind="actor" text={n.label} at={tags.resource[n.id]} />
                                        </>
                                    ) : (
                                        <>
                                            {Icon ? <Icon className="flow_icon" x={x - 9} y={ty - 9} size={18} />
                                                : n.kind === "queue" && <path className="flow_glyph" d="M-8,-6 H8 M-8,0 H8 M-8,6 H8" transform={`translate(${x},${ty})`} />}
                                            <text className="flow_label" x={x} y={y - 4} textAnchor="middle">{n.label}</text>
                                        </>
                                    )}
                                </>
                            )}
                            {st === "work" && (
                                <ellipse cx={x} cy={ty} rx={20} ry={10} fill="none" stroke="var(--flow-accent)" strokeWidth={3} strokeDasharray="26 70" strokeLinecap="round"
                                    opacity={f(show)} strokeDashoffset={f(-(e * 480) % 96)} />
                            )}
                            {resource && <Tag kind={RESOURCE_TAG[n.resource.kind] ?? "sql"} square text={scene.resources[n.id] ?? n.resource.label} at={resource} />}
                        </g>
                    );
                })}
            </g>

            {/* link tags drop in once their line is drawn */}
            <g>
                {drawnEdges.map(({ E, p, o }) => {
                    const pp = clamp((p - 0.6) / 0.4), at = tags.link[E.id];
                    return pp > 0 && o > 0 && at && <Tag key={E.id} kind={E.link.kind} text={E.link.label} at={at} dy={-(1 - back(pp)) * 14} opacity={f(pp * out * o)} />;
                })}
            </g>

            {/* travelling dot and state badges on top */}
            <g>
                {dot && <circle {...dot} stroke="var(--flow-ink)" strokeWidth={1.8} />}
                {marks && k > 0 && blocks.map(({ n, x, ty }) => {
                    const ns = marks.nodes[n.id], st = ns.state;
                    if (!st) return null;
                    const e = ns.stateT, show = Math.min(1, e * 6, (1 - e) * 6) * k, text = `${MARK[st]} ${ns.stateLabel ?? st}`, w = badgeWidth(text);
                    const by = (n.kind === "actor" ? ty - PHONE_H : ty - H) - 20;
                    return (
                        <g key={n.id} transform={`translate(${x},${f(by - 6 * show)})`} opacity={f(show)}>
                            <rect x={-w / 2} y={-BADGE_H / 2} width={w} height={BADGE_H} rx={BADGE_H / 2} fill={STATE[st]} stroke="var(--flow-ink)" strokeWidth={1.6} />
                            <text className="flow_badge_text" y={4.5} textAnchor="middle">{text}</text>
                        </g>
                    );
                })}
            </g>
        </g>
    );
}
