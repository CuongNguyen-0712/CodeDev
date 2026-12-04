export default {
    type: "timeline",
    title: "The gap between two writes",
    keep: ["COMMIT", "publish", "crash", "A: database", "A: broker", "B: broker", "B: database"],
    span: 100,
    tick: 25,
    lanes: [
        { id: "adb", label: "A: database", tone: "sql" },
        { id: "abroker", label: "A: broker", tone: "event" },
        { id: "bbroker", label: "B: broker", tone: "event" },
        { id: "bdb", label: "B: database", tone: "sql" },
    ],
    events: [
        { lane: "adb", at: 10, state: "ok", label: "COMMIT" },
        { lane: "abroker", at: 40, state: "err", label: "crash" },
        { lane: "bbroker", at: 60, state: "ok", label: "publish" },
        { lane: "bdb", at: 90, state: "err", label: "crash" },
    ],
    steps: [
        { caption: "Order A: commit, then publish. The row is committed first.", until: 25 },
        { caption: "The process dies before the publish: the row exists, the event never does. A lost event.", until: 50 },
        { caption: "Order B: publish, then commit. The broker acknowledges the event first.", until: 75 },
        { caption: "The commit fails or the process dies: the event exists, the row never does. A ghost event.", until: 100 },
    ],
};
