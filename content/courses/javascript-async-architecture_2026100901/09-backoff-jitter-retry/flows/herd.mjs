export default {
    type: "timeline",
    title: "Retries after an outage",
    keep: ["retry", "A jitter", "B jitter"],
    span: 5000,
    tick: 1000,
    lanes: [
        { id: "fixedA", label: "A fixed", tone: "http" },
        { id: "fixedB", label: "B fixed", tone: "sql" },
        { id: "jitterA", label: "A jitter", tone: "event" },
        { id: "jitterB", label: "B jitter", tone: "job" },
    ],
    events: [
        ...[1000, 2000, 3000, 4000, 5000].map((at) => ({ lane: "fixedA", at, label: at === 1000 ? "retry" : undefined })),
        ...[1000, 2000, 3000, 4000, 5000].map((at) => ({ lane: "fixedB", at })),
        ...[620, 1920, 4020].map((at) => ({ lane: "jitterA", at, label: at === 620 ? "retry" : undefined })),
        ...[280, 1530, 3380].map((at) => ({ lane: "jitterB", at })),
    ],
    steps: [
        { caption: "After an outage at 0 ms, the clients with a fixed 1 s delay both retry at exactly 1000 ms. With jitter, the retries land at different random moments, for example B at 280 ms and A at 620 ms.", until: 1000 },
        { caption: "Fixed delays keep the herd in formation: A and B retry together again at 2000 and 3000 ms. The jittered retries stay apart.", until: 3000 },
        { caption: "Jittered waits grow (up to 2 s, then 4 s) but stay random, so the clients never line up. Backoff makes retries rarer; only jitter stops them landing together.", until: 5000 },
    ],
};
