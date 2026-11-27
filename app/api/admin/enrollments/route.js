import { requirePermission } from "@/lib/authz";
import { apiRoute } from "@/lib/routeHandler";
import { adminEnrollmentListSchema } from "@/lib/validation/admin";
import { parseOrThrow } from "@/lib/validation/premium";
import { adminEnrollmentService } from "@/services/adminEnrollment.service";

// GET ?course=&user=&cursor= (at least one of course / user): who is enrolled or entitled, one page.
export const GET = apiRoute(
    async ({ req, userId }) => {
        const actor = await requirePermission(userId, ["admin.read", "user.read"]);
        const input = parseOrThrow(adminEnrollmentListSchema, Object.fromEntries(new URL(req.url).searchParams));
        return adminEnrollmentService.list({ actor, ...input });
    },
    { context: "api/admin/enrollments" }
);
