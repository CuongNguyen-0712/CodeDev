/**
 * Course translation files: content/courses/<course>/course.<locale>.json
 *   { title, concept, description, modules: [{ orderIndex, title, lessons: [{ sanityId, title }] }] }
 * A missing field is not translated (NULL, the app falls back to English). course.local.json is never read here.
 */
import fs from "node:fs";
import path from "node:path";

import { computeSourceHash } from "../../lib/localization/hash.utils.js";
import { SUPPORTED_LOCALES } from "../../lib/localization/locale.config.js";

export const lit = (value) => {
    if (value === null || value === undefined) return "NULL";
    if (typeof value === "number") return String(value);
    if (typeof value === "boolean") return value ? "true" : "false";
    return `'${String(value).replace(/'/g, "''")}'`;
};

export function loadTranslations(courseDir) {
    const course = JSON.parse(fs.readFileSync(path.join(courseDir, "course.json"), "utf8"));
    const result = [];
    for (const locale of SUPPORTED_LOCALES.filter((l) => l !== "en")) {
        const file = path.join(courseDir, `course.${locale}.json`);
        if (!fs.existsSync(file)) continue;
        const name = path.basename(file);
        const data = JSON.parse(fs.readFileSync(file, "utf8"));
        for (const m of data.modules ?? []) {
            const source = (course.modules ?? []).find((x) => x.orderIndex === m.orderIndex);
            if (!source) throw new Error(`${name}: orderIndex ${m.orderIndex} is not a module of ${course.publicId}`);
            for (const l of m.lessons ?? []) {
                if (!source.lessons.some((x) => x.sanityId === l.sanityId)) {
                    throw new Error(`${name}: sanityId ${l.sanityId} is not a lesson of module ${m.orderIndex}`);
                }
            }
        }
        result.push({ locale, data });
    }
    return result;
}

/** Upserts for each translation. `status` is 'draft' on first insert only; later runs never touch it. */
export function translationSql(course, translations) {
    const courseId = `(SELECT id FROM catalog.course WHERE public_id = ${lit(course.publicId)})`;
    // Courses authored before the pipeline keep their English text in `update`.
    const en = (k) => course[k] ?? course.update?.[k];
    const out = [];
    for (const { locale, data } of translations) {
        const loc = lit(locale);
        out.push(`INSERT INTO catalog.course_translations (course_id, locale, title, concept, description, status, source_hash)
SELECT ${courseId}, ${loc}, ${lit(data.title)}, ${lit(data.concept)}, ${lit(data.description)}, 'draft', ${lit(computeSourceHash(en("title"), en("concept"), en("description")))}
WHERE ${courseId} IS NOT NULL
ON CONFLICT (course_id, locale) DO UPDATE SET
    title = EXCLUDED.title, concept = EXCLUDED.concept, description = EXCLUDED.description,
    source_hash = EXCLUDED.source_hash, updated_at = now();`);

        for (const m of data.modules ?? []) {
            const source = course.modules.find((x) => x.orderIndex === m.orderIndex);
            const moduleId = `(SELECT id FROM course.module WHERE course_id = ${courseId} AND order_index = ${m.orderIndex} AND is_deleted = false LIMIT 1)`;
            out.push(`INSERT INTO course.module_translations (module_id, locale, title, source_hash)
SELECT ${moduleId}, ${loc}, ${lit(m.title)}, ${lit(computeSourceHash(source.title))}
WHERE ${moduleId} IS NOT NULL
ON CONFLICT (module_id, locale) DO UPDATE SET title = EXCLUDED.title, source_hash = EXCLUDED.source_hash, updated_at = now();`);

            for (const l of m.lessons ?? []) {
                const sourceLesson = source.lessons.find((x) => x.sanityId === l.sanityId);
                const lessonId = `(SELECT id FROM course.lesson WHERE content_source = ${lit(l.sanityId)} AND is_deleted = false LIMIT 1)`;
                out.push(`INSERT INTO course.lesson_translations (lesson_id, locale, title, source_hash)
SELECT ${lessonId}, ${loc}, ${lit(l.title)}, ${lit(computeSourceHash(sourceLesson.title))}
WHERE ${lessonId} IS NOT NULL
ON CONFLICT (lesson_id, locale) DO UPDATE SET title = EXCLUDED.title, source_hash = EXCLUDED.source_hash, updated_at = now();`);
            }
        }
    }
    return out;
}
