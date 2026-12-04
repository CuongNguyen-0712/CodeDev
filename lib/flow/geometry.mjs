// Pure isometric geometry for lesson flow diagrams. Origin is grid (0, 0) -> screen (0, 0).
export const U = 104, W = 60, H = 30, GAP = 14, STORE_R = 0.82;
export const DEPTH = { service: 50, queue: 50, store: 46, actor: 14 };
export const PHONE_H = 52; // height of the phone drawn on an actor, up from the centre of its top face

export const project = ([gx, gy]) => ({ x: (gx - gy) * U, y: ((gx + gy) * U) / 2 });

export function outline(node) {
    const { x, y } = project(node.at), d = DEPTH[node.kind];
    if (node.kind !== "store") return [[x, y - d - H], [x + W, y - d], [x + W, y], [x, y + H], [x - W, y], [x - W, y - d]];
    const rx = W * STORE_R, ry = H * STORE_R, pts = [];
    for (let i = 0; i <= 12; i++) { const a = Math.PI * (1 - i / 12); pts.push([x + rx * Math.cos(a), y + ry * Math.sin(a)]); }
    for (let i = 0; i <= 12; i++) { const a = Math.PI * i / 12; pts.push([x + rx * Math.cos(a), y - d - ry * Math.sin(a)]); }
    return pts;
}

// Largest positive distance along unit ray (ux, uy) from the ground point where it crosses the outline.
function exitT(node, ux, uy) {
    const { x, y } = project(node.at), p = outline(node);
    let best = 0;
    for (let i = 0; i < p.length; i++) {
        const [ax, ay] = p[i], [bx, by] = p[(i + 1) % p.length], ex = bx - ax, ey = by - ay, den = ux * ey - uy * ex;
        if (Math.abs(den) < 1e-9) continue;
        const t = ((ax - x) * ey - (ay - y) * ex) / den, s = ((ax - x) * uy - (ay - y) * ux) / den;
        if (t > 0 && s >= 0 && s <= 1) best = Math.max(best, t);
    }
    return best;
}

export function linkSegment(from, to) {
    const a = project(from.at), b = project(to.at), dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy), ux = dx / L, uy = dy / L;
    const tA = exitT(from, ux, uy) + GAP, tB = exitT(to, -ux, -uy) + GAP;
    return { x1: a.x + ux * tA, y1: a.y + uy * tA, x2: b.x - ux * tB, y2: b.y - uy * tB };
}

export function viewBox(nodes) {
    let x0 = Infinity, x1 = -Infinity, top = Infinity, ground = -Infinity;
    for (const n of nodes) {
        for (const [x, y] of outline(n)) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); top = Math.min(top, y); }
        ground = Math.max(ground, project(n.at).y);
    }
    const x = x0 - 60, y = top - 70;
    // 110 below the lowest ground point: room for a resource tag at its lowest spot (tags.mjs)
    return { x, y, width: x1 + 60 - x, height: ground + 110 - y };
}
