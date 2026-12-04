export default {
    type: "timeline",
    unit: "h",
    title: "Base backup plus WAL replay",
    keep: ["pg_dump", "WAL", "40 GB dump", "base backup", "DELETE 9000", "14:05:11", "replay WAL"],
    span: 15,
    tick: 1,
    lanes: [
        { id: "dump", label: "pg_dump", tone: "sql" },
        { id: "base", label: "base backup", tone: "job" },
        { id: "wal", label: "WAL", tone: "event" },
        { id: "restore", label: "restore", tone: "http" },
    ],
    events: [
        { lane: "dump", at: 2, state: "ok", label: "40 GB dump" },
        { lane: "base", at: 2, state: "ok", label: "base backup" },
        { lane: "restore", at: 14.0864, state: "ok", label: "14:05:11" },
        { lane: "wal", at: 14.0867, state: "err", label: "DELETE 9000" },
    ],
    spans: [
        { lane: "wal", from: 2, to: 15, label: "archived continuously" },
        { lane: "restore", from: 2, to: 14.0864, label: "replay WAL" },
    ],
    steps: [
        { caption: "At 02:00 the nightly pg_dump runs, and the managed database takes its daily base backup.", until: 2 },
        { caption: "From then on every finished WAL segment is archived. A base backup plus the WAL since it started can be replayed to a chosen moment: one second before the bad commit, 14:05:11.", until: 14.0864 },
        { caption: "At 14:05:12 the DELETE removes 9,000 orders. Restoring the dump alone would lose every order since 02:00; the replay to 14:05:11 loses none before the DELETE.", until: 15 },
    ],
};
