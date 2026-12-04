export default {
    title: "A saga steps forward, then undoes",
    keep: ["order-service", "Payments", "Couriers", "Restaurants", "call"],
    nodes: [
        { id: "orch", kind: "service", label: "order-service", icon: "server", at: [3, 1] },
        { id: "pay", kind: "service", label: "Payments", icon: "wallet", at: [1, 3] },
        { id: "cour", kind: "service", label: "Couriers", icon: "clock", at: [3, 3] },
        { id: "rest", kind: "service", label: "Restaurants", icon: "globe", at: [5, 3] },
    ],
    links: [
        { from: "orch", to: "pay", kind: "http", label: "call" },
        { from: "orch", to: "cour", kind: "http", label: "call" },
        { from: "orch", to: "rest", kind: "http", label: "call" },
    ],
    steps: [
        { caption: "The checkout saga: the orchestrator in order-service calls payments, couriers and the restaurant in turn. No transaction spans them.",
          add: ["orch", "pay", "cour", "rest"], connect: ["orch-pay", "orch-cour", "orch-rest"] },
        { caption: "authorize-payment succeeds.", send: { from: "orch", to: "pay", kind: "req" }, effect: { node: "pay", state: "ok", label: "authorized" } },
        { caption: "reserve-courier succeeds.", send: { from: "orch", to: "cour", kind: "req" }, effect: { node: "cour", state: "ok", label: "courier reserved" } },
        { caption: "confirm-restaurant is the pivot, and the restaurant rejects. The steps before it can be compensated, so the orchestrator starts undoing them.",
          send: { from: "orch", to: "rest", kind: "req" }, effect: { node: "rest", state: "err", label: "rejected" } },
        { caption: "Newest first: it releases the courier.", send: { from: "orch", to: "cour", kind: "req" }, effect: { node: "cour", state: "ok", label: "courier released" } },
        { caption: "Then it voids the payment authorization. The log shows the courier released first, the payment voided second.",
          send: { from: "orch", to: "pay", kind: "req" }, effect: { node: "pay", state: "ok", label: "authorization voided" } },
    ],
};
