export default {
    type: "timeline",
    title: "A click during a 400 ms task",
    span: 450,
    tick: 50,
    keep: ["click", "Apply", "long task"],
    lanes: [
        { id: "click", label: "click", tone: "http" },
        { id: "task", label: "one task", tone: "sql" },
        { id: "slices", label: "45 ms slices", tone: "event" },
    ],
    events: [
        { lane: "click", at: 35, label: "Apply" },
        { lane: "task", at: 400, state: "err", label: "click runs" },
        { lane: "slices", at: 45, state: "ok", label: "click runs" },
    ],
    spans: [
        { lane: "task", from: 0, to: 400, label: "long task" },
        ...[0, 50, 100, 150, 200, 250, 300, 350].map((from) => ({ lane: "slices", from, to: from + 45 })),
        { lane: "slices", from: 400, to: 440 },
    ],
    steps: [
        { caption: "At 35 ms the user clicks Apply filter. The sliced work ends its first 45 ms slice, and the click runs in the gap.", until: 45 },
        { caption: "A single 400 ms task cannot be interrupted: its click waits until 400 ms, about 365 ms late. The slices keep yielding.", until: 400 },
        { caption: "Both finish at about the same time. Slicing does not make the work faster, it makes room for input and frames between slices.", until: 450 },
    ],
};
