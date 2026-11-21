/**
 * Course translation files: content/courses/<course>/course.<locale>.json
 *   { title, concept, description, modules: [{ orderIndex, title, lessons: [{ sanityId, title }] }] }
 * A missing field is not translated (NULL, the app falls back to English). course.local.json is never read here.
 */
import fs from "node:fs";
import path from "node:path";

import { sourceHashSql } from "../../lib/localization/hash.utils.js";
import { SUPPORTED_LOCALES } from "../../lib/localization/locale.config.js";
import { localizedLessonId } from "../../lib/localization/lessonId.js";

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
            if (!Number.isInteger(m.orderIndex)) throw new Error(`${name}: every module needs an integer orderIndex`);
            const source = (course.modules ?? []).find((x) => x.orderIndex === m.orderIndex);
            if (!source) throw new Error(`${name}: orderIndex ${m.orderIndex} is not a module of ${course.publicId}`);
            for (const l of m.lessons ?? []) {
                if (typeof l.sanityId !== "string" || !source.lessons.some((x) => x.sanityId === l.sanityId)) {
                    throw new Error(`${name}: sanityId ${l.sanityId} is not a lesson of module ${m.orderIndex}`);
                }
            }
        }
        result.push({ locale, data });
    }
    return result;
}

/** Locales a lesson has a translated narrative for (lesson.<locale>.mjs present). */
export function lessonLocales(lessonDir) {
    return SUPPORTED_LOCALES.filter((l) => l !== "en" && fs.existsSync(path.join(lessonDir, `lesson.${l}.mjs`)));
}

/** Built lesson documents of one lesson for a target ("sanity" | "payload"): the English one first, then
 *  lesson.<target>.<locale>.json, only while lesson.<locale>.mjs still exists (no stale pushes). */
export function lessonDocFiles(lessonDir, target, { translatedOnly = false } = {}) {
    const names = [...(translatedOnly ? [] : [`lesson.${target}.json`]), ...lessonLocales(lessonDir).map((l) => `lesson.${target}.${l}.json`)];
    return names.filter((n) => fs.existsSync(path.join(lessonDir, n)));
}

/** True when the lesson folder is marked "existing" in its course's course.json (English document and course.lesson row are not ours). */
export function isExistingLesson(lessonDir) {
    const file = path.join(lessonDir, "..", "course.json");
    if (!fs.existsSync(file)) return false;
    const folder = path.basename(path.resolve(lessonDir));
    const course = JSON.parse(fs.readFileSync(file, "utf8"));
    return (course.modules ?? []).some((m) => (m.lessons ?? []).some((l) => l.folder === folder && l.existing));
}

/** Upserts for each translation. `status` is 'draft' on first insert only; later runs never touch it.
 *  source_hash is computed in SQL from the English rows already in the DB (sourceHashSql).
 *  With courseDir, a lesson that has <folder>/lesson.<locale>.mjs also gets content_source = its translated document id;
 *  such a lesson missing from course.<locale>.json is an error (its document would be orphaned). */
export function translationSql(course, translations, courseDir) {
    const folderOf = (sanityId) => (course.modules ?? []).flatMap((m) => m.lessons ?? []).find((x) => x.sanityId === sanityId)?.folder;
    const courseId = `(SELECT id FROM catalog.course WHERE public_id = ${lit(course.publicId)})`;
    const out = [];
    for (const { locale, data } of translations) {
        const loc = lit(locale);
        if (courseDir) {
            const listed = new Set((data.modules ?? []).flatMap((m) => (m.lessons ?? []).map((l) => l.sanityId)));
            for (const l of (course.modules ?? []).flatMap((m) => m.lessons ?? [])) {
                if (l.folder && !listed.has(l.sanityId) && lessonLocales(path.join(courseDir, l.folder)).includes(locale)) {
                    throw new Error(`${l.folder}/lesson.${locale}.mjs exists but ${l.sanityId} is not in course.${locale}.json: add its title entry`);
                }
            }
        }
        out.push(`INSERT INTO catalog.course_translations (course_id, locale, title, concept, description, status, source_hash)
SELECT c.id, ${loc}, ${lit(data.title)}, ${lit(data.concept)}, ${lit(data.description)}, 'draft', ${sourceHashSql("c.title", "c.concept", "c.description")}
FROM catalog.course c WHERE c.public_id = ${lit(course.publicId)}
ON CONFLICT (course_id, locale) DO UPDATE SET
    title = EXCLUDED.title, concept = EXCLUDED.concept, description = EXCLUDED.description,
    source_hash = EXCLUDED.source_hash, updated_at = now();`);

        for (const m of data.modules ?? []) {
            out.push(`INSERT INTO course.module_translations (module_id, locale, title, source_hash)
SELECT m.id, ${loc}, ${lit(m.title)}, ${sourceHashSql("m.title")}
FROM course.module m WHERE m.course_id = ${courseId} AND m.order_index = ${lit(m.orderIndex)} AND m.is_deleted = false
ORDER BY m.id LIMIT 1
ON CONFLICT (module_id, locale) DO UPDATE SET title = EXCLUDED.title, source_hash = EXCLUDED.source_hash, updated_at = now();`);

            for (const l of m.lessons ?? []) {
                const folder = courseDir && folderOf(l.sanityId);
                const body = folder && lessonLocales(path.join(courseDir, folder)).includes(locale);
                const col = body ? "content_source, " : "";
                const val = body ? `${lit(localizedLessonId(l.sanityId, locale))}, ` : "";
                const set = body ? "content_source = EXCLUDED.content_source, " : "";
                out.push(`INSERT INTO course.lesson_translations (lesson_id, locale, title, ${col}source_hash)
SELECT l.id, ${loc}, ${lit(l.title)}, ${val}${sourceHashSql("l.title")}
FROM course.lesson l WHERE l.content_source = ${lit(l.sanityId)} AND l.is_deleted = false
  AND l.module_id IN (SELECT id FROM course.module WHERE course_id = ${courseId})
ORDER BY l.id LIMIT 1
ON CONFLICT (lesson_id, locale) DO UPDATE SET title = EXCLUDED.title, ${set}source_hash = EXCLUDED.source_hash, updated_at = now();`);
            }
        }
    }
    return out;
}

/** Shared category names: <contentRoot>/categories.<locale>.json = { "<English category name>": { name, description? } }. */
export function loadCategoryTranslations(contentRoot) {
    const result = [];
    for (const locale of SUPPORTED_LOCALES.filter((l) => l !== "en")) {
        const file = path.join(contentRoot, `categories.${locale}.json`);
        if (fs.existsSync(file)) result.push({ locale, data: JSON.parse(fs.readFileSync(file, "utf8")) });
    }
    return result;
}

/** One upsert per locale for the course's category; a category missing from the file writes nothing.
 *  Every course of a category emits the same statement, so the shared row never flips between values. */
export function categoryTranslationSql(course, categoryTranslations) {
    const out = [];
    for (const { locale, data } of categoryTranslations) {
        const t = course.category && Object.hasOwn(data, course.category) ? data[course.category] : null;
        if (!t) continue;
        out.push(`INSERT INTO catalog.category_translations (category_id, locale, name, description)
SELECT id, ${lit(locale)}, ${lit(t.name)}, ${lit(t.description)}
FROM catalog.category WHERE name = ${lit(course.category)}
ON CONFLICT (category_id, locale) DO UPDATE SET name = COALESCE(EXCLUDED.name, catalog.category_translations.name), description = COALESCE(EXCLUDED.description, catalog.category_translations.description), updated_at = now();`);
    }
    return out;
}
