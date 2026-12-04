export default {
    title: "A bounded queue fills, waits and drains",
    keep: ["Producer", "Uploader", "buffer", "img 7", "img 8", "img 9", "img 10", "push", "pull"],
    nodes: [
        { id: "producer", kind: "service", label: "Producer", icon: "server", at: [-1, 1] },
        { id: "uploader", kind: "service", label: "Uploader", icon: "cpu", at: [5, 1] },
    ],
    rows: [
        { id: "buffer", label: "buffer", tone: "job", at: [3.5, 1], dir: "-x", size: 3 },
        { id: "waiting", label: "waiting", tone: "muted", at: [3.5, 3], dir: "-x", size: 2 },
    ],
    items: ["img7", "img8", "img9", "img10"].map((id) => ({ id, label: id.replace("img", "img ") })),
    links: [
        { from: "producer", to: "buffer", kind: "job", label: "push" },
        { from: "buffer", to: "uploader", kind: "job", label: "pull" },
        { from: "producer", to: "waiting", kind: "job", label: "push" },
    ],
    steps: [
        { caption: "A producer pushes img 7, img 8 and img 9 into a buffer of capacity 3. Each push resolves at once.",
          add: ["producer", "uploader"], connect: ["producer-buffer", "buffer-uploader", "producer-waiting"],
          beats: ["img7", "img8", "img9"].map((item) => ({ push: { row: "buffer", item, from: "producer" } })) },
        { caption: "The buffer is full, so push(img 10) stays pending. The producer waits instead of piling up work, and nothing is dropped.",
          push: { row: "waiting", item: "img10", from: "producer" }, effect: { node: "producer", state: "work", label: "push pending" } },
        { caption: "The uploader pulls img 7 and frees a slot. The waiting push moves into the buffer and its promise resolves.",
          beats: [
              { pop: { row: "buffer", to: "uploader" }, effect: { node: "uploader", state: "work", label: "uploading img 7" } },
              { move: { item: "img10", row: "buffer" }, effect: { node: "producer", state: "ok", label: "push resolved" } },
          ] },
        { caption: "The uploader keeps pulling until the buffer is empty. Then its next pull waits for the next push.",
          beats: [
              { pop: { row: "buffer", to: "uploader" } },
              { pop: { row: "buffer", to: "uploader" } },
              { pop: { row: "buffer", to: "uploader" }, effect: { node: "uploader", state: "work", label: "pull waits, empty" } },
          ] },
    ],
};
