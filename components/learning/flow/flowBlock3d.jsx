"use client";

import { H, PHONE_H, STORE_R, W } from "@/lib/flow/geometry.mjs";
import { BADGE_H, TAG_H, TINT_MAX, badgeWidth, tagWidth } from "@/lib/flow/tags.mjs";

// The isometric block drawing shared by system blocks (flowScene.jsx) and cell items (flowCells.jsx), with its effects and motion.
export const STATE = { recv: "var(--flow-accent)", work: "var(--flow-accent)", ok: "var(--success)", err: "var(--destructive)" };
const MARK = { recv: "↓", work: "⋯", ok: "✓", err: "✕" };
export const DROP = 280;

export const clamp = (v) => Math.max(0, Math.min(1, v));
export const back = (p) => 1 + 2.70158 * (p - 1) ** 3 + 1.70158 * (p - 1) ** 2;
export const ease = (p) => (p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2);
export const f = (v) => +v.toFixed(1);
// During a jump: a value on both sides moves from a to b; on one side only it keeps its value and fades. [value, opacity]
export const mixed = (a, b, p) => (a > 0 && b > 0 ? [a + (b - a) * p, 1] : b > 0 ? [b, p] : [a, 1 - p]);

// Polygon with corners rounded by r, as an SVG path.
export function rpoly(pts, r) {
    const n = pts.length;
    return pts.map((v, i) => {
        const cut = (p) => { const dx = p[0] - v[0], dy = p[1] - v[1], l = Math.hypot(dx, dy), k = Math.min(r, l / 2) / l; return [f(v[0] + dx * k), f(v[1] + dy * k)]; };
        const [a, b] = [cut(pts[(i + n - 1) % n]), cut(pts[(i + 1) % n])];
        return `${i ? "L" : "M"}${a} Q${f(v[0])},${f(v[1])} ${b}`;
    }).join(" ") + " Z";
}
export const rhomb = (x, y, w = W, h = H) => [[x, y - h], [x + w, y], [x, y + h], [x - w, y]];

export function Tag({ kind, text, square, at: [x, y], dy = 0, opacity = 1 }) {
    const w = tagWidth(text);
    return (
        <g className={`flow_stag flow_tag_${kind}`} transform={`translate(${f(x)},${f(y + dy)})`} opacity={opacity}>
            <rect className="flow_stag_box" x={-w / 2} y={-TAG_H / 2} width={w} height={TAG_H} rx={square ? 5 : 10} />
            {square ? <rect className="flow_stag_mark" x={-w / 2 + 8} y={-3.5} width={7} height={7} rx={1.5} /> : <circle className="flow_stag_mark" cx={-w / 2 + 11.5} r={3.5} />}
            <text x={-w / 2 + 21} y={4.5}>{text}</text>
        </g>
    );
}

// One block, drawn in the layers of the scene so callers keep their own order: parts "ground" (shadow and state ring),
// "body" (faces, outline, tint, spinner, bounce / shake) and "badge" (the state badge on top).
// (x, y): ground centre. enter: 0..1 drop-in. opacity: whole-block fade. k: opacity of the transient marks. state / e: effect and its progress.
// badge: label text, or false for none. rise: lift off the ground in px. before: drawn under the label; children: after the spinner.
// sil / top: precomputed paths (the caller may share them with a clipPath in defs); with ownClip the block carries its own clipPath, else clipId names one in defs.
export default function Block3d({
    parts = "body", x, y, w = W, h = H, d = 50, r = 16, topR = r * 0.875, kind = "service", tone, className, label, small = false,
    enter = 1, opacity = 1, k = 1, state, e = 0, badge, rise = 0, drop = DROP, sil, top, clipId, ownClip = false, before, children,
}) {
    const st = state, p = clamp(enter), ty = y - d;
    if (parts === "ground") {
        return (
            <g>
                <ellipse cx={x} cy={y + (8 * h) / H} rx={w * 0.95} ry={h * 0.85} fill="var(--flow-shadow)" opacity={0.15 * clamp(enter * 1.4) * opacity} />
                {st && st !== "work" && e > 0 && (
                    <path d={rpoly(rhomb(0, 0, w, h), small ? 5 : 10)} fill="none" strokeWidth={small ? 2 : 3} stroke={STATE[st]} opacity={(1 - e) * 0.9 * k} transform={`translate(${x},${y}) scale(${f(1 + 0.75 * e)})`} />
                )}
            </g>
        );
    }
    const show = st ? Math.min(1, e * 6, (1 - e) * 6) * k : 0;
    if (parts === "badge") {
        if (!st || k <= 0 || badge === false) return null;
        const text = `${MARK[st]} ${badge ?? st}`, bw = badgeWidth(text);
        const by = (kind === "actor" ? ty - PHONE_H : ty - h) - (small ? 16 : 20);
        return (
            <g transform={`translate(${x},${f(by - rise - 6 * show)})`} opacity={f(show)}>
                <rect x={-bw / 2} y={-BADGE_H / 2} width={bw} height={BADGE_H} rx={BADGE_H / 2} fill={STATE[st]} stroke="var(--flow-ink)" strokeWidth={1.6} />
                <text className="flow_badge_text" y={4.5} textAnchor="middle">{text}</text>
            </g>
        );
    }

    const pulse = st ? Math.sin(Math.PI * e) * k : 0;
    let dy = -(1 - back(p)) * drop - rise, dx = 0;
    if (st === "recv" || st === "ok") dy += (small ? 3 : 6) * pulse;
    if (st === "work") dy -= 3 * pulse;
    if (st === "err") dx = (small ? 4 : 7) * Math.sin(e * Math.PI * 7) * (1 - e) * k;
    const tint = st ? { fill: STATE[st], opacity: f(st === "work" ? 0.18 * show : TINT_MAX * pulse) } : { fill: "none", opacity: 0 };
    const op = clamp(p * 2.5) * opacity;
    if (op <= 0) return null;
    const store = kind === "store", rx = w * STORE_R, ry = h * STORE_R;
    if (!store) {
        sil ??= rpoly([[x, ty - h], [x + w, ty], [x + w, y], [x, y + h], [x - w, y], [x - w, ty]], r);
        top ??= rpoly(rhomb(x, ty, w, h), topR);
    }
    return (
        <g className={className ?? (tone ? `flow_tone_${tone}` : `flow_kind_${kind}`)} transform={`translate(${f(dx)},${f(dy)})`} opacity={f(op)}>
            {store ? (
                <>
                    <path className="flow_face_right flow_outline_fill" d={`M${f(x - rx)},${ty} v${d} a${f(rx)},${f(ry)} 0 0 0 ${f(2 * rx)},0 v${-d} Z`} />
                    <path className="flow_seam" d={`M${f(x - rx)},${ty + d / 2} a${f(rx)},${f(ry)} 0 0 0 ${f(2 * rx)},0`} />
                    <ellipse className="flow_face_top flow_outline_fill" cx={x} cy={ty} rx={f(rx)} ry={f(ry)} />
                    <ellipse cx={x} cy={ty} rx={f(rx - 3)} ry={f(ry - 2)} {...tint} />
                    <text className="flow_label" x={x} y={ty + 4} textAnchor="middle">{label}</text>
                </>
            ) : (
                <>
                    {ownClip && <clipPath id={clipId}><path d={sil} /></clipPath>}
                    <path className="flow_face_left" d={sil} />
                    <rect className="flow_face_right" x={x} y={ty - h} width={w + 4} height={d + 2 * h} clipPath={`url(#${clipId})`} />
                    <path className="flow_face_top" d={top} />
                    <path d={top} {...tint} />
                    <path className={small ? "flow_outline flow_outline_small" : "flow_outline"} d={sil} />
                    {before}
                    {label != null && <text className={small ? "flow_item_label" : "flow_label"} x={x} y={small ? ty + 4.5 : y - 4} textAnchor="middle">{label}</text>}
                </>
            )}
            {st === "work" && (
                <ellipse cx={x} cy={ty} rx={small ? 11 : 20} ry={small ? 5.5 : 10} fill="none" stroke="var(--flow-accent)" strokeWidth={small ? 2 : 3} strokeDasharray={small ? "14 40" : "26 70"} strokeLinecap="round"
                    opacity={f(show)} strokeDashoffset={f(-(e * 480) % 96)} />
            )}
            {children}
        </g>
    );
}
