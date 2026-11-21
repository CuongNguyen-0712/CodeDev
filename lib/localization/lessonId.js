import { DEFAULT_LOCALE, SUPPORTED_LOCALES } from "./locale.config.js";

// Single source of the translated lesson document id (build-lesson, seed, tests). No dots: a dotted Sanity id is a path id and is not publicly readable.
export function localizedLessonId(sanityId, locale) {
    if (locale === DEFAULT_LOCALE || !SUPPORTED_LOCALES.includes(locale)) throw new Error(`no translated lesson id for locale "${locale}"`);
    return `${sanityId}-${locale}`;
}
