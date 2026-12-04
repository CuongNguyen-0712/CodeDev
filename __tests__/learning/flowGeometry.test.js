import { describe, expect, it } from "vitest";
import { GAP, H, linkSegment, outline, project, viewBox } from "@/lib/flow/geometry.mjs";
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
});
