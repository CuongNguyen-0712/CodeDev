export default {
    type: "timeline",
    unit: "h",
    title: "Dump, WAL and replay to a moment",
    keep: ["pg_dump", "WAL", "40 GB dump", "DELETE 9000", "14:05:11"],
    span: 15,
    tick: 1,
    lanes: [
        { id: "dump", label: "pg_dump", tone: "sql" },
        { id: "wal", label: "WAL", tone: "event" },
        { id: "restore", label: "restore", tone: "http" },
    ],
    events: [
        { lane: "dump", at: 2, state: "ok", label: "40 GB dump" },
        { lane: "restore", at: 14.0864, state: "ok", label: "14:05:11" },
        { lane: "wal", at: 14.0867, state: "err", label: "DELETE 9000" },
    ],
    spans: [
        { lane: "wal", from: 0, to: 15, label: "archived continuously" },
    ],
    steps: [
        { caption: "At 02:00 the nightly pg_dump runs. The managed database also keeps a daily base backup and archives WAL continuously.", until: 2 },
        { caption: "A base backup plus the WAL after it can be replayed to a chosen moment: one second before the bad commit, 14:05:11. The DELETE comes one second later, so on this axis the two marks nearly touch.", until: 14.0864 },
        { caption: "At 14:05:12 the DELETE removes 9,000 orders. Restoring the dump alone would lose every order since 02:00; the replay to 14:05:11 loses none before the DELETE.", until: 15 },
    ],
};
