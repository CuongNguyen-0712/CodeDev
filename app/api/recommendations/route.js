import { localeOrDefault } from "@/lib/localization/locale.config";
import { apiRoute } from "@/lib/routeHandler";
import { recommendationService } from "@/services/recommendation.service";

// Rule-based course recommendations with reasons for the signed-in user. Never buys anything.
export const GET = apiRoute(
    ({ req, userId }) => {
        const { searchParams } = new URL(req.url);
        const limit = Math.min(Math.max(Number.parseInt(searchParams.get("limit"), 10) || 6, 1), 12);
        return recommendationService.getForUser({ userId, limit, locale: localeOrDefault(searchParams.get("locale")) });
    },
    { context: "api/recommendations" }
);
