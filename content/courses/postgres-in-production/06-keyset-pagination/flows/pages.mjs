const ids = (p, n) => Array.from({ length: n }, (_, i) => ({ id: `${p}${n - i}`, label: `o${n - i}` }));

export default {
    title: "OFFSET against keyset pages",
    keep: ["o1", "o2", "o3", "o4", "o5", "o6", "page 1", "cursor", "seen twice", "skipped", "orders", "OFFSET", "keyset"],
    nodes: [],
    rows: [
        { id: "t1", label: "orders", tone: "sql", at: [0, 0], dir: "+x", size: 4 },
        { id: "offset", label: "OFFSET", tone: "event", at: [2, 2], dir: "+x", size: 6 },
        { id: "keyset", label: "keyset", tone: "job", at: [4, 4], dir: "+x", size: 6 },
    ],
    items: [...ids("a", 4), ...ids("b", 6), ...ids("c", 6)],
    links: [],
    steps: [
        { caption: "Newest orders first, 2 per page here (50 in the lesson). The table holds o4, o3, o2 and o1.",
          beats: ["a4", "a3", "a2", "a1"].map((item) => ({ push: { row: "t1", item } })) },
        { caption: "Page 1 returns o4 and o3. Both ways of paging read the same rows so far.",
          beats: ["a4", "a3"].map((item) => ({ mark: { item, state: "ok", label: "page 1", tone: "sql" } })) },
        { caption: "Two new orders arrive while the manager reads: o5 and o6 land on top and every row moves down two places (the OFFSET and keyset rows show the same table).",
          beats: [6, 5, 4, 3, 2, 1].map((n) => ({ push: { row: "offset", item: `b${n}` }, put: { row: "keyset", slot: 6 - n, item: `c${n}` } })) },
        { caption: "OFFSET 2 skips the first two rows, o6 and o5, and returns o4 and o3 again: the last two orders of page 1 show up a second time.",
          beats: [
              { mark: { item: "b6", state: "work", label: "skipped", tone: "muted" } },
              { mark: { item: "b5", state: "work", label: "skipped", tone: "muted" } },
              { mark: { item: "b4", state: "err", label: "seen twice", tone: "err" } },
              { mark: { item: "b3", state: "err", label: "seen twice", tone: "err" } },
          ] },
        { caption: "Keyset seeks from the last row of page 1, o3: it asks for the rows after it. New orders above the cursor change nothing, and page 2 is o2 and o1.",
          beats: [
              { mark: { item: "c3", state: "recv", label: "cursor", tone: "sql" } },
              { mark: { item: "c2", state: "ok", label: "next page", tone: "job" } },
              { mark: { item: "c1", state: "ok", label: "next page", tone: "job" } },
          ] },
    ],
};
