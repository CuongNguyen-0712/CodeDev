const keys = [500, 900, 1300, 4000, 4700, 5400, 6100, 6800, 7500, 8200, 8900, 9600];

export default {
    type: "timeline",
    title: "Leading edge and maxWait",
    span: 11000,
    tick: 1000,
    keep: ["trailing", "leading", "maxWait", "wait", "input", "maxWait 5 s"],
    lanes: [
        { id: "keys", label: "input", tone: "http" },
        { id: "trailing", label: "trailing", tone: "sql" },
        { id: "leading", label: "leading", tone: "event" },
        { id: "maxwait", label: "maxWait", tone: "job" },
    ],
    events: [
        ...keys.map((at) => ({ lane: "keys", at })),
        ...[2300, 10600].map((at) => ({ lane: "trailing", at, state: "ok", label: "save" })),
        ...[500, 4000].map((at) => ({ lane: "leading", at, state: "ok", label: "save" })),
        ...[2300, 9000, 10600].map((at) => ({ lane: "maxwait", at, state: "ok", label: "save" })),
    ],
    timers: [{ lane: "trailing", ms: 1000, resetBy: "keys", label: "wait" }],
    spans: [
        { lane: "leading", from: 500, to: 2300, label: "ignored" },
        { lane: "leading", from: 4000, to: 10600, label: "ignored" },
        { lane: "maxwait", from: 4000, to: 9000, label: "maxWait 5 s" },
    ],
    steps: [
        { caption: "A short burst of three keys, wait 1000 ms. Trailing saves once, 1000 ms after the last key. Leading saves at the first key and ignores the rest of the burst.", until: 2300 },
        { caption: "In this example, a long burst: a key every 700 ms, never a pause of 1000 ms. Trailing stays silent. Leading saved once at 4000 ms. maxWait forces a save with the latest text at 9000 ms, 5 s after the burst started.", until: 9000, ms: 4000 },
        { caption: "The burst ends at 9600 ms. Trailing and maxWait both save the final text 1000 ms later, at 10600 ms; leading stays quiet until then.", until: 11000 },
    ],
};
