const sameContent = (a, b) =>
    (a.title ?? "") === (b.title ?? "") &&
    (a.body ?? "") === (b.body ?? "") &&
    (a.coverUrl ?? null) === (b.coverUrl ?? null) &&
    JSON.stringify(a.tags ?? []) === JSON.stringify(b.tags ?? []);

/** "offer": restorable local copy; "stale": local copy built on an older server version; else "none". */
export function recoveryDecision({ local, server }) {
    if (!local || sameContent(local, server)) return "none";
    if (local.baseVersion < server.version) return "stale";
    // Same base and different content: the local copy is newer. No time check, browser and server clocks can disagree.
    if (local.baseVersion === server.version) return "offer";
    return "none";
}
