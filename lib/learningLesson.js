import { ApiError } from "@/lib/error/apiError";
import { getLessonContent } from "@/lib/lessonContent";
import { courseService } from "@/services/course.service";

/**
 * The lesson body for a learner who can open the lesson (access is checked per user by the DB), or
 * null when the CMS has none. A translated document that is missing or unpublished in the CMS falls
 * back to the English one, so publishing a course translation before its lesson documents never
 * leaves learners on a 404.
 */
export async function getLearningLesson({ userId, lessonId, locale }) {
    const learning = await courseService.getLearning({ userId, lessonId, locale });
    if (!learning?.source) throw new ApiError("Lesson not available", 404);

    const lesson = await getLessonContent(learning.source);
    if (lesson || locale === "en") return lesson;

    const english = await courseService.getLearning({ userId, lessonId, locale: "en" });
    return english?.source ? getLessonContent(english.source) : null;
}
