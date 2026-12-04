export default {
    title: "The second request with the same key",
    keep: ["Customer app", "payment-service", "PostgreSQL", "idempotency_keys", "HTTPS", "SQL", "201"],
    nodes: [
        { id: "app", kind: "actor", label: "Customer app", at: [0, 3] },
        { id: "api", kind: "service", label: "payment-service", icon: "wallet", at: [3, 3] },
        { id: "db", kind: "store", label: "PostgreSQL", at: [3, 1], resource: { kind: "table", label: "idempotency_keys" } },
    ],
    links: [
        { from: "app", to: "api", kind: "http", label: "HTTPS", both: true },
        { from: "api", to: "db", kind: "sql", label: "SQL", both: true },
    ],
    steps: [
        { caption: "The app generates a UUID when the user taps Pay and sends it as the Idempotency-Key of POST /payments.",
          add: ["app", "api", "db"], connect: ["app-api", "api-db"] },
        { caption: "The request reaches payment-service.", send: { from: "app", to: "api", kind: "req" }, effect: { node: "api", state: "recv", label: "first request" } },
        { caption: "It claims the key first: INSERT (key, request hash) with a unique constraint on the key.",
          send: { from: "api", to: "db", kind: "req" }, effect: { node: "db", state: "ok", label: "key claimed" } },
        { caption: "Then it charges the card and stores status 201 and the response body on the key's row.",
          send: { from: "api", to: "db", kind: "req" }, effect: { node: "db", state: "ok", label: "201 stored" } },
        { caption: "The answer is lost on the way back: the app never receives it.",
          send: { from: "api", to: "app", kind: "res", lost: true }, effect: { node: "app", state: "err", label: "no answer" } },
        { caption: "The app retries with the same key.", send: { from: "app", to: "api", kind: "req" }, effect: { node: "api", state: "recv", label: "same key again" } },
        { caption: "The claim finds the key already there, and the row holds a finished answer.",
          send: { from: "api", to: "db", kind: "req" }, effect: { node: "db", state: "work", label: "key already exists" } },
        { caption: "payment-service returns the kept answer without charging again.",
          send: { from: "api", to: "app", kind: "res" }, effect: { node: "app", state: "ok", label: "201, one charge" } },
    ],
};
