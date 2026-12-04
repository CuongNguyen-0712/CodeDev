export default {
    title: "Pods, pools and PgBouncer",
    keep: ["PostgreSQL", "PgBouncer", "SQL", "12 x 20 = 240", "90 usable", "too many clients", "40 server conns"],
    nodes: [
        { id: "pods", kind: "service", label: "api pods", icon: "server", at: [0, 3] },
        { id: "db", kind: "store", label: "PostgreSQL", at: [4, 3] },
        { id: "pgb", kind: "service", label: "PgBouncer", icon: "repeat", at: [2, 3] },
    ],
    links: [
        { from: "pods", to: "db", kind: "sql", label: "SQL" },
        { from: "pods", to: "pgb", kind: "sql", label: "SQL" },
        { from: "pgb", to: "db", kind: "sql", label: "SQL" },
    ],
    steps: [
        { caption: "The HPA scales the api to 12 pods, and every pod opens a pool of up to 20 connections: 12 x 20 = 240 in the worst case.",
          add: ["pods", "db"], connect: ["pods-db"], effect: { node: "pods", state: "recv", label: "12 x 20 = 240" } },
        { caption: "PostgreSQL has max_connections 100: after 3 reserved and 7 other clients, 90 are left for the api.",
          effect: { node: "db", state: "work", label: "90 usable" } },
        { caption: "At the lunch peak the pods ask for more than 90 and PostgreSQL answers too many clients already.",
          send: { from: "pods", to: "db", kind: "req" }, effect: { node: "db", state: "err", label: "too many clients" } },
        { caption: "The quick fix: PgBouncer in transaction mode. The pods connect to it instead of the database.",
          disconnect: ["pods-db"], add: ["pgb"], connect: ["pods-pgb", "pgb-db"] },
        { caption: "PgBouncer accepts all the client connections, up to max_client_conn 400.",
          send: { from: "pods", to: "pgb", kind: "req" }, effect: { node: "pgb", state: "recv", label: "up to 240 clients" } },
        { caption: "It keeps only default_pool_size 40 server connections and lends one to a client for one transaction. The rest queue: slower, not broken.",
          send: { from: "pgb", to: "db", kind: "req" }, effect: { node: "db", state: "ok", label: "40 server conns" } },
    ],
};
