export default {
    title: "A hot key expires",
    keep: ["Customers", "MenuService", "PostgreSQL", "Cache", "menu_items", "SQL", "get, put", "GET menu"],
    nodes: [
        { id: "client", kind: "actor", label: "Customers", at: [0, 3] },
        { id: "svc", kind: "service", label: "MenuService", icon: "server", at: [3, 3] },
        { id: "cache", kind: "store", label: "Cache", at: [3, 1] },
        { id: "db", kind: "store", label: "PostgreSQL", at: [6, 3], resource: { kind: "table", label: "menu_items" } },
    ],
    links: [
        { from: "client", to: "svc", kind: "http", label: "GET menu", both: true },
        { from: "svc", to: "cache", kind: "event", label: "get, put", both: true },
        { from: "svc", to: "db", kind: "sql", label: "SQL" },
    ],
    steps: [
        { caption: "Cache-aside: MenuService reads the cache and, on a miss, loads the menu from PostgreSQL in about 200 ms.",
          add: ["client", "svc", "cache", "db"], connect: ["client-svc", "svc-cache", "svc-db"] },
        { caption: "Menu 41 expires, 60 s after it was written.", effect: { node: "cache", state: "err", label: "menu 41 expired" } },
        { caption: "In the next 200 ms, 812 requests for menu 41 all miss.", send: { from: "client", to: "svc", kind: "req" }, effect: { node: "svc", state: "recv", label: "812 requests" } },
        { caption: "Each one runs the same query: 812 copies at once, and checkout p99 goes from 180 ms to 3,140 ms.",
          send: { from: "svc", to: "db", kind: "req" }, effect: { node: "db", state: "err", label: "812 identical queries" } },
        { caption: "The fix: one load per key. With Caffeine's AsyncLoadingCache, concurrent misses for a key share one load.",
          send: { from: "client", to: "svc", kind: "req" }, effect: { node: "svc", state: "work", label: "misses share 1 load" } },
        { caption: "In the lesson's test, 500 concurrent requests for a cold menu cause a single query.",
          send: { from: "svc", to: "db", kind: "req" }, effect: { node: "db", state: "ok", label: "1 query" } },
        { caption: "The result is cached, and every waiting caller gets the same answer.",
          send: { from: "svc", to: "cache", kind: "req" }, effect: { node: "cache", state: "ok", label: "menu 41 cached" } },
    ],
};
