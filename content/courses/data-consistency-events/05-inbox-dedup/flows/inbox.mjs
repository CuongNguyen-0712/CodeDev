export default {
    title: "A duplicate meets the inbox",
    keep: ["PostgreSQL", "Broker", "Consumer", "certificate-events", "inbox + course_stats", "deliver", "duplicate"],
    nodes: [
        { id: "broker", kind: "queue", label: "Broker", at: [0, 2], resource: { kind: "topic", label: "certificate-events" } },
        { id: "consumer", kind: "service", label: "Consumer", icon: "cpu", at: [3, 2] },
        { id: "db", kind: "store", label: "PostgreSQL", at: [6, 2], resource: { kind: "table", label: "inbox + course_stats" } },
    ],
    links: [
        { from: "broker", to: "consumer", kind: "event", label: "deliver" },
        { from: "consumer", to: "db", kind: "sql", label: "one transaction", both: true },
    ],
    steps: [
        { caption: "A certificate.issued message is on the topic. The consumer handles each copy in one transaction.",
          add: ["broker", "consumer", "db"], connect: ["broker-consumer", "consumer-db"] },
        { caption: "The first copy arrives.",
          send: { from: "broker", to: "consumer", kind: "evt" }, effect: { node: "consumer", state: "work", label: "first copy" } },
        { caption: "The INSERT into the inbox returns 1 row, so the counter is updated in the same transaction. Both commit together.",
          send: { from: "consumer", to: "db", kind: "req" }, effect: { node: "db", state: "ok", label: "inbox row + counter" } },
        { caption: "The process dies before the ack, so the broker delivers the same message again.",
          send: { from: "broker", to: "consumer", kind: "evt" }, effect: { node: "consumer", state: "recv", label: "duplicate" } },
        { caption: "The INSERT finds the id already in the inbox and returns 0 rows. The consumer changes nothing and acks.",
          send: { from: "consumer", to: "db", kind: "req" }, effect: { node: "db", state: "err", label: "id exists: skipped" } },
    ],
};
