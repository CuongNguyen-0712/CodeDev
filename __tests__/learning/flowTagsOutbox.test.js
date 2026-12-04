import outbox from "@/content/courses/nodejs-high-performance/06-transactional-outbox/flows/outbox.mjs";
import { describe, expect, it } from "vitest";
import { linkSegment, viewBox } from "@/lib/flow/geometry.mjs";
import { MARGIN, TAG_H, placeTags, resourceText, tagWidth } from "@/lib/flow/tags.mjs";

const box = ([cx, cy], w) => [cx - w / 2, cy - TAG_H / 2, cx + w / 2, cy + TAG_H / 2];
const byId = (flow) => Object.fromEntries(flow.nodes.map((n) => [n.id, n]));

function clearOfLines(flow, placed) {
    const nodes = byId(flow);
    const segs = flow.links.map((l) => linkSegment(nodes[l.from], nodes[l.to]));
    const boxes = [
        ...flow.links.map((l) => box(placed.link[`${l.from}-${l.to}`], tagWidth(l.label))),
        ...Object.entries(placed.resource).map(([id, c]) => box(c, tagWidth(resourceText(flow, id)))),
    ];
    for (const [x1, y1, x2, y2] of boxes) for (const s of segs) for (let i = 0; i <= 100; i++) {
        const x = s.x1 + (s.x2 - s.x1) * i / 100, y = s.y1 + (s.y2 - s.y1) * i / 100;
        if (x > x1 - MARGIN + 1 && x < x2 + MARGIN - 1 && y > y1 - MARGIN + 1 && y < y2 + MARGIN - 1) return false;
    }
    return true;
}

describe("flow tag placement", () => {
    it("places every tag of the outbox flow clear of every arrow", () => {
        const placed = placeTags(outbox);
        expect(placed.unplaced).toEqual([]);
        expect(clearOfLines(outbox, placed)).toBe(true);
    });

    it("no two tags overlap", () => {
        const placed = placeTags(outbox);
        const boxes = [
            ...outbox.links.map((l) => box(placed.link[`${l.from}-${l.to}`], tagWidth(l.label))),
            ...Object.entries(placed.resource).map(([id, c]) => box(c, tagWidth(resourceText(outbox, id)))),
        ];
        for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
            const [a, b] = [boxes[i], boxes[j]];
            expect(a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1]).toBe(false);
        }
    });

    it("every tag lies inside the view box", () => {
        const placed = placeTags(outbox), vb = viewBox(outbox.nodes);
        const boxes = [
            ...outbox.links.map((l) => box(placed.link[`${l.from}-${l.to}`], tagWidth(l.label))),
            ...Object.entries(placed.resource).map(([id, c]) => box(c, tagWidth(resourceText(outbox, id)))),
        ];
        for (const [x1, y1, x2, y2] of boxes) {
            expect(x1).toBeGreaterThanOrEqual(vb.x); expect(x2).toBeLessThanOrEqual(vb.x + vb.width);
            expect(y1).toBeGreaterThanOrEqual(vb.y); expect(y2).toBeLessThanOrEqual(vb.y + vb.height);
        }
    });
});
