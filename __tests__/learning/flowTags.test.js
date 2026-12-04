import { describe, expect, it } from "vitest";
import { H, linkSegment, project, trayOutline } from "@/lib/flow/geometry.mjs";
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

const row = {
    nodes: [
        { id: "a", kind: "service", label: "API", at: [0, 2] },
        { id: "b", kind: "store", label: "DB", at: [2, 2], resource: { kind: "table", label: "topups" } },
        { id: "c", kind: "queue", label: "Kafka", at: [4, 2], resource: { kind: "topic", label: "wallet-events" } },
    ],
    links: [
        { from: "a", to: "b", kind: "sql", label: "SQL", both: true },
        { from: "b", to: "c", kind: "event", label: "publish" },
    ],
    steps: [{ caption: "c", add: ["a", "b", "c"], connect: ["a-b", "b-c"], resource: { b: "topups + outbox" } }],
};

const svc = (id, at) => ({ id, kind: "service", label: id, at });

describe("flow tag placement", () => {
    it("places every tag of a three-node flow clear of every arrow", () => {
        const placed = placeTags(row);
        expect(placed.unplaced).toEqual([]);
        expect(Object.keys(placed.link)).toEqual(["a-b", "b-c"]);
        expect(Object.keys(placed.resource).sort()).toEqual(["b", "c"]);
        expect(clearOfLines(row, placed)).toBe(true);
    });

    it("no two tags overlap", () => {
        const placed = placeTags(row), nodes = byId(row);
        const boxes = [
            ...row.links.map((l) => box(placed.link[`${l.from}-${l.to}`], tagWidth(l.label))),
            ...Object.entries(placed.resource).map(([id, c]) => box(c, tagWidth(resourceText(row, id)))),
        ];
        for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
            const [a, b] = [boxes[i], boxes[j]];
            expect(a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1]).toBe(false);
        }
    });

    it("sizes a resource tag for the longest label it gets in any step", () => {
        // A store at [1, 0] starts 55 px right of the other store's axis and ends 81 px below it: a 1-char tag fits the
        // first spot, a 20-char one only fits the lowest spot, under the store's bottom edge.
        const flow = (label) => ({
            nodes: [{ id: "a", kind: "store", label: "DB", at: [0, 0], resource: { kind: "table", label: "t" } }, { id: "z", kind: "store", label: "z", at: [1, 0] }],
            links: [],
            steps: [{ caption: "c", add: ["a", "z"], resource: label && { a: label } }],
        });
        expect(resourceText(flow("x".repeat(20)), "a")).toBe("x".repeat(20));
        const short = placeTags(flow()), long = placeTags(flow("x".repeat(20)));
        expect(short.resource.a[1]).toBe(H + 24);
        expect(long.resource.a[1]).toBeGreaterThan(short.resource.a[1]);
        expect(long.unplaced).toEqual([]);
    });

    it("moves a link tag off a spot that crosses another arrow", () => {
        // Two links cross at their midpoints, so the first spot (above, at 50%) sits on the other arrow.
        const nodes = [svc("a", [0, 2]), svc("b", [4, 2]), svc("c", [2, 0]), svc("d", [2, 4])];
        const flow = { nodes, links: [{ from: "a", to: "b", kind: "http", label: "x" }, { from: "c", to: "d", kind: "http", label: "x" }], steps: [] };
        const placed = placeTags(flow);
        expect(placed.unplaced).toEqual([]);
        expect(clearOfLines(flow, placed)).toBe(true);
    });

    it("reports a tag that has no free spot", () => {
        // A 5 x 5 block of cells, every second one filled, and a 40-character tag on the middle link:
        // every candidate spot overlaps a block. If this fixture ever places, tighten the fixture, not the algorithm.
        const nodes = [];
        for (let gx = 0; gx <= 4; gx += 2) for (let gy = 0; gy <= 4; gy += 2) nodes.push({ id: `n${gx}${gy}`, kind: "service", label: "N", at: [gx, gy] });
        const flow = { nodes, links: [{ from: "n22", to: "n42", kind: "http", label: "x".repeat(40) }], steps: [{ caption: "c", add: nodes.map((n) => n.id), connect: ["n22-n42"] }] };
        expect(placeTags(flow).unplaced).toEqual(["link n22-n42"]);
    });
});

describe("flow tag placement with rows", () => {
    const flow = (extra = {}) => ({
        nodes: [svc("a", [0, 3]), svc("w", [6, 3])],
        rows: [{ id: "jobs", label: "jobs", tone: "event", at: [3.5, 3], dir: "-x", size: 3 }],
        links: [{ from: "a", to: "jobs", kind: "event", label: "enqueue" }, { from: "jobs", to: "w", kind: "job", label: "deliver" }],
        steps: [], ...extra,
    });
    it("places a row tag below its tray", () => {
        const placed = placeTags(flow()), [x, y] = placed.row.jobs;
        expect(placed.unplaced).toEqual([]);
        expect(y).toBeGreaterThan(Math.max(...trayOutline(flow().rows[0]).map((p) => p[1])));
        expect(Object.keys(placed.link)).toEqual(["a-jobs", "jobs-w"]);
        expect(Number.isFinite(x)).toBe(true);
    });
    it("returns an empty row map when there are no rows", () => {
        expect(placeTags(row).row).toEqual({});
    });
    it("treats a tray as an obstacle for a resource tag", () => {
        const store = { id: "s", kind: "store", label: "DB", at: [2, 0], resource: { kind: "table", label: "t" } }, front = project(store.at).y + H;
        const free = placeTags({ nodes: [store], links: [], steps: [] }).resource.s[1];
        expect(free).toBe(front + 24);
        const tray = { id: "t", label: "tr", tone: "sql", at: [2.5, 0.9], dir: "+y", size: 2 };
        const blocked = placeTags({ nodes: [store], rows: [tray], links: [], steps: [] });
        expect(blocked.resource.s[1] !== free || blocked.unplaced.length > 0).toBe(true);
    });
    it("reports a row tag that has no free spot", () => {
        const f = flow({ nodes: [svc("a", [0, 3]), svc("w", [6, 3]), svc("b", [3, 5]), svc("c", [1, 5]), svc("d", [4, 6])] });
        f.rows[0].label = "x".repeat(60);
        expect(placeTags(f).unplaced).toEqual(["row jobs"]);
    });
});
