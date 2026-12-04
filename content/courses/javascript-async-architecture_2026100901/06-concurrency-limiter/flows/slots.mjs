export default {
    type: "timeline",
    title: "A pool of three slots",
    keep: ["slot 1", "slot 2", "slot 3", "T0", "T1", "T2", "T3", "T4", "T5", "T6", "T7"],
    span: 6000,
    tick: 1000,
    lanes: [
        { id: "slot1", label: "slot 1", tone: "http" },
        { id: "slot2", label: "slot 2", tone: "sql" },
        { id: "slot3", label: "slot 3", tone: "event" },
    ],
    events: [{ lane: "slot3", at: 6000, state: "ok", label: "done" }],
    spans: [
        { lane: "slot1", from: 0, to: 3000, label: "T0" },
        { lane: "slot1", from: 3000, to: 5000, label: "T6" },
        { lane: "slot2", from: 0, to: 1000, label: "T1" },
        { lane: "slot2", from: 1000, to: 2000, label: "T3" },
        { lane: "slot2", from: 2000, to: 3000, label: "T5" },
        { lane: "slot2", from: 3000, to: 4000, label: "T7" },
        { lane: "slot3", from: 0, to: 2000, label: "T2" },
        { lane: "slot3", from: 2000, to: 6000, label: "T4" },
    ],
    steps: [
        { caption: "Eight tasks, a pool of three. T0, T1 and T2 start at second 0; T1 ends at second 1 and its slot takes T3 at once.", until: 1000 },
        { caption: "Every slot refills the moment it frees up: T3 and T5 follow on slot 2, T4 starts on slot 3 at second 2, T6 starts on slot 1 at second 3.", until: 3000 },
        { caption: "Never more than three tasks in flight. The slow T4 ends at second 6 and everything is done, where batches of three would finish at second 9.", until: 6000 },
    ],
};
