const call = (item, bad, extra = {}) => ({ push: { row: "window", item, from: "breaker" }, mark: { item, state: bad ? "err" : "ok", ...(bad ? { tone: "err" } : {}) }, ...extra });
export default {
    title: "A breaker closes, opens and probes",
    keep: ["order-service", "CircuitBreaker", "window", "CLOSED", "OPEN", "HALF_OPEN", "ok", "fail", "record", "call", "call not permitted"],
    nodes: [
        { id: "order", kind: "service", label: "order-service", icon: "server", at: [0, 3] },
        { id: "breaker", kind: "service", label: "CircuitBreaker", icon: "lock", at: [2, 3] },
        { id: "matching", kind: "service", label: "Courier match", icon: "cpu", at: [4, 3] },
    ],
    rows: [{ id: "window", label: "window", tone: "event", at: [2.5, 0.5], dir: "-x", size: [5, 2] }],
    items: [..."12345678"].map((n) => ({ id: `c${n}`, label: ["2", "4", "5"].includes(n) ? "fail" : "ok" })),
    links: [
        { from: "order", to: "breaker", kind: "http", label: "call" },
        { from: "breaker", to: "matching", kind: "http", label: "call" },
        { from: "breaker", to: "window", kind: "event", label: "record" },
    ],
    steps: [
        { caption: "CLOSED: calls to courier-matching go through the breaker, which records each result in a window of the last 10 calls.",
          add: ["order", "breaker", "matching"], connect: ["order-breaker", "breaker-matching", "breaker-window"],
          effect: { node: "breaker", state: "ok", label: "CLOSED" } },
        { caption: "One call succeeds and one fails. With minimum-number-of-calls at 5, nothing is decided yet: one error is 1 call, not a 100% failure rate.",
          beats: [call("c1", false), call("c2", true)] },
        { caption: "Three more calls: the fifth recorded call makes 3 failures out of 5, a 60% failure rate against the 50% threshold. The breaker opens.",
          beats: [call("c3", false), call("c4", true), call("c5", true, { effect: { node: "breaker", state: "err", label: "OPEN" } })] },
        { caption: "OPEN: the next order fails at once with CallNotPermittedException, without touching courier-matching. The fallback queues the order.",
          send: { from: "order", to: "breaker", kind: "req" }, effect: { node: "breaker", state: "err", label: "call not permitted" } },
        { caption: "After the 5 s wait in the open state, the next call moves the breaker to HALF_OPEN, and each change of state starts a new, empty window.",
          beats: [0, 1, 2, 3, 4].map((slot) => ({ clear: { row: "window", slot }, ...(slot === 0 ? { send: { from: "order", to: "breaker", kind: "req" }, effect: { node: "breaker", state: "work", label: "HALF_OPEN" } } : {}) })) },
        { caption: "The 3 permitted trial calls succeed, so the breaker closes again.",
          beats: [call("c6", false), call("c7", false), call("c8", false, { effect: { node: "breaker", state: "ok", label: "CLOSED" } })] },
    ],
};
