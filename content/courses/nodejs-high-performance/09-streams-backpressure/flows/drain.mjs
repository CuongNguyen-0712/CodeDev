export default {
    title: "Backpressure: write() and drain",
    keep: ["Cursor", "Client", "c1", "c2", "c3", "c4", "c5", "write", "flush", "write() = false", "drain"],
    nodes: [
        { id: "producer", kind: "service", label: "Cursor", icon: "server", at: [-1, 1] },
        { id: "client", kind: "actor", label: "Client", at: [5, 1] },
    ],
    rows: [{ id: "buffer", label: "buffer", tone: "event", at: [3.5, 1], dir: "-x", size: 4 }],
    items: ["c1", "c2", "c3", "c4", "c5"].map((id) => ({ id, label: id })),
    links: [
        { from: "producer", to: "buffer", kind: "event", label: "write" },
        { from: "buffer", to: "client", kind: "event", label: "flush" },
    ],
    steps: [
        { caption: "A fast cursor writes chunks into the response buffer, while a slow client reads them out. The buffer is drawn with 4 slots to keep it readable; the real default is 16 KB (16 objects in object mode).",
          add: ["producer", "client"], connect: ["producer-buffer", "buffer-client"],
          beats: ["c1", "c2", "c3"].map((item) => ({ push: { row: "buffer", item, from: "producer" } })) },
        { caption: "The next chunk fills the buffer up to highWaterMark: write() returns false.",
          beats: [{ push: { row: "buffer", item: "c4", from: "producer" }, effect: { node: "producer", state: "err", label: "write() = false" } }] },
        { caption: "The producer must stop and wait for drain. Nothing more is queued, so memory stays at a few buffers.",
          hold: { row: "buffer", label: "full" }, effect: { node: "producer", state: "work", label: "waiting for drain" } },
        { caption: "The slow client reads, and the buffer flushes from the head.",
          beats: [1, 2, 3, 4].map(() => ({ pop: { row: "buffer", to: "client" } })) },
        { caption: "The buffer is empty, so drain fires and the producer writes again.",
          beats: [{ push: { row: "buffer", item: "c5", from: "producer" }, effect: { node: "producer", state: "ok", label: "drain, resume" } }] },
    ],
};
