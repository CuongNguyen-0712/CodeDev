export default {
    title: "Reconcile the leaderboard",
    keep: ["enrollments", "leaderboard", "u_2207", "u_3311", "u_5150", "u_0419"],
    nodes: [],
    rows: [
        { id: "src", label: "enrollments", tone: "sql", at: [3, 1], dir: "+x", size: 4 },
        { id: "rm", label: "leaderboard", tone: "event", at: [3, 3], dir: "+x", size: 4 },
    ],
    items: ["s2207", "s3311", "s5150", "r2207", "r3311", "r0419", "n5150"].map((id) => ({ id, label: `u_${id.slice(1)}` })),
    links: [],
    steps: [
        { caption: "The source of truth is PostgreSQL. The leaderboard read model should have one row per learner, in the same place.",
          beats: [
              { put: { row: "src", slot: 0, item: "s2207" } },
              { put: { row: "src", slot: 1, item: "s3311" } },
              { put: { row: "src", slot: 2, item: "s5150" } },
              { put: { row: "rm", slot: 0, item: "r2207" } },
              { put: { row: "rm", slot: 1, item: "r3311" } },
              { put: { row: "rm", slot: 3, item: "r0419" } },
          ] },
        { caption: "Wrong value: u_2207 was refunded on Tuesday, but the leaderboard still shows 300 XP instead of 140.",
          mark: { item: "r2207", state: "err", tone: "err", label: "XP 300, expected 140" } },
        { caption: "u_3311 finished a lesson 20 seconds ago. The event is still in flight, so the grace period skips it.",
          mark: { item: "r3311", state: "work", label: "in flight: skip" } },
        { caption: "Missing: u_5150 is in the source and not in the leaderboard. Extra: u_0419 has no active enrollment left.",
          beats: [
              { mark: { item: "s5150", state: "err", tone: "err", label: "missing" } },
              { mark: { item: "r0419", state: "err", tone: "err", label: "extra" } },
          ] },
        { caption: "The plan applies absolute fixes: add u_5150, remove u_0419, set u_2207 to 140. Running it twice gives the same result.",
          beats: [
              { put: { row: "rm", slot: 2, item: "n5150" } },
              { clear: { row: "rm", slot: 3 } },
              { mark: { item: "r2207", state: "ok", label: "set to 140" } },
          ] },
    ],
};
