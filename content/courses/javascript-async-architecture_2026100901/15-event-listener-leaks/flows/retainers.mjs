export default {
    title: "Who keeps a closed view alive",
    keep: ["window", "WebSocket", "listEl", "resize", "message"],
    nodes: [
        { id: "win", kind: "service", label: "window", icon: "globe", at: [0, 1] },
        { id: "socket", kind: "service", label: "WebSocket", icon: "mail", at: [0, 5] },
        { id: "view", kind: "actor", label: "listEl", at: [4, 3] },
    ],
    links: [
        { from: "win", to: "view", kind: "event", label: "resize" },
        { from: "socket", to: "view", kind: "event", label: "message" },
    ],
    steps: [
        { caption: "Opening a conversation registers closures on window and on the shared socket. Both reference listEl, the message list.",
          add: ["win", "socket", "view"], connect: ["win-view", "socket-view"] },
        { caption: "Closing the conversation removes its DOM, but the closures still reference listEl: it is detached, not freed.",
          effect: { node: "view", state: "err", label: "detached, still held" } },
        { caption: "Every resize and every socket message still runs the stale closures, so the work grows with each view that was closed.",
          send: { from: "socket", to: "view", kind: "evt" }, effect: { node: "view", state: "work", label: "stale handler runs" } },
        { caption: "With a signal on each listener, one abort() on teardown removes them all. Nothing long-lived points at the view any more.",
          disconnect: ["win-view", "socket-view"], effect: { node: "view", state: "ok", label: "can be freed" } },
    ],
};
