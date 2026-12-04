export default {
    type: "timeline",
    unit: "s",
    title: "An idle transaction holds a lock",
    keep: ["pid 31337", "pid 31401", "pid 31402", "idle in transaction", "terminated"],
    span: 40,
    tick: 10,
    lanes: [
        { id: "holder", label: "pid 31337", tone: "sql" },
        { id: "first", label: "pid 31401", tone: "http" },
        { id: "second", label: "pid 31402", tone: "http" },
    ],
    events: [
        { lane: "holder", at: 0, state: "work" },
        { lane: "first", at: 8, state: "err" },
        { lane: "second", at: 17, state: "err" },
        { lane: "holder", at: 30, state: "err", label: "terminated" },
        { lane: "first", at: 30, state: "ok", label: "proceeds" },
        { lane: "second", at: 30, state: "ok", label: "proceeds" },
    ],
    spans: [
        { lane: "holder", from: 0, to: 30, label: "idle in transaction" },
        { lane: "first", from: 8, to: 30, label: "waiting for lock" },
        { lane: "second", from: 17, to: 30, label: "waiting for lock" },
    ],
    steps: [
        { caption: "A checkout locks the order row with SELECT ... FOR UPDATE, then waits for the payment provider. Its session is idle in transaction and still holds the lock.", until: 8 },
        { caption: "Other checkouts for the same order queue behind it: pid 31401 at 8 s, pid 31402 at 17 s. Their wait_event_type is Lock.", until: 20 },
        { caption: "With idle_in_transaction_session_timeout = '30s', the database terminates the idle session at 30 s, rolls back its transaction and frees the lock.", until: 30 },
        { caption: "The waiting checkouts go on. pg_cancel_backend would have changed nothing: the session runs no query, so only terminating it frees its locks.", until: 40 },
    ],
};
