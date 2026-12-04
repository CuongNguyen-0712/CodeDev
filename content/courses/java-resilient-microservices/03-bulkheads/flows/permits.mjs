export default {
    title: "Reports cannot take every connection",
    keep: ["Finance", "Customer", "order-service", "PostgreSQL", "GET /reports", "POST /checkouts", "SQL", "BulkheadFullException"],
    nodes: [
        { id: "finance", kind: "actor", label: "Finance", at: [0, 1] },
        { id: "shopper", kind: "actor", label: "Customer", at: [0, 3] },
        { id: "api", kind: "service", label: "order-service", icon: "server", at: [3, 2] },
        { id: "db", kind: "store", label: "PostgreSQL", at: [6, 3] },
    ],
    links: [
        { from: "finance", to: "api", kind: "http", label: "GET /reports" },
        { from: "shopper", to: "api", kind: "http", label: "POST /checkouts" },
        { from: "api", to: "db", kind: "sql", label: "SQL" },
    ],
    steps: [
        { caption: "The reports bulkhead allows 2 concurrent exports (max-concurrent-calls 2). The connection pool has 10 connections.",
          add: ["finance", "shopper", "api", "db"], connect: ["finance-api", "shopper-api", "api-db"] },
        { caption: "Finance starts two exports. Each takes a permit of the reports bulkhead.",
          send: { from: "finance", to: "api", kind: "req" }, effect: { node: "api", state: "work", label: "2 of 2 permits used" } },
        { caption: "Each export holds one database connection for about 4 minutes. That leaves 8 connections for everything else.",
          send: { from: "api", to: "db", kind: "req" }, effect: { node: "db", state: "work", label: "2 of 10 in use" } },
        { caption: "A third export finds no free permit. With max-wait-duration 0 it is rejected at once, and the controller answers 503 with Retry-After 120.",
          send: { from: "finance", to: "api", kind: "req" }, effect: { node: "api", state: "err", label: "BulkheadFullException" } },
        { caption: "Checkout does not share those permits, so it still gets a connection and is served.",
          send: { from: "shopper", to: "api", kind: "req" }, effect: { node: "api", state: "ok", label: "checkout served" } },
    ],
};
