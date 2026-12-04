export default {
    title: "Charge once, replay the answer",
    keep: ["Client", "API", "PostgreSQL", "Provider", "idempotency_keys", "HTTPS", "SQL", "charge", "in_flight"],
    nodes: [
        { id: "client", kind: "actor", label: "Client", at: [0, 3] },
        { id: "api", kind: "service", label: "API", icon: "globe", at: [2, 3] },
        { id: "db", kind: "store", label: "PostgreSQL", at: [2, 1], resource: { kind: "table", label: "idempotency_keys" } },
        { id: "provider", kind: "service", label: "Provider", icon: "wallet", at: [4, 3] },
    ],
    links: [
        { from: "client", to: "api", kind: "http", label: "HTTPS", both: true },
        { from: "api", to: "db", kind: "sql", label: "SQL", both: true },
        { from: "api", to: "provider", kind: "http", label: "charge" },
    ],
    steps: [
        { caption: "The server keeps one row per Idempotency-Key in PostgreSQL, so every API instance sees the same keys.",
          add: ["client", "api", "db", "provider"], connect: ["client-api", "api-db", "api-provider"] },
        { caption: "POST /payments arrives with an Idempotency-Key.", send: { from: "client", to: "api", kind: "req" }, effect: { node: "api", state: "recv", label: "request in" } },
        { caption: "The API reserves the key with INSERT ... ON CONFLICT DO NOTHING. One row was inserted, so this request owns the key.",
          send: { from: "api", to: "db", kind: "req" }, effect: { node: "db", state: "ok", label: "in_flight" } },
        { caption: "Only now does the API call the payment provider.", send: { from: "api", to: "provider", kind: "req" }, effect: { node: "provider", state: "ok", label: "charged once" } },
        { caption: "The API stores the response and marks the key completed, but the reply is lost and the client sees a timeout.",
          send: { from: "api", to: "client", kind: "res", lost: true }, effect: { node: "client", state: "err", label: "timeout" } },
        { caption: "The client retries with the same key.", send: { from: "client", to: "api", kind: "req" }, effect: { node: "api", state: "recv", label: "retry, same key" } },
        { caption: "The key is found, completed, with the same request hash.", send: { from: "api", to: "db", kind: "req" }, effect: { node: "db", state: "ok", label: "completed, same hash" } },
        { caption: "The API replays the stored response. The provider is not called a second time.",
          send: { from: "api", to: "client", kind: "res" }, effect: { node: "client", state: "ok", label: "201 replayed" } },
    ],
};
