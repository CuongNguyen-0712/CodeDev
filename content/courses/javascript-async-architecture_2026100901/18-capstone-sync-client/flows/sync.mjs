export default {
    title: "One lane per job through the outbox",
    keep: ["Sync client", "Jobs API", "outbox", "job-17", "job-18", "job-21", "job-30", "PATCH"],
    nodes: [
        { id: "form", kind: "actor", label: "Job form", at: [-1, 1] },
        { id: "client", kind: "service", label: "Sync client", icon: "repeat", at: [5, 1] },
        { id: "api", kind: "service", label: "Jobs API", icon: "server", at: [5, 3] },
    ],
    rows: [
        { id: "outbox", label: "outbox", tone: "job", at: [3.5, 1], dir: "-x", size: 4 },
    ],
    items: ["17", "18", "21", "30"].map((n) => ({ id: `j${n}`, label: `job-${n}` })),
    links: [
        { from: "form", to: "outbox", kind: "job", label: "write" },
        { from: "outbox", to: "client", kind: "job", label: "read" },
        { from: "client", to: "api", kind: "http", label: "PATCH", both: true },
    ],
    steps: [
        { caption: "Edits are committed locally and written to the IndexedDB outbox, in the order the technician made them.",
          add: ["form", "client", "api"], connect: ["form-outbox", "outbox-client", "client-api"],
          beats: ["j17", "j18", "j21", "j30"].map((item) => ({ push: { row: "outbox", item, from: "form" } })) },
        { caption: "The sync client runs one lane per job, at most maxInFlight = 2 at a time: job-17 and job-18 go out, job-21 waits for a free slot.",
          beats: [
              { send: { from: "client", to: "api", kind: "req" }, mark: { item: "j17", state: "work", label: "in flight" } },
              { send: { from: "client", to: "api", kind: "req" }, mark: { item: "j18", state: "work", label: "in flight" } },
          ] },
        { caption: "The API deduplicates by mutation id. job-17 and job-18 succeed and leave the outbox; each freed slot takes the next job at once, so job-21 and job-30 are both in flight and maxInFlight = 2 holds.",
          beats: [
              { send: { from: "api", to: "client", kind: "res" }, effect: { node: "api", state: "work", label: "dedupe by mutation id" }, mark: { item: "j17", state: "ok" } },
              { pop: { row: "outbox" }, send: { from: "client", to: "api", kind: "req" }, mark: { item: "j21", state: "work", label: "in flight" } },
              { send: { from: "api", to: "client", kind: "res" }, mark: { item: "j18", state: "ok" } },
              { pop: { row: "outbox" }, send: { from: "client", to: "api", kind: "req" }, mark: { item: "j30", state: "work", label: "in flight" } },
          ] },
        { caption: "job-21 succeeds and leaves the outbox. job-30 gets a 503, a transient failure: it stays in the outbox for the next flush.",
          beats: [
              { send: { from: "api", to: "client", kind: "res" }, mark: { item: "j21", state: "ok" } },
              { pop: { row: "outbox" } },
              { send: { from: "api", to: "client", kind: "res" }, effect: { node: "client", state: "err", label: "503, lane held" }, mark: { item: "j30", state: "err", label: "kept for next flush" } },
          ] },
    ],
};
