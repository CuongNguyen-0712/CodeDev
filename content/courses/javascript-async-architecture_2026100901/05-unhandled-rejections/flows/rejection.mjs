export default {
    type: "timeline",
    title: "When a rejection becomes unhandled",
    keep: ["task", "unhandledrejection", "rejectionhandled"],
    span: 400,
    tick: 100,
    lanes: [
        { id: "task", label: "task", tone: "job" },
        { id: "early", label: "early catch", tone: "sql" },
        { id: "late", label: "late catch", tone: "event" },
    ],
    events: [
        { lane: "early", at: 60, state: "recv", label: "rejects" },
        { lane: "early", at: 130, state: "ok", label: "handled" },
        { lane: "late", at: 80, state: "recv", label: "rejects" },
        { lane: "late", at: 200, state: "err", label: "unhandledrejection" },
        { lane: "late", at: 330, state: "ok", label: "rejectionhandled" },
    ],
    spans: [{ lane: "task", from: 0, to: 200, label: "task + microtasks" }],
    steps: [
        { caption: "Two promises reject in the same task. The first gets a handler before the task and its microtasks finish, so it counts as handled.", until: 140 },
        { caption: "The second still has no handler when the task and its microtasks end. The runtime reports it: browsers fire unhandledrejection.", until: 210 },
        { caption: "Attaching a handler later does not undo the report. The rejection was already reported, and you additionally get rejectionhandled.", until: 400 },
    ],
};
