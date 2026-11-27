import { adminDb } from "@/db/admin.db";
import { adminChallengeDb } from "@/db/adminChallenge.db";
import { withTransaction } from "@/lib/dbTransaction";
import { ApiError } from "@/lib/error/apiError";
import { pageOf } from "@/lib/keysetCursor";

function decodeCursor(raw) {
    if (!raw) return null;
    try {
        const [course, id] = JSON.parse(Buffer.from(String(raw), "base64url").toString("utf-8"));
        if (/^[0-9]{1,19}$/.test(course) && /^[0-9]{1,19}$/.test(id)) return { course, id };
    } catch {
        // fall through
    }
    throw new ApiError("Invalid cursor", 400);
}

const view = (row) => ({ status: row.status, isPublished: row.is_published, points: row.points });

/** Challenge status, publishing and points (docs/admin-panel-plan.md 04); test cases are read-only. */
export const adminChallengeService = {
    list: async ({ course, type, status, difficulty, q, cursor, limit = 50 }) => {
        const { rows } = await adminChallengeDb.list({ coursePublicId: course, type, status, difficulty, q, cursor: decodeCursor(cursor), limit: limit + 1 });
        const page = pageOf(rows, course ? rows.length : limit, (last) => Buffer.from(JSON.stringify([last.cursor_course, last.cursor_id])).toString("base64url"));
        return { ...page, items: page.items.map(({ cursor_course, ...item }) => item) };
    },

    /** Test cases, hidden ones included: every read is written to the audit log. */
    testCases: async ({ actor, challengeId, ip = null }) => {
        if (!(await adminChallengeDb.exists({ challengePublicId: challengeId }))) throw new ApiError("Challenge not found", 404);
        const tests = await adminChallengeDb.testCases({ challengePublicId: challengeId });
        await withTransaction((client) => adminDb.audit(client, { actorId: actor.id, action: "testcase.view", targetType: "challenge", targetId: challengeId, reason: null, ip }));
        return tests;
    },

    update: async ({ actor, challengeId, input, ip = null }) => withTransaction(async (client) => {
        const before = await adminChallengeDb.lock(client, challengeId);
        if (!before) throw new ApiError("Challenge not found", 404);
        await adminChallengeDb.update(client, { id: before.id, status: input.status, isPublished: input.isPublished, points: input.points });
        const after = await adminChallengeDb.lock(client, challengeId);
        await adminDb.audit(client, {
            actorId: actor.id, action: "challenge.update", targetType: "challenge", targetId: challengeId,
            reason: input.reason, before: view(before), after: view(after), ip,
        });
        return { id: challengeId, ...view(after) };
    }),
};
