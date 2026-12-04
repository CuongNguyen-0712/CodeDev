export default {
    title: "A poison message in a queue",
    keep: ["Producer", "Worker", "jobs", "jobs.dlq", "enqueue", "deliver", "dead-letter", "m1", "m2", "m3", "m4"],
    nodes: [
        { id: "producer", kind: "service", label: "Producer", icon: "server", at: [-1, 1] },
        { id: "worker", kind: "service", label: "Worker", icon: "cpu", at: [5, 1] },
    ],
    rows: [
        { id: "jobs", label: "jobs", tone: "event", at: [3.5, 1], dir: "-x", size: 5 },
        { id: "dlq", label: "jobs.dlq", tone: "muted", at: [3.5, 3], dir: "-x", size: 3 },
    ],
    items: ["m1", "m2", "m3", "m4"].map((id) => ({ id, label: id })),
    links: [
        { from: "producer", to: "jobs", kind: "event", label: "enqueue" },
        { from: "jobs", to: "worker", kind: "event", label: "deliver" },
        { from: "jobs", to: "dlq", kind: "event", label: "dead-letter" },
    ],
    steps: [
        { caption: "The producer sends 4 messages. Each one drops into a slot of the jobs queue.",
          add: ["producer", "worker"], connect: ["producer-jobs", "jobs-worker", "jobs-dlq"],
          beats: ["m1", "m2", "m3", "m4"].map((item) => ({ push: { row: "jobs", item, from: "producer" } })) },
        { caption: "The worker takes m1 from the head of the queue and finishes it. The others move up.",
          beats: [
              { pop: { row: "jobs", to: "worker" }, effect: { node: "worker", state: "recv", label: "got m1" } },
              { effect: { node: "worker", state: "work", label: "working" } },
              { effect: { node: "worker", state: "ok", label: "done" } },
          ] },
        { caption: "m2 is a poison message: the worker fails on it, and m2 stays at the head of the queue.",
          send: { from: "jobs", to: "worker", kind: "req" }, effect: { node: "worker", state: "err", label: "failed" },
          mark: { item: "m2", state: "err", tone: "err" } },
        { caption: "Retry 3 times. m3 and m4 behind it have to wait although nothing is wrong with them.",
          hold: { row: "jobs", label: "waiting" },
          beats: [1, 2, 3].map((n) => ({ send: { from: "jobs", to: "worker", kind: "req" }, effect: { node: "worker", state: "err", label: `retry ${n}/3` }, mark: { item: "m2", state: "err" } })) },
        { caption: "A healthy queue moves it out after a few retries: m2 goes to jobs.dlq, then the worker takes m3 and finishes it. m4 moves up.",
          beats: [
              { move: { item: "m2", row: "dlq" } },
              { pop: { row: "jobs", to: "worker" }, effect: { node: "worker", state: "recv", label: "got m3" } },
              { effect: { node: "worker", state: "work", label: "working" } },
              { effect: { node: "worker", state: "ok", label: "done" } },
          ] },
    ],
};
