export default {
    type: "timeline",
    title: "A click during a 7-second audit",
    span: 8000,
    tick: 1000,
    lanes: [
        { id: "click", label: "click", tone: "http" },
        { id: "loop", label: "one loop", tone: "sql" },
        { id: "chunks", label: "chunks", tone: "event" },
    ],
    events: [
        { lane: "click", at: 1000, label: "Cancel" },
        { lane: "loop", at: 7000, state: "err", label: "click runs" },
        { lane: "chunks", at: 1000, state: "ok", label: "click runs" },
    ],
    spans: [
        { lane: "loop", from: 0, to: 7000, label: "long task" },
        { lane: "chunks", from: 0, to: 990, label: "chunks" },
        { lane: "chunks", from: 1010, to: 7300 },
    ],
    steps: [
        { caption: "At second 1 the user clicks Cancel. The chunked audit yields between chunks of 14-40 ms, so the click runs right away.", until: 1000 },
        { caption: "The single loop is one 7-second task: the click waits in the queue until the task ends at second 7.", until: 7000 },
        { caption: "The chunked audit ends a little later, because yielding costs a few percent. Chunking does not make the audit faster, it makes room for the click.", until: 8000 },
    ],
};
