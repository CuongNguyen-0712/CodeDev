export default {
    type: "timeline",
    title: "return vs return await",
    span: 450,
    tick: 150,
    keep: ["catch, then finally", "finally", "request", "return", "return await", "fetchProfile"],
    lanes: [
        { id: "request", label: "request", tone: "http" },
        { id: "plain", label: "return", tone: "sql" },
        { id: "awaited", label: "return await", tone: "event" },
    ],
    events: [
        { lane: "plain", at: 0, state: "work", label: "finally" },
        { lane: "request", at: 300, state: "err", label: "rejects" },
        { lane: "plain", at: 300, state: "err", label: "skips catch" },
        { lane: "awaited", at: 300, state: "ok", label: "catch, then finally" },
    ],
    spans: [
        { lane: "request", from: 0, to: 300, label: "fetchProfile" },
        { lane: "awaited", from: 0, to: 300, label: "paused in try" },
    ],
    steps: [
        { caption: "With return fetchProfile() the function leaves try at once: finally runs at 0 ms and the spinner hides while the request is still in flight.", until: 150 },
        { caption: "fetchProfile rejects after 300 ms. return await throws it inside try, so catch returns the cached profile and finally runs last. Without await, catch never sees the rejection.", until: 300 },
        { caption: "try/catch/finally only cover the time your function spends inside them. Without await, that time is zero.", until: 450 },
    ],
};
