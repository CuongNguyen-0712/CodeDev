import { defineRouting } from "next-intl/routing";
import { SUPPORTED_LOCALES, DEFAULT_LOCALE } from "@/lib/localization/locale.config";

export const routing = defineRouting({
    locales: SUPPORTED_LOCALES,
    defaultLocale: DEFAULT_LOCALE,
    localePrefix: "as-needed",
    // Detection is turned on at the end of step 2 of the spec.
    localeDetection: false,
    alternateLinks: false,
    // Enabled together with localeDetection (maxAge one year) at the end of step 2: a cookie written now would outrank Accept-Language then.
    localeCookie: false,
});
