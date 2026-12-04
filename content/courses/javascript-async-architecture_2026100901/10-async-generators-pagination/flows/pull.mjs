export default {
    title: "A consumer pulls, pages follow",
    keep: ["for await", "take(50)", "filter, map", "paginate", "Orders API", "next()"],
    nodes: [
        { id: "loop", kind: "actor", label: "for await", at: [0, 3] },
        { id: "take", kind: "service", label: "take(50)", icon: "cpu", at: [2, 3] },
        { id: "filter", kind: "service", label: "filter, map", icon: "cpu", at: [4, 3] },
        { id: "pages", kind: "service", label: "paginate", icon: "repeat", at: [6, 3] },
        { id: "api", kind: "service", label: "Orders API", icon: "server", at: [6, 5] },
    ],
    links: [
        { from: "loop", to: "take", kind: "event", label: "next()", both: true },
        { from: "take", to: "filter", kind: "event", label: "next()", both: true },
        { from: "filter", to: "pages", kind: "event", label: "next()", both: true },
        { from: "pages", to: "api", kind: "http", label: "fetch page", both: true },
    ],
    steps: [
        { caption: "The pipeline is built, but calling it runs none of the generator bodies. Nothing is requested yet.",
          add: ["loop", "take", "filter", "pages", "api"], connect: ["loop-take", "take-filter", "filter-pages", "pages-api"] },
        { caption: "The first next() travels down the chain. Only now does paginate send its first request, for page 1.",
          beats: [
              { send: { from: "loop", to: "take", kind: "req" } },
              { send: { from: "take", to: "filter", kind: "req" } },
              { send: { from: "filter", to: "pages", kind: "req" } },
              { send: { from: "pages", to: "api", kind: "req" }, effect: { node: "api", state: "recv", label: "page 1" } },
          ] },
        { caption: "The page comes back and the rows are yielded one at a time, each as the answer to a next().",
          beats: [
              { send: { from: "api", to: "pages", kind: "res" }, effect: { node: "pages", state: "work", label: "1 page in memory" } },
              { send: { from: "pages", to: "filter", kind: "res" } },
              { send: { from: "filter", to: "take", kind: "res" } },
              { send: { from: "take", to: "loop", kind: "res" }, effect: { node: "loop", state: "ok", label: "row 1" } },
          ] },
        { caption: "Most rows are not flagged, so filter keeps pulling: pages 2 and 3 are fetched only when the consumer still lacks rows.",
          beats: [
              { send: { from: "pages", to: "api", kind: "req" }, effect: { node: "api", state: "work", label: "page 2, then page 3" } },
              { effect: { node: "loop", state: "work", label: "pulling rows" } },
          ] },
        { caption: "take has its 50 rows, so it leaves its loop: return() reaches paginate and its finally runs. Pages 4 to 1,900 are never requested.",
          beats: [
              { effect: { node: "take", state: "ok", label: "50 rows, return()" } },
              { send: { from: "take", to: "filter", kind: "req" } },
              { send: { from: "filter", to: "pages", kind: "req" }, effect: { node: "pages", state: "ok", label: "finally runs" } },
          ] },
    ],
};
