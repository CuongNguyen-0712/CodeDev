import { withAuthAudit } from "@/lib/authAudit";
import { NextResponse } from "next/server";
import { requireAuthSession } from "@/lib/session";
import { AUTH } from "@/lib/authConfig";
import { errorResponse } from "@/lib/error/apiError";

// Read-only confirmation for restored pages and refresh recovery, including expired access JWTs.
async function handleGET() {
    try {
        const session = await requireAuthSession({ allowExpiredAccess: true, allowLocked: true });
        return NextResponse.json({
            sessionId: session.user.sessionId,
            accessExpiresAt: session.accessExpiresAt,
            recoveryWindowMs: AUTH.REFRESH_RECOVERY_TTL_SEC * 1000,
        }, { headers: { "Cache-Control": "no-store" } });
    } catch (error) {
        return errorResponse(error, "api/auth/status");
    }
}

export const GET = withAuthAudit(handleGET);
