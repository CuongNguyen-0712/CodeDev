export default {
    title: "A stampede, then single-flight",
    keep: ["API", "Redis", "PostgreSQL", "products", "read", "load"],
    nodes: [
        { id: "api", kind: "service", label: "API", icon: "globe", at: [0, 2] },
        { id: "redis", kind: "store", label: "Redis", at: [3, 0] },
        { id: "db", kind: "store", label: "PostgreSQL", at: [3, 4], resource: { kind: "table", label: "products" } },
    ],
    links: [
        { from: "api", to: "redis", kind: "job", label: "read", both: true },
        { from: "api", to: "db", kind: "sql", label: "load", both: true },
    ],
    steps: [
        { caption: "The API serves a hot product with cache-aside: read Redis, and on a miss load from the database.",
          add: ["api", "redis", "db"], connect: ["api-redis", "api-db"] },
        { caption: "The hot key expires. Thousands of requests per second all miss at the same moment.",
          send: { from: "api", to: "redis", kind: "req" }, effect: { node: "redis", state: "err", label: "miss" } },
        { caption: "Without coalescing, each miss runs its own query: 3,000 rps x 0.4 s is about 1,200 identical queries.",
          send: { from: "api", to: "db", kind: "req" }, effect: { node: "db", state: "err", label: "1,200 duplicate queries" } },
        { caption: "With single-flight the process keeps one promise per key. The first miss starts the load and every other miss waits for it.",
          effect: { node: "api", state: "work", label: "1 load, others wait" } },
        { caption: "One query goes to the database.", send: { from: "api", to: "db", kind: "req" }, effect: { node: "db", state: "ok", label: "1 query" } },
        { caption: "The result is written to Redis with its TTL and shared with every waiter.",
          send: { from: "api", to: "redis", kind: "req" }, effect: { node: "redis", state: "ok", label: "cached, EX 60" } },
    ],
};
