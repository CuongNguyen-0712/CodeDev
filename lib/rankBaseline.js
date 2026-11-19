import { BOARDS } from "@/lib/ranking";

const KEY = "codedev_rank_baseline";

/** Last known tiers of the signed-in user, kept so RankUpWatcher needs no fetch on page load. */
export function readRankBaseline(userId) {
    try {
        const saved = JSON.parse(localStorage.getItem(KEY));
        return saved?.userId === userId && saved.ranks ? saved.ranks : null;
    } catch {
        return null;
    }
}

export function writeRankBaseline(userId, ranks) {
    try {
        const slim = {};
        for (const board of BOARDS) {
            if (ranks?.[board]) slim[board] = { tier: ranks[board].tier, title: ranks[board].title };
        }
        localStorage.setItem(KEY, JSON.stringify({ userId, ranks: slim }));
    } catch {
        // Storage is full or blocked: the next reward just has no baseline to compare with.
    }
}
