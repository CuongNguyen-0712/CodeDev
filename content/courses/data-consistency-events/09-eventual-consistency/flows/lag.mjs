export default {
    type: "timeline",
    title: "A page that read too early",
    unit: "s",
    keep: ["progress", "outbox", "certificates", "web"],
    span: 30,
    tick: 5,
    lanes: [
        { id: "progress", label: "progress", tone: "sql" },
        { id: "outbox", label: "outbox", tone: "job" },
        { id: "web", label: "web", tone: "http" },
        { id: "cert", label: "certificates", tone: "event" },
    ],
    events: [
        { lane: "progress", at: 0.13, state: "ok", label: "completed" },
        { lane: "outbox", at: 0.95, state: "ok", label: "published" },
        { lane: "web", at: 1.3, state: "err", label: "no certificates" },
        { lane: "cert", at: 24, state: "recv", label: "received" },
        { lane: "cert", at: 24.42, state: "ok", label: "issued" },
    ],
    spans: [{ lane: "cert", from: 0.95, to: 24, label: "lag" }],
    steps: [
        { caption: "Seconds after 14:02:07. The progress service commits the completion and the outbox publishes enrollment.completed.", until: 1 },
        { caption: "The learner opens the page at 1.3 s: \"You have no certificates yet\". It is false, but nothing has failed yet.", until: 2 },
        { caption: "The certificates consumer is 23 s behind. It receives the event at 24 s and issues the certificate 24 seconds after the completion.", until: 30 },
    ],
};
