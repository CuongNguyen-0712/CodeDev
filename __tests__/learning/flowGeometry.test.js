import { describe, expect, it } from "vitest";
import { CELL, GAP, H, linkSegment, outline, project, rowSlot, shapeOutline, trayOutline, viewBox } from "@/lib/flow/geometry.mjs";
import outbox from "@/content/courses/nodejs-high-performance/06-transactional-outbox/flows/outbox.mjs";
import { RESOURCE_SPOTS, TAG_H } from "@/lib/flow/tags.mjs";

const node = (id, kind, at) => ({ id, kind, at });
const dist = (ax, ay, bx, by) => Math.hypot(bx - ax, by - ay);
// Distance from a point to the nearest outline edge.
function toOutline(poly, px, py) {
    let best = Infinity;
    for (let i = 0; i < poly.length; i++) {
        const [ax, ay] = poly[i], [bx, by] = poly[(i + 1) % poly.length];
        const t = Math.max(0, Math.min(1, ((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)));
        best = Math.min(best, dist(px, py, ax + t * (bx - ax), ay + t * (by - ay)));
    }
    return best;
}

describe("flow geometry", () => {
    it("projects grid cells on a 2:1 isometric grid", () => {
        expect(project([0, 0])).toEqual({ x: 0, y: 0 });
        expect(project([2, 1])).toEqual({ x: 104, y: 156 });
    });

    it.each([["service", "store"], ["store", "service"], ["actor", "queue"], ["queue", "store"]])(
        "arrow %s -> %s ends GAP px along its own line from each outline", (a, b) => {
            const A = node("a", a, [2, 3]), B = node("b", b, [2, 1]);
            const s = linkSegment(A, B), pa = project(A.at), pb = project(B.at);
            const len = dist(pa.x, pa.y, pb.x, pb.y), ux = (pb.x - pa.x) / len, uy = (pb.y - pa.y) / len;
            // Step back GAP along the line: that point must sit on the outline.
            expect(toOutline(outline(A), s.x1 - ux * GAP, s.y1 - uy * GAP)).toBeLessThan(0.01);
            expect(toOutline(outline(B), s.x2 + ux * GAP, s.y2 + uy * GAP)).toBeLessThan(0.01);
        });

    it("arrow never starts inside a block", () => {
        const A = node("a", "service", [2, 3]), B = node("b", "store", [2, 1]);
        const s = linkSegment(A, B);
        expect(toOutline(outline(B), s.x2, s.y2)).toBeGreaterThan(GAP * 0.4);
    });

    it("view box of a single node is finite and contains its outline", () => {
        const n = node("a", "service", [0, 0]), vb = viewBox([n]);
        expect(Object.values(vb).every(Number.isFinite)).toBe(true);
        for (const [x, y] of outline(n)) {
            expect(x).toBeGreaterThan(vb.x); expect(x).toBeLessThan(vb.x + vb.width);
            expect(y).toBeGreaterThan(vb.y); expect(y).toBeLessThan(vb.y + vb.height);
        }
    });

    it("view box leaves room below a block for a resource tag at its lowest spot", () => {
        const n = node("a", "store", [1, 1]), vb = viewBox([n]);
        expect(vb.y + vb.height).toBeGreaterThanOrEqual(project(n.at).y + H + Math.max(...RESOURCE_SPOTS) + TAG_H / 2);
    });

    describe("cell rows", () => {
        const inside = (poly, { x, y }) => {
            let c = false;
            for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
                const [xi, yi] = poly[i], [xj, yj] = poly[j];
                if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
            }
            return c;
        };
        const row = { id: "q", at: [3.5, 1], dir: "-x", size: 5 };

        it("places slots one pitch apart along dir", () => {
            expect(CELL.pitch).toBe(0.62);
            expect(rowSlot(row, 2)).toEqual([3.5 - 2 * 0.62, 1]);
            expect(rowSlot({ ...row, dir: "+y" }, 2)).toEqual([3.5, 1 + 2 * 0.62]);
            expect(rowSlot({ ...row, dir: "-y" }, 1.5)[1]).toBeCloseTo(1 - 1.5 * 0.62);
        });

        it("runs grid rows along the + direction of the other axis", () => {
            const g = { id: "g", at: [1, 3], dir: "+x", size: [4, 3] };
            expect(rowSlot(g, [1, 2])).toEqual([1 + 0.62, 3 + 2 * 0.62]);
            const h = { ...g, dir: "-y" };
            expect(rowSlot(h, [1, 2])).toEqual([1 + 2 * 0.62, 3 - 0.62]);
        });

        it("tray outline covers the first and last slot", () => {
            const poly = trayOutline(row);
            expect(inside(poly, project(rowSlot(row, 0)))).toBe(true);
            expect(inside(poly, project(rowSlot(row, 4)))).toBe(true);
            expect(inside(poly, project(rowSlot(row, 5.2)))).toBe(false);
        });

        it("shapeOutline picks the node or the tray", () => {
            expect(shapeOutline(row)).toEqual(trayOutline(row));
            const n = node("a", "service", [0, 0]);
            expect(shapeOutline(n)).toEqual(outline(n));
        });

        it("a link to a tray ends GAP outside it along the line", () => {
            const A = node("a", "service", [1, 3]), c = rowSlot(row, 2), pc = project(c), pa = project(A.at);
            const s = linkSegment(A, row), len = dist(pa.x, pa.y, pc.x, pc.y), ux = (pc.x - pa.x) / len, uy = (pc.y - pa.y) / len;
            expect(toOutline(trayOutline(row), s.x2 + ux * GAP, s.y2 + uy * GAP)).toBeLessThan(0.01);
            expect(inside(trayOutline(row), { x: s.x2, y: s.y2 })).toBe(false);
            const back = linkSegment(row, A);
            expect(toOutline(trayOutline(row), back.x1 + ux * GAP, back.y1 + uy * GAP)).toBeLessThan(0.01);
        });

        it("view box holds a tray, and leaves outbox nodes unchanged", () => {
            const poly = trayOutline(row), xs = poly.map((p) => p[0]), vb = viewBox([], [row]);
            expect(vb.width).toBeGreaterThan(Math.max(...xs) - Math.min(...xs));
            expect(Object.values(vb).every(Number.isFinite)).toBe(true);
            const ob = viewBox(outbox.nodes);
            expect([ob.x, ob.width, Math.round(ob.height * 10)]).toEqual([-432, 864, 6666]);
            expect(viewBox(outbox.nodes, [])).toEqual(ob);
        });
    });
});
