export default {
    type: "timeline",
    title: "Redelivery after a deploy",
    unit: "s",
    keep: ["wallet-1", "wallet-2", "SIGTERM"],
    span: 5,
    tick: 1,
    lanes: [
        { id: "w1", label: "wallet-1", tone: "event" },
        { id: "w2", label: "wallet-2", tone: "event" },
    ],
    events: [
        { lane: "w1", at: 1.2, state: "ok", label: "+points" },
        { lane: "w1", at: 2.01, state: "err", label: "SIGTERM" },
        { lane: "w2", at: 4.48, state: "ok", label: "+points again" },
    ],
    steps: [
        { caption: "Seconds after 10:00:05. wallet-1 adds the points of events 4813 to 4815 to the wallet; the committed offset is still 4813.", until: 1.5 },
        { caption: "wallet-1 gets SIGTERM and leaves the group without committing those offsets.", until: 3 },
        { caption: "wallet-2 starts at offset 4813 and adds the same points a second time.", until: 5 },
    ],
};
