export default {
    type: "timeline",
    title: "Advancing a fake clock by 3000 ms",
    span: 3000,
    tick: 1000,
    keep: ["advanceTimersByTime", "poll 1", "poll 2", "poll 3", "poll 4"],
    lanes: [
        { id: "sync", label: "sync advance", tone: "sql" },
        { id: "async", label: "async advance", tone: "event" },
    ],
    events: [
        { lane: "sync", at: 0, state: "ok", label: "poll 1" },
        { lane: "sync", at: 3000, state: "err", label: "microtask runs" },
        ...[0, 1000, 2000, 3000].map((at, i) => ({ lane: "async", at, state: "ok", label: `poll ${i + 1}` })),
    ],
    spans: [{ lane: "sync", from: 0, to: 3000, label: "advanceTimersByTime" }],
    steps: [
        { caption: "Both tests advance the fake clock by 3000 ms. The synchronous advance never yields; the async one pauses after each timer so promise callbacks can run.", until: 1000 },
        { caption: "In the async lane the continuation after each poll runs and schedules the next timer, so polls land at 1000 and 2000 ms. The sync lane has no new timer.", until: 2000 },
        { caption: "The async advance ends with four polls. In the sync lane the continuation runs only after the advance is over, too late for any timer inside the window.", until: 3000 },
    ],
};
