export default {
    title: "Two requests, one Redis lock",
    keep: ["API A", "API B", "Redis", "SET NX PX", "409 PAYMENT_IN_PROGRESS"],
    nodes: [
        { id: "apiA", kind: "service", label: "API A", icon: "globe", at: [0, 1] },
        { id: "apiB", kind: "service", label: "API B", icon: "globe", at: [0, 3] },
        { id: "redis", kind: "store", label: "Redis", at: [3, 2] },
    ],
    links: [
        { from: "apiA", to: "redis", kind: "job", label: "SET NX PX", both: true },
        { from: "apiB", to: "redis", kind: "job", label: "SET NX PX", both: true },
    ],
    steps: [
        { caption: "The customer double-taps Pay on wallet-42. The two requests land on different API instances, and both use the same Redis.",
          add: ["apiA", "apiB", "redis"], connect: ["apiA-redis", "apiB-redis"] },
        { caption: "API A runs SET lock:wallet:wallet-42 with a random token, NX and PX 5000. Redis answers OK: API A holds the lock.",
          send: { from: "apiA", to: "redis", kind: "req" }, effect: { node: "redis", state: "ok", label: "OK, key set" } },
        { caption: "API B sends the same SET. The key exists, Redis returns nil, and API B fails fast with 409 instead of waiting.",
          send: { from: "apiB", to: "redis", kind: "req" }, effect: { node: "apiB", state: "err", label: "409 PAYMENT_IN_PROGRESS" } },
        { caption: "API A is alone in the critical section and runs the debit.", effect: { node: "apiA", state: "work", label: "debit 80,000" } },
        { caption: "API A releases the lock, checking its token first. Without a release, the key would still expire after 5 seconds.",
          send: { from: "apiA", to: "redis", kind: "req" }, effect: { node: "redis", state: "ok", label: "lock released" } },
    ],
};
