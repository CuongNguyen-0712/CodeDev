export default {
    title: "Replay with a high-water mark",
    keep: ["Consumer", "PostgreSQL", "partition", "projection_offsets", "last_offset 103", "last_offset 106", "o101", "o102", "o103", "o104", "o105", "o106", "claim"],
    nodes: [
        { id: "consumer", kind: "service", label: "Consumer", icon: "cpu", at: [5, 1] },
        { id: "db", kind: "store", label: "PostgreSQL", at: [5, 4], resource: { kind: "table", label: "last_offset 103" } },
    ],
    rows: [
        { id: "part", label: "partition", tone: "event", at: [3.5, 1], dir: "-x", size: 6 },
    ],
    items: ["o101", "o102", "o103", "o104", "o105", "o106"].map((id) => ({ id, label: id })),
    links: [
        { from: "part", to: "consumer", kind: "event", label: "read" },
        { from: "consumer", to: "db", kind: "sql", label: "claim", both: true },
    ],
    steps: [
        { caption: "The leaderboard reads one partition. The table projection_offsets already says the last applied offset is 103.",
          add: ["consumer", "db"], connect: ["part-consumer", "consumer-db"],
          beats: ["o101", "o102", "o103", "o104", "o105", "o106"].map((item) => ({ push: { row: "part", item } })) },
        { caption: "After a replay the group is reset to the start. Events at or below the mark are skipped: the claim returns no row.",
          beats: ["o101", "o102", "o103"].map((n) => ({ pop: { row: "part", to: "consumer" }, effect: { node: "consumer", state: "work", label: "skipped" } })) },
        { caption: "o104 is above the mark. The claim succeeds and the score changes in the same transaction.",
          beats: [
              { pop: { row: "part", to: "consumer" }, effect: { node: "consumer", state: "recv", label: "o104" } },
              { send: { from: "consumer", to: "db", kind: "req" }, effect: { node: "db", state: "ok", label: "score + mark 104" } },
          ] },
        { caption: "o105 and o106 follow the same way. Every event is applied once, even though the replay started from the beginning.",
          beats: [
              { pop: { row: "part", to: "consumer" }, effect: { node: "consumer", state: "recv", label: "o105" } },
              { pop: { row: "part", to: "consumer" }, effect: { node: "consumer", state: "recv", label: "o106" } },
              { send: { from: "consumer", to: "db", kind: "req" }, effect: { node: "db", state: "ok", label: "mark 106" } },
          ] },
    ],
};
