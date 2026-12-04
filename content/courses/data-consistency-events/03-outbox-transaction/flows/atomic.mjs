export default {
    title: "One transaction, two rows",
    keep: ["COMMIT", "ROLLBACK", "PostgreSQL", "wallets + outbox", "Relay", "Points service"],
    nodes: [
        { id: "svc", kind: "service", label: "Points service", icon: "server", at: [0, 2] },
        { id: "db", kind: "store", label: "PostgreSQL", at: [3, 2], resource: { kind: "table", label: "wallets + outbox" } },
        { id: "relay", kind: "service", label: "Relay", icon: "repeat", at: [6, 2] },
    ],
    links: [
        { from: "svc", to: "db", kind: "sql", label: "one transaction", both: true },
        { from: "db", to: "relay", kind: "job", label: "pending rows" },
    ],
    steps: [
        { caption: "The award command opens one transaction and writes every row through the same handle.",
          add: ["svc", "db", "relay"], connect: ["svc-db", "db-relay"] },
        { caption: "It updates the wallet and inserts the points.awarded outbox row in that transaction.",
          send: { from: "svc", to: "db", kind: "req" }, effect: { node: "db", state: "work", label: "wallet + outbox row" } },
        { caption: "If the balance cap check throws, both rows roll back together. No event exists.",
          effect: { node: "db", state: "err", label: "ROLLBACK" } },
        { caption: "When the checks pass, both rows commit with one COMMIT.",
          send: { from: "svc", to: "db", kind: "req" }, effect: { node: "db", state: "ok", label: "both rows committed" } },
        { caption: "Only now can the relay find the pending outbox row and publish it.",
          send: { from: "db", to: "relay", kind: "evt" }, effect: { node: "relay", state: "recv", label: "1 outbox row" } },
    ],
};
