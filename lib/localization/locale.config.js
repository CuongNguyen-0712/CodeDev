/**
 * Localization Configuration for CodeDev
 * Source of truth for supported spoken languages, fallbacks, and locale path helpers.
 */

export const SUPPORTED_LOCALES = ['en', 'vi'];
export const DEFAULT_LOCALE = 'en';

// One zone for server and browser (next-intl and hand-formatted dates), so text matches at hydration.
export const TIME_ZONE = 'Asia/Ho_Chi_Minh';

export const LOCALE_LABELS = {
    en: {
        code: 'en',
        name: 'English',
        nativeName: 'English',
        flag: '🇺🇸',
        dir: 'ltr',
    },
    vi: {
        code: 'vi',
        name: 'Vietnamese',
        nativeName: 'Tiếng Việt',
        flag: '🇻🇳',
        dir: 'ltr',
    },
};

/**
 * Exact match: no trim, no case folding (a URL segment must be spelled exactly).
 * @param {unknown} value
 * @returns {boolean}
 */
export function isSupportedLocale(value) {
    return typeof value === 'string' && SUPPORTED_LOCALES.includes(value);
}

/**
 * The locale an API reads from `?locale=`: a supported one as is, anything else the default.
 * @param {unknown} value
 * @returns {string}
 */
export function localeOrDefault(value) {
    return isSupportedLocale(value) ? value : DEFAULT_LOCALE;
}

/**
 * Splits a pathname (no query or hash) into its locale prefix and the rest.
 * @param {string} pathname
 * @returns {{ locale: string, path: string, prefixed: boolean }}
 */
export function splitLocale(pathname) {
    const [, segment] = pathname.split('/');
    if (!isSupportedLocale(segment)) return { locale: DEFAULT_LOCALE, path: pathname, prefixed: false };
    return { locale: segment, path: pathname.slice(segment.length + 1).replace(/^\/+/, '/') || '/', prefixed: true };
}

/**
 * Prefixes a path with a locale; the default locale gets no prefix.
 * @param {string} path
 * @param {string} locale
 * @returns {string}
 */
export function withLocale(path, locale) {
    if (locale === DEFAULT_LOCALE) return path;
    return `/${locale}${path.replace(/^\/(?=$|[?#])/, '')}`;
}
