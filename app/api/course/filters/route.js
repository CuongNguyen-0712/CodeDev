import { localeOrDefault } from "@/lib/localization/locale.config";
import { apiRoute } from "@/lib/routeHandler";
import { courseService } from "@/services/course.service";

/** GET /api/course/filters?locale=: languages / categories that have visible courses (same for everyone). */
export const GET = apiRoute(({ req }) => courseService.getFilterOptions(localeOrDefault(new URL(req.url).searchParams.get("locale"))), {
    context: "api/course/filters",
    auth: "none",
    cacheControl: "public, max-age=60, s-maxage=600, stale-while-revalidate=3600",
});
