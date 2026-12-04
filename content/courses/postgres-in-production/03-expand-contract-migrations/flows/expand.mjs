export default {
    title: "Expand and contract",
    keep: ["PostgreSQL", "SQL", "orders", "customer_phone", "phone_e164", "customer_phone + phone_e164", "trigger", "5000 rows a batch", "DROP customer_phone", "only phone_e164"],
    nodes: [
        { id: "old", kind: "service", label: "old code", icon: "server", at: [0, 3] },
        { id: "db", kind: "store", label: "PostgreSQL", at: [3, 3], resource: { kind: "table", label: "orders" } },
        { id: "new", kind: "service", label: "new code", icon: "server", at: [3, 0] },
    ],
    links: [
        { from: "old", to: "db", kind: "sql", label: "SQL" },
        { from: "new", to: "db", kind: "sql", label: "SQL" },
    ],
    steps: [
        { caption: "The api pods run the old code, which uses the column customer_phone.",
          add: ["old", "db"], connect: ["old-db"], resource: { db: "customer_phone" } },
        { caption: "Release 1, expand: add the nullable column phone_e164 and a trigger that fills it for rows the old code inserts. The old code does not notice.",
          send: { from: "old", to: "db", kind: "req" }, effect: { node: "db", state: "ok", label: "trigger fills new" }, resource: { db: "customer_phone + phone_e164" } },
        { caption: "Backfill: convert the existing rows a few thousand at a time, each batch its own short transaction.",
          effect: { node: "db", state: "work", label: "5000 rows a batch" } },
        { caption: "Release 2 rolls out while old pods are still running: two versions at once. The new code writes both columns and reads phone_e164.",
          add: ["new"], connect: ["new-db"], send: { from: "new", to: "db", kind: "req" }, effect: { node: "db", state: "ok", label: "writes both columns" } },
        { caption: "Release 3 ships code that uses only phone_e164. When its rollout finishes, no pod runs code that needs customer_phone.",
          disconnect: ["old-db"], remove: ["old"], send: { from: "new", to: "db", kind: "req" }, effect: { node: "db", state: "ok", label: "only phone_e164" } },
        { caption: "Contract, in a later release: drop the trigger and customer_phone. Each step could be rolled back on its own.",
          effect: { node: "db", state: "ok", label: "DROP customer_phone" }, resource: { db: "phone_e164" } },
    ],
};
