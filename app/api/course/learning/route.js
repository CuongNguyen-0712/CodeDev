import { ApiError } from "@/lib/error/apiError";
import { getLessonContent } from "@/lib/lessonContent";
import { localeOrDefault } from "@/lib/localization/locale.config";
import { apiRoute } from "@/lib/routeHandler";
import { courseService } from "@/services/course.service";

/** GET /api/course/learning?lessonId=&locale=: the lesson body, for learners who can open the lesson. */
export const GET = apiRoute(async ({ req, userId }) => {
    const { searchParams } = new URL(req.url);
    const lessonId = searchParams.get("lessonId");
    if (!lessonId) throw new ApiError("Missing lessonId", 400);

    const response = await courseService.getLearning({ userId, lessonId, locale: localeOrDefault(searchParams.get("locale")) });
    if (!response?.source) throw new ApiError("Lesson not available", 404);

    // Access was checked above per user; the body is the same for everyone reading in this locale.
    const lesson = await getLessonContent(response.source);
    if (!lesson) throw new ApiError("Lesson content not found", 404);

    return lesson;
}, { context: "api/course/learning" });
