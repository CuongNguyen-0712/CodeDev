const sameContent = (a, b) =>
    (a.title ?? "") === (b.title ?? "") &&
    (a.body ?? "") === (b.body ?? "") &&
    (a.coverUrl ?? null) === (b.coverUrl ?? null) &&
    JSON.stringify(a.tags ?? []) === JSON.stringify(b.tags ?? []);

/** "offer": restorable local copy; "stale": local copy built on an older server version; else "none". */
export function recoveryDecision({ local, server }) {
    if (!local || sameContent(local, server)) return "none";
    if (local.baseVersion < server.version) return "stale";
    if (local.baseVersion === server.version && +new Date(local.updatedAt) > +new Date(server.savedAt)) return "offer";
    return "none";
}
