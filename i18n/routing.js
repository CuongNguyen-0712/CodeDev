import { defineRouting } from "next-intl/routing";
import { SUPPORTED_LOCALES, DEFAULT_LOCALE } from "@/lib/localization/locale.config";

export const routing = defineRouting({
    locales: SUPPORTED_LOCALES,
    defaultLocale: DEFAULT_LOCALE,
    localePrefix: "as-needed",
    // An unprefixed first visit follows Accept-Language; after that the NEXT_LOCALE cookie (the last locale served) wins.
    localeDetection: true,
    // hreflang comes from page metadata (lib/localization/alternates.js) only on pages that have a translated twin.
    alternateLinks: false,
    localeCookie: { maxAge: 31536000 },
});
