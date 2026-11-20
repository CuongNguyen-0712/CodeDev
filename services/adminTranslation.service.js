import { adminDb } from "@/db/admin.db";
import { adminTranslationDb } from "@/db/adminTranslation.db";
import { withTransaction } from "@/lib/dbTransaction";
import { ApiError } from "@/lib/error/apiError";
import { DEFAULT_LOCALE, SUPPORTED_LOCALES } from "@/lib/localization/locale.config";
import { dropCatalogCaches } from "@/services/admin.service";

const TRANSLATED_LOCALES = SUPPORTED_LOCALES.filter((locale) => locale !== DEFAULT_LOCALE);

/** Course translation status (spec 6.6): admins publish / unpublish; the text itself comes from the content seed. */
export const adminTranslationService = {
    list: async ({ courseId }) => {
        const rows = await adminTranslationDb.status({ courseId, locales: TRANSLATED_LOCALES });
        if (rows.length === 0) throw new ApiError("Course not found", 404);
        return rows.map((row) => ({
            locale: row.locale,
            status: row.status,
            modules: { translated: row.modules_translated, total: row.modules_total },
            lessons: { translated: row.lessons_translated, total: row.lessons_total },
            outdated: row.outdated,
            updatedAt: row.updated_at,
        }));
    },

    setStatus: async ({ actor, courseId, locale, status, reason = null, ip = null }) => {
        const row = await withTransaction(async (client) => {
            const before = await adminTranslationDb.lock(client, { courseId, locale });
            if (!before) throw new ApiError("This course has no translation in that language", 404);
            const after = await adminTranslationDb.setStatus(client, { courseId, locale, status });
            await adminDb.audit(client, {
                actorId: actor.id, action: "course.translation_status", targetType: "course", targetId: courseId, reason, ip,
                before: { locale, status: before.status }, after: { locale, status: after.status },
            });
            return after;
        });
        // Every locale's course caches, filters and recommendations; the course page and the sitemap (catalog tag).
        await dropCatalogCaches(courseId);
        return { locale: row.locale, status: row.status, updatedAt: row.updated_at };
    },
};
