import { localeOrDefault } from "@/lib/localization/locale.config";
import { apiRoute, requirePublicId } from "@/lib/routeHandler";
import { rateLimiters } from "@/lib/rateLimit";
import { courseService } from "@/services/course.service";

/** GET /api/course/course-details?courseId=&locale= (public read, plan 12.3; owners also see unpublished). */
export const GET = apiRoute(async ({ req, userId }) => {
    const { searchParams } = new URL(req.url);
    const courseId = requirePublicId(searchParams.get("courseId"), "course id");
    return courseService.getDetails({ userId, courseId, locale: localeOrDefault(searchParams.get("locale")) });
}, { context: "api/course/course-details", auth: "optional", allowLocked: true, limiter: rateLimiters.api });
