export default {
    type: "timeline",
    unit: "s",
    title: "ALTER TABLE waits behind a report",
    keep: ["report", "ALTER TABLE", "ALTER", "214 waiting", "214 go through", "3 ms"],
    span: 130,
    tick: 10,
    lanes: [
        { id: "report", label: "report", tone: "sql" },
        { id: "alter", label: "ALTER TABLE", tone: "job" },
        { id: "queries", label: "queries", tone: "http" },
    ],
    events: [
        { lane: "alter", at: 6, state: "recv" },
        { lane: "queries", at: 7, state: "err" },
        { lane: "alter", at: 125, state: "ok", label: "3 ms" },
        { lane: "queries", at: 125, state: "ok", label: "214 go through" },
    ],
    spans: [
        { lane: "report", from: 0, to: 125, label: "reading orders" },
        { lane: "alter", from: 6, to: 125, label: "waiting for lock" },
        { lane: "queries", from: 7, to: 125, label: "214 waiting" },
    ],
    steps: [
        { caption: "The weekly report is already reading orders, so it holds an ACCESS SHARE lock.", until: 6 },
        { caption: "The ALTER TABLE asks for ACCESS EXCLUSIVE, which conflicts with the report's read. It waits for its lock.", until: 7 },
        { caption: "Every later query on orders waits behind the ALTER, even a plain SELECT. The api pool fills with waiting queries and the health checks time out.", until: 125 },
        { caption: "When the report finishes, the ALTER runs in 3 ms and the 214 waiting queries go through at once. About two minutes of outage for 3 ms of work.", until: 130 },
    ],
};
