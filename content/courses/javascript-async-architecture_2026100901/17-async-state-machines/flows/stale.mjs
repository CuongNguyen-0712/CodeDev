export default {
    type: "timeline",
    title: "A stale response is ignored",
    span: 1200,
    tick: 300,
    keep: ["FETCH id 1", "FETCH id 2", "RESOLVE id 2", "RESOLVE id 1", "loading id 1", "loading id 2", "success"],
    lanes: [
        { id: "events", label: "events", tone: "http" },
        { id: "state", label: "state", tone: "sql" },
    ],
    events: [
        { lane: "events", at: 0, label: "FETCH id 1" },
        { lane: "events", at: 300, label: "FETCH id 2" },
        { lane: "events", at: 700, state: "ok", label: "RESOLVE id 2" },
        { lane: "events", at: 1000, state: "err", label: "RESOLVE id 1" },
    ],
    spans: [
        { lane: "state", from: 0, to: 300, label: "loading id 1" },
        { lane: "state", from: 300, to: 700, label: "loading id 2" },
        { lane: "state", from: 700, to: 1200, label: "success" },
    ],
    skips: [{ lane: "state", at: 1000 }],
    steps: [
        { caption: "A FETCH moves the machine to loading with requestId 1. Before the answer arrives, the user asks again: a second FETCH supersedes it with requestId 2.", until: 300 },
        { caption: "RESOLVE carries requestId 2, the id of the current request, so loading becomes success.", until: 700 },
        { caption: "The slow answer to request 1 arrives with RESOLVE id 1. That id is stale, so the machine returns the same state object and the screen keeps the results of request 2.", until: 1200 },
    ],
};
