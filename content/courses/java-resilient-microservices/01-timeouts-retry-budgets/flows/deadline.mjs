export default {
    type: "timeline",
    title: "Attempts inside a 2 s deadline",
    keep: ["timeout", "deadline", "backoff", "100 ms", "200 ms"],
    span: 2000,
    tick: 500,
    lanes: [
        { id: "deadline", label: "deadline", tone: "muted" },
        { id: "attempt", label: "attempt", tone: "http" },
        { id: "backoff", label: "backoff", tone: "job" },
    ],
    events: [
        { lane: "attempt", at: 800, state: "err", label: "timeout" },
        { lane: "attempt", at: 1700, state: "err", label: "timeout" },
        { lane: "deadline", at: 2000, state: "err", label: "deadline" },
    ],
    spans: [
        { lane: "deadline", from: 0, to: 2000, label: "2 s in total" },
        { lane: "attempt", from: 0, to: 800, label: "attempt 1" },
        { lane: "backoff", from: 800, to: 900, label: "100 ms" },
        { lane: "attempt", from: 900, to: 1700, label: "attempt 2" },
        { lane: "backoff", from: 1700, to: 1900, label: "200 ms" },
        { lane: "attempt", from: 1900, to: 2000, label: "left" },
    ],
    steps: [
        { caption: "An example with the lesson's settings: the checkout has a 2 s deadline for payment and each attempt a read timeout of 800 ms. A slow provider makes attempt 1 time out at 800 ms.", until: 800 },
        { caption: "Backoff: wait 100 ms, then attempt 2, which times out at 1,700 ms. The next wait doubles to 200 ms.", until: 1700 },
        { caption: "Attempt 3 gets only the 100 ms left of the 2 s, never a full 800 ms. At 2 s the deadline ends the checkout.", until: 2000 },
    ],
};
