export default {
    title: "A trace dropped by a hand-written client",
    keep: ["order-service", "payment-service", "card-processor", "POST /payments", "POST /authorize", "trace 4bf92f35"],
    nodes: [
        { id: "order", kind: "service", label: "order-service", icon: "server", at: [0, 3] },
        { id: "pay", kind: "service", label: "payment-service", icon: "wallet", at: [3, 3] },
        { id: "card", kind: "service", label: "card-processor", icon: "cpu", at: [6, 3] },
    ],
    links: [
        { from: "order", to: "pay", kind: "http", label: "POST /payments" },
        { from: "pay", to: "card", kind: "http", label: "POST /authorize" },
    ],
    steps: [
        { caption: "One checkout crosses three services. Every hop should carry the traceparent header.",
          add: ["order", "pay", "card"], connect: ["order-pay", "pay-card"] },
        { caption: "order-service calls payment-service with traceparent: trace id 4bf92f35..., and its own span id as the parent id.",
          send: { from: "order", to: "pay", kind: "req" }, effect: { node: "pay", state: "ok", label: "trace 4bf92f35" } },
        { caption: "payment-service calls the card processor with an old HttpURLConnection helper: no traceparent leaves the service.",
          send: { from: "pay", to: "card", kind: "req" }, effect: { node: "card", state: "err", label: "new trace 9c1e0d7a" } },
        { caption: "The fix: build the RestClient from the auto-configured builder. Micrometer Tracing writes the header, with a new parent id for this hop.",
          send: { from: "pay", to: "card", kind: "req" }, effect: { node: "card", state: "ok", label: "trace 4bf92f35" } },
    ],
};
