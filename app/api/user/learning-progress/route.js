import { localeOrDefault } from "@/lib/localization/locale.config";
import { apiRoute, requirePublicId } from "@/lib/routeHandler";
import { userService } from "@/services/user.service";

/** GET /api/user/learning-progress?courseId=&locale=: modules, lessons and challenges with the learner's state. */
export const GET = apiRoute(async ({ req, userId }) => {
    const { searchParams } = new URL(req.url);
    const courseId = requirePublicId(searchParams.get("courseId"), "course id");
    return userService.getLearningProgress({ userId, courseId, locale: localeOrDefault(searchParams.get("locale")) });
}, { context: "api/user/learning-progress" });
