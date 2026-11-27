import { adminEnrollmentDb } from "@/db/adminEnrollment.db";
import { actorCan } from "@/lib/authz";
import { ApiError } from "@/lib/error/apiError";
import { decodeCursor, encodeCursor, pageOf } from "@/lib/keysetCursor";
import { maskEmail } from "@/services/adminUser.service";

const PAGE = 50;
// The cursor id is "<user id>:<course id>" (internal ids, opaque inside the base64 cursor).
const CURSOR_ID = /^\d{1,19}:\d{1,19}$/;
const cursorOf = (last) => encodeCursor(last.cursor_at, last.cursor_id);

/** Who has access to or is learning a course (user.read): register rows and entitlements side by side. Email is masked without user.pii. */
export const adminEnrollmentService = {
    list: async ({ actor, course, user, cursor, pageSize = PAGE }) => {
        if (!course && !user) throw new ApiError("Choose a course or a user", 400);
        const pii = actorCan(actor, "user.pii");
        const rows = await adminEnrollmentDb.list({ course, user, cursor: decodeCursor(cursor, CURSOR_ID), limit: pageSize + 1 });
        const page = pageOf(rows, pageSize, cursorOf);
        page.items = page.items.map((row) => ({
            user: { publicId: row.user_public_id, username: row.username, email: pii ? row.email : maskEmail(row.email) },
            course: { id: row.course_public_id, title: row.course_title },
            register: row.has_register
                ? { status: row.register_status, progress: row.progress, created_at: row.register_created_at, last_seen: row.last_seen }
                : null,
            entitlement: row.entitlement_id
                ? { id: row.entitlement_id, source: row.source, status: row.entitlement_status, expires_at: row.expires_at }
                : null,
        }));
        return page;
    },
};
