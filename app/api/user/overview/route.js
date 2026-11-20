import { apiRoute } from "@/lib/routeHandler";
import { localeOrDefault } from "@/lib/localization/locale.config";
import { userService } from "@/services/user.service";

/** GET /api/user/overview: dashboard summary of the signed-in learner. */
export const GET = apiRoute(({ req, userId }) =>
    userService.getOverview(userId, localeOrDefault(new URL(req.url).searchParams.get("locale"))), { context: "api/user/overview" });
