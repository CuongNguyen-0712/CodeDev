import { adminCountsDb } from "@/db/adminCounts.db";
import { redis } from "@/lib/cache";
import { cacheKeys, TTL } from "@/lib/cacheKeys";

// Sidebar key to the permission that opens the screen.
export const COUNT_PERMISSIONS = {
    blog: "blog.moderate",
    "chat-reports": "chat.moderate",
    feedback: "feedback.read",
    runs: "submission.read",
    system: "ops.read",
};

/** Waiting-work counts for the sidebar: only the kinds the actor may open (an absent key is not 0), each cached 30 s. fresh: skip the cache. */
export const adminCountsService = {
    get: async ({ actor, fresh = false }) => {
        const kinds = Object.keys(COUNT_PERMISSIONS).filter((kind) => actor.permissions.has(COUNT_PERMISSIONS[kind]));
        if (fresh) await redis.del(...kinds.map(cacheKeys.adminCount)).catch(() => {});
        const values = await Promise.all(kinds.map((kind) => redis.remember(cacheKeys.adminCount(kind), TTL.ADMIN_COUNTS, () => adminCountsDb[kind]())));
        return Object.fromEntries(kinds.map((kind, i) => [kind, values[i]]));
    },

    /** Called after an admin action changes a queue: the next read recomputes instead of showing the 30 s old number. */
    invalidate: (kind) => redis.del(cacheKeys.adminCount(kind)).catch(() => {}),
};
