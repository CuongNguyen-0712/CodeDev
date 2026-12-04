// Pure isometric geometry for lesson flow diagrams. Origin is grid (0, 0) -> screen (0, 0).
export const MAX_WIDTH = 870; // wider than this, a 702 px lesson column shrinks the text below a readable size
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

// Cell rows: a tray of slots on the floor. `at` is slot 0 (the head), slots run along `dir`.
export const CELL = { w: 26, h: 13, d: 20, r: 8, pitch: 0.62 };

const rowDims = (row) => (Array.isArray(row.size) ? row.size : [row.size, 1]);
const rowAxes = (row) => {
    const s = row.dir[0] === "-" ? -1 : 1;
    return row.dir[1] === "x" ? { a: [s, 0], b: [0, 1] } : { a: [0, s], b: [1, 0] };
};

// Grid point of slot k (a number, or [col, r] in a grid); fractional values allowed.
export function rowSlot(row, k) {
    const [col, r] = Array.isArray(k) ? k : [k, 0], { a, b } = rowAxes(row), P = CELL.pitch;
    return [row.at[0] + (a[0] * col + b[0] * r) * P, row.at[1] + (a[1] * col + b[1] * r) * P];
}

const rowCenter = (row) => { const [c, r] = rowDims(row); return rowSlot(row, [(c - 1) / 2, (r - 1) / 2]); };

// Screen polygon of the tray: all slots plus half a pitch of margin.
export function trayOutline(row) {
    const [c, r] = rowDims(row), m = 0.5;
    return [[-m, -m], [c - 1 + m, -m], [c - 1 + m, r - 1 + m], [-m, r - 1 + m]].map((k) => { const { x, y } = project(rowSlot(row, k)); return [x, y]; });
}

// A row carries `size`; a node carries `kind`.
export const shapeOutline = (end) => (end.size === undefined ? outline(end) : trayOutline(end));
export const endPoint = (end) => project(end.size === undefined ? end.at : rowCenter(end));

// Largest positive distance along unit ray (ux, uy) from the ground point where it crosses the outline.
function exitT(node, ux, uy) {
    const { x, y } = endPoint(node), p = shapeOutline(node);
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
    const a = endPoint(from), b = endPoint(to), dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy), ux = dx / L, uy = dy / L;
    const tA = exitT(from, ux, uy) + GAP, tB = exitT(to, -ux, -uy) + GAP;
    return { x1: a.x + ux * tA, y1: a.y + uy * tA, x2: b.x - ux * tB, y2: b.y - uy * tB };
}

export function viewBox(nodes, rows = []) {
    let x0 = Infinity, x1 = -Infinity, top = Infinity, ground = -Infinity;
    for (const n of nodes) {
        for (const [x, y] of outline(n)) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); top = Math.min(top, y); }
        ground = Math.max(ground, project(n.at).y);
    }
    for (const r of rows) {
        for (const [x, y] of trayOutline(r)) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); top = Math.min(top, y - CELL.d - CELL.h); ground = Math.max(ground, y); }
    }
    const x = x0 - 60, y = top - 70;
    // 110 below the lowest ground point: room for a resource tag at its lowest spot (tags.mjs)
    return { x, y, width: x1 + 60 - x, height: ground + 110 - y };
}
