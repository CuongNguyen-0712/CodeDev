import { requirePermission } from "@/lib/authz";
import { apiRoute } from "@/lib/routeHandler";
import { adminChatListSchema } from "@/lib/validation/admin";
import { parseOrThrow } from "@/lib/validation/premium";
import { adminChatService } from "@/services/adminChat.service";

// GET ?state=open|handled&cursor=: open = oldest report first; handled = most recently closed first.
export const GET = apiRoute(
    async ({ req, userId }) => {
        await requirePermission(userId, ["admin.read", "chat.moderate"]);
        const input = parseOrThrow(adminChatListSchema, Object.fromEntries(new URL(req.url).searchParams));
        return adminChatService.list({ state: input.state, cursor: input.cursor || null });
    },
    { context: "api/admin/chat-reports" }
);
