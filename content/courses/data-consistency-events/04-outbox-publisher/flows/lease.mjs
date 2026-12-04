export default {
    type: "timeline",
    title: "A crashed relay and the lease",
    unit: "s",
    keep: ["relay-a", "relay-b", "broker", "claim", "publish", "crash", "mark sent", "lease 30 s"],
    span: 40,
    tick: 10,
    lanes: [
        { id: "a", label: "relay-a", tone: "job" },
        { id: "b", label: "relay-b", tone: "job" },
        { id: "broker", label: "broker", tone: "event" },
    ],
    events: [
        { lane: "a", at: 0, state: "ok", label: "claim" },
        { lane: "broker", at: 2, state: "ok", label: "publish" },
        { lane: "a", at: 4, state: "err", label: "crash" },
        { lane: "b", at: 31, state: "ok", label: "claim" },
        { lane: "broker", at: 33, state: "work", label: "publish" },
        { lane: "b", at: 35, state: "ok", label: "mark sent" },
    ],
    spans: [{ lane: "a", from: 0, to: 30, label: "lease 30 s" }],
    steps: [
        { caption: "relay-a claims a row with a 30 s lease and publishes it. The times here are an example.", until: 3 },
        { caption: "relay-a crashes before it marks the row sent. Nobody releases the lease.", until: 30 },
        { caption: "After 30 s the lease has expired: relay-b claims the same row and publishes it again.", until: 33 },
        { caption: "relay-b marks the row sent. The broker saw the event twice, so consumers must deduplicate.", until: 40 },
    ],
};
