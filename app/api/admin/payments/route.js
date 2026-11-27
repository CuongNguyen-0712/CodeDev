import { requirePermission } from "@/lib/authz";
import { apiRoute } from "@/lib/routeHandler";
import { adminPaymentListSchema } from "@/lib/validation/admin";
import { parseOrThrow } from "@/lib/validation/premium";
import { adminPaymentService } from "@/services/adminPayment.service";

// GET ?tab=payments|webhooks&status&provider&from&to&cursor: payments (never the checkout URL) or webhook deliveries.
export const GET = apiRoute(
    async ({ req, userId }) => {
        await requirePermission(userId, ["admin.read", "payment.read"]);
        const input = parseOrThrow(adminPaymentListSchema, Object.fromEntries(new URL(req.url).searchParams));
        return adminPaymentService.list(input);
    },
    { context: "api/admin/payments" }
);
