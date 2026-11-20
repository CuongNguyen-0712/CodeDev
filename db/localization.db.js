import { DEFAULT_LOCALE } from "@/lib/localization/locale.config";

/**
 * SQL builders for translated course content (spec 6.3). Each returns a LEFT JOIN on the
 * translation table plus `field(column)`: the translated column, or the source column when the
 * translation is missing, NULL or ''. The translation alias is the source alias + "t" (c -> ct).
 * A course's translations (course, modules, lessons) are read only when its course translation
 * is published. `localeParam` is the 1-based index of the locale in the query's params.
 * Callers skip these entirely for English, so the English SQL keeps no translation JOIN.
 */

/** English (or no locale): read the source columns only. */
export const isSourceLocale = (locale) => !locale || locale === DEFAULT_LOCALE;

const fallback = (t, alias) => (column) => `COALESCE(NULLIF(${t}.${column}, ''), ${alias}.${column})`;

export function translatedCourse({ alias, localeParam }) {
    const t = `${alias}t`;
    return {
        translationAlias: t,
        join: `LEFT JOIN catalog.course_translations ${t} ON ${t}.course_id = ${alias}.id AND ${t}.locale = $${localeParam} AND ${t}.status = 'published'`,
        field: fallback(t, alias),
        isTranslated: `(${t}.course_id IS NOT NULL)`,
    };
}

/** With `courseTranslationAlias` (a translatedCourse join in scope) or else an EXISTS on the course. */
export function translatedModule({ alias, courseTranslationAlias, localeParam }) {
    const t = `${alias}t`;
    const published = courseTranslationAlias
        ? `${courseTranslationAlias}.course_id IS NOT NULL`
        : `EXISTS (SELECT 1 FROM catalog.course_translations ${t}c WHERE ${t}c.course_id = ${alias}.course_id AND ${t}c.locale = $${localeParam} AND ${t}c.status = 'published')`;
    return {
        join: `LEFT JOIN course.module_translations ${t} ON ${t}.module_id = ${alias}.id AND ${t}.locale = $${localeParam} AND ${published}`,
        field: fallback(t, alias),
    };
}

export function translatedLesson({ alias, courseTranslationAlias, localeParam }) {
    const t = `${alias}t`;
    const published = courseTranslationAlias
        ? `${courseTranslationAlias}.course_id IS NOT NULL`
        : `EXISTS (SELECT 1 FROM course.module ${t}m JOIN catalog.course_translations ${t}c ON ${t}c.course_id = ${t}m.course_id
                   WHERE ${t}m.id = ${alias}.module_id AND ${t}c.locale = $${localeParam} AND ${t}c.status = 'published')`;
    return {
        join: `LEFT JOIN course.lesson_translations ${t} ON ${t}.lesson_id = ${alias}.id AND ${t}.locale = $${localeParam} AND ${published}`,
        field: fallback(t, alias),
    };
}

/** Category translations have no status: stored means shown. */
export function translatedCategory({ alias, localeParam }) {
    const t = `${alias}t`;
    return {
        join: `LEFT JOIN catalog.category_translations ${t} ON ${t}.category_id = ${alias}.id AND ${t}.locale = $${localeParam}`,
        field: fallback(t, alias),
    };
}
