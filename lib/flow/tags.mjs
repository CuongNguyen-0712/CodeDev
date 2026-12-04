// Collision-free tag placement for lesson flow diagrams. Pure: no DOM, no clock.
import { H, linkSegment, outline, project } from "./geometry.mjs";

export const TAG_H = 24, MARGIN = 8;
export const RESOURCE_SPOTS = [24, 38, 52, 66]; // a resource tag's candidate centres, this far below the block's front corner
export const tagWidth = (text) => text.length * 7.8 + 32; // 13px code font: about 7.8 units a character
// State badge over a block (flowScene.jsx).
export const BADGE_H = 26;
export const badgeWidth = (text) => text.length * 7.8 + 24;
// Strongest state tint over a block's top face: the label on it keeps 4.5:1 (flowContrast.test.js).
export const TINT_MAX = 0.35;

const PHONE_CLEAR = 40; // space kept free above an actor's outline for its phone (PHONE_H in geometry.mjs)
// The longest text a node's resource tag ever shows: its own label and every steps[].resource override.
export const resourceText = (flow, nodeId) => {
    const node = flow.nodes.find((n) => n.id === nodeId);
    return [node.resource?.label ?? node.label, ...flow.steps.map((s) => s.resource?.[nodeId]).filter(Boolean)]
        .reduce((a, b) => (b.length > a.length ? b : a));
};

function blockBox(node) {
    const pts = outline(node), ys = pts.map((p) => p[1]);
    return [Math.min(...pts.map((p) => p[0])), Math.min(...ys) - (node.kind === "actor" ? PHONE_CLEAR : 0), Math.max(...pts.map((p) => p[0])), Math.max(...ys)];
}

export function placeTags(flow) {
    const nodes = Object.fromEntries(flow.nodes.map((n) => [n.id, n]));
    const segs = flow.links.map((l) => linkSegment(nodes[l.from], nodes[l.to]));
    const taken = flow.nodes.map(blockBox), unplaced = [];

    const hitsLine = (r) => segs.some(({ x1, y1, x2, y2 }) => {
        for (let i = 0; i <= 24; i++) {
            const x = x1 + (x2 - x1) * i / 24, y = y1 + (y2 - y1) * i / 24;
            if (x > r[0] - MARGIN && x < r[2] + MARGIN && y > r[1] - MARGIN && y < r[3] + MARGIN) return true;
        }
        return false;
    });
    const hitsTaken = (r) => taken.some((b) => r[0] < b[2] + 4 && r[2] > b[0] - 4 && r[1] < b[3] + 4 && r[3] > b[1] - 4);

    function place(name, w, cands) {
        const box = ([cx, cy]) => [cx - w / 2, cy - TAG_H / 2, cx + w / 2, cy + TAG_H / 2];
        let c = cands.find((p) => !hitsLine(box(p)) && !hitsTaken(box(p)));
        if (!c) { c = cands[0]; unplaced.push(name); }
        taken.push(box(c));
        return c;
    }

    const resource = {}, link = {};
    for (const n of flow.nodes) {
        if (!n.resource && n.kind !== "actor") continue;
        const { x, y } = project(n.at);
        resource[n.id] = place(`resource ${n.id}`, tagWidth(resourceText(flow, n.id)), RESOURCE_SPOTS.map((o) => [x, y + H + o]));
    }
    flow.links.forEach((l, i) => {
        const { x1, y1, x2, y2 } = segs[i], L = Math.hypot(x2 - x1, y2 - y1), w = tagWidth(l.label);
        let nx = -(y2 - y1) / L, ny = (x2 - x1) / L;
        if (ny > 0) { nx = -nx; ny = -ny; } // normal pointing up the screen: above the line is tried first
        const dist = Math.abs(nx) * w / 2 + Math.abs(ny) * TAG_H / 2 + MARGIN + 3, cands = [];
        for (const extra of [0, 10]) for (const f of [0.5, 0.4, 0.6]) for (const s of [1, -1])
            cands.push([x1 + (x2 - x1) * f + nx * s * (dist + extra), y1 + (y2 - y1) * f + ny * s * (dist + extra)]);
        const id = `${l.from}-${l.to}`;
        link[id] = place(`link ${id}`, w, cands);
    });
    return { resource, link, unplaced };
}
