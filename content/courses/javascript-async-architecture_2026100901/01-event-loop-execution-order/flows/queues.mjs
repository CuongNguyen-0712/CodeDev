export default {
    title: "Replaying the top-up incident",
    keep: ["Call stack", "tasks", "microtasks", "render", "modal", "confirmTopUp", "setTimeout(render, 0)", "await track()", "checkpoint"],
    nodes: [
        { id: "stack", kind: "service", label: "Call stack", icon: "cpu", at: [6, 2] },
    ],
    rows: [
        { id: "tasks", label: "tasks", tone: "http", at: [3.5, 1], dir: "-x", size: 3 },
        { id: "micro", label: "microtasks", tone: "event", at: [3.5, 3], dir: "-x", size: 3 },
    ],
    items: [{ id: "render", label: "render" }, { id: "modal", label: "modal" }],
    links: [
        { from: "tasks", to: "stack", kind: "http", label: "next task" },
        { from: "micro", to: "stack", kind: "event", label: "checkpoint" },
    ],
    steps: [
        { caption: "The network task is running on the call stack: confirmTopUp has the API response.",
          add: ["stack"], connect: ["tasks-stack", "micro-stack"], effect: { node: "stack", state: "work", label: "confirmTopUp" } },
        { caption: "store.set calls the subscriber wrapper, which only queues a task: setTimeout(render, 0).",
          effect: { node: "stack", state: "work", label: "setTimeout(render, 0)" }, push: { row: "tasks", item: "render" } },
        { caption: "await analytics.track(...) gets an already-resolved promise, so the rest of the function is queued as a microtask.",
          effect: { node: "stack", state: "work", label: "await track()" }, push: { row: "micro", item: "modal" } },
        { caption: "The task ends and the microtask checkpoint runs before the next task: showModal reads balanceEl.textContent, which still holds the old text.",
          pop: { row: "micro", to: "stack" }, effect: { node: "stack", state: "err", label: "reads the old balance" } },
        { caption: "Only in a later task does render write $250 into a balance element hidden behind the modal.",
          pop: { row: "tasks", to: "stack" }, effect: { node: "stack", state: "ok", label: "render writes $250" } },
    ],
};
