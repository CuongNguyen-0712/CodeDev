import { siteOrigin } from "@/lib/siteUrl";
import { DEFAULT_LOCALE, SUPPORTED_LOCALES, withLocale } from "@/lib/localization/locale.config";

/**
 * Metadata `alternates` for a page that exists in every locale: canonical is the locale being served,
 * languages lists each locale plus x-default (the English URL).
 * @param {string} path unprefixed path, e.g. "/course"
 * @param {string} [locale]
 * @returns {{ canonical: string, languages: Record<string, string> }}
 */
export function localeAlternates(path, locale = DEFAULT_LOCALE) {
    const origin = siteOrigin();
    const url = (target) => `${origin}${withLocale(path, target)}`;
    const languages = Object.fromEntries(SUPPORTED_LOCALES.map((code) => [code, url(code)]));
    return { canonical: url(locale), languages: { ...languages, "x-default": url(DEFAULT_LOCALE) } };
}
