const live = [1, 2, 3, 4].map((n) => ({ id: `a${n}`, label: `c${n} v1` }));
const next = [1, 2, 3, 4].map((n) => ({ id: `b${n}`, label: `c${n} v2` }));

export default {
    title: "Dead rows, vacuum and the file",
    keep: [...live, ...next, { label: "c1 v3" }, { label: "c2 v3" }].map((i) => i.label).concat("courier_locations"),
    nodes: [],
    rows: [{ id: "file", label: "courier_locations", tone: "sql", at: [0, 0], dir: "+x", size: [4, 2] }],
    items: [...live, ...next, { id: "d1", label: "c1 v3" }, { id: "d2", label: "c2 v3" }],
    links: [],
    steps: [
        { caption: "The table file holds one row version for each of 4 couriers. Eight slots are enough for the story.",
          beats: ["a1", "a2", "a3", "a4"].map((item) => ({ push: { row: "file", item } })) },
        { caption: "Every position update writes a new row version and marks the old one dead. Readers with an older snapshot may still need it, so it stays.",
          beats: [1, 2, 3, 4].map((n) => ({ push: { row: "file", item: `b${n}` }, mark: { item: `a${n}`, state: "err", label: "dead", tone: "err" } })) },
        { caption: "Vacuum removes the dead versions and marks their slots reusable. It cannot remove them while an old transaction or replication slot holds the horizon back.",
          beats: [0, 1, 2, 3].map((slot) => ({ clear: { row: "file", slot } })) },
        { caption: "New versions reuse the freed slots, so the file does not need to grow.",
          beats: [1, 2].map((n) => ({ put: { row: "file", slot: n - 1, item: `d${n}` }, mark: { item: `b${n}`, state: "err", label: "dead", tone: "err" } })) },
        { caption: "The file keeps its size: vacuum frees space inside it. Shrinking a bloated table needs a rewrite, VACUUM FULL or pg_repack." },
    ],
};
