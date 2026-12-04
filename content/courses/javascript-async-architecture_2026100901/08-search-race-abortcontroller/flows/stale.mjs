export default {
    type: "timeline",
    title: "The slow answer wins",
    keep: ["reac", "react", "abort reac"],
    span: 900,
    tick: 150,
    lanes: [
        { id: "reac", label: "reac", tone: "http" },
        { id: "react", label: "react", tone: "sql" },
        { id: "screen", label: "no abort", tone: "event" },
        { id: "abort", label: "with abort", tone: "job" },
    ],
    events: [
        { lane: "reac", at: 0, label: "start" },
        { lane: "react", at: 150, label: "start" },
        { lane: "abort", at: 150, state: "work", label: "abort reac" },
        { lane: "react", at: 350, state: "ok", label: "answer" },
        { lane: "screen", at: 350, state: "ok", label: "react results" },
        { lane: "abort", at: 350, state: "ok", label: "react results" },
        { lane: "screen", at: 900, state: "err", label: "stale reac" },
    ],
    spans: [
        { lane: "reac", from: 0, to: 900, label: "slow request" },
        { lane: "react", from: 150, to: 350, label: "fast request" },
    ],
    skips: [{ lane: "abort", at: 900 }],
    steps: [
        { caption: "The user types reac, then react at 150 ms. The reac request takes 900 ms, the react request 200 ms. With latest-request-wins, reac is aborted at 150 ms.", until: 150 },
        { caption: "The react answer lands first, at 350 ms, and both screens show react results.", until: 350 },
        { caption: "Without cancellation the old reac answer lands at 900 ms and overwrites the screen. With the abort it never arrives, and the react results stay.", until: 900, ms: 3000 },
    ],
};
