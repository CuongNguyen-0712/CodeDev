export default {
    title: "Same key, same partition",
    keep: ["Producer", "Consumer", "p3", "p4", "hash(key)", "deliver", "17:90", "17:100", "23:40", "u_17: 90%", "u_17: 100%"],
    nodes: [
        { id: "producer", kind: "service", label: "Producer", icon: "server", at: [0, 2] },
        { id: "consumer", kind: "service", label: "Consumer", icon: "cpu", at: [6, 2] },
    ],
    rows: [
        { id: "p3", label: "p3", tone: "event", at: [3.5, 1], dir: "-x", size: 3 },
        { id: "p4", label: "p4", tone: "event", at: [3.5, 3], dir: "-x", size: 3 },
    ],
    items: [["a1", "17:90"], ["a2", "17:100"], ["b1", "23:40"]].map(([id, label]) => ({ id, label })),
    links: [
        { from: "producer", to: "p3", kind: "event", label: "hash(key)" },
        { from: "producer", to: "p4", kind: "event", label: "hash(key)" },
        { from: "p3", to: "consumer", kind: "event", label: "deliver" },
        { from: "p4", to: "consumer", kind: "event", label: "deliver" },
    ],
    steps: [
        { caption: "The key is the learner id. Learner u_17 goes from 90% to 100%, and both events hash to the same partition, p4.",
          add: ["producer", "consumer"], connect: ["producer-p3", "producer-p4", "p3-consumer", "p4-consumer"],
          beats: [
              { push: { row: "p4", item: "a1", from: "producer" } },
              { push: { row: "p4", item: "a2", from: "producer" } },
          ] },
        { caption: "Another learner's event (u_23, an example) lands in another partition. Two partitions have no order between them.",
          beats: [{ push: { row: "p3", item: "b1", from: "producer" } }] },
        { caption: "The consumer reads p4 from the head: 90% first, then 100%. A consumer that handles them one at a time writes 100% last.",
          beats: [
              { pop: { row: "p4", to: "consumer" }, effect: { node: "consumer", state: "recv", label: "u_17: 90%" } },
              { pop: { row: "p4", to: "consumer" }, effect: { node: "consumer", state: "ok", label: "u_17: 100%" } },
          ] },
    ],
};
