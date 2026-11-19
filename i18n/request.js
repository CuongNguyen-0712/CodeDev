import { hasLocale } from "next-intl";
import { getRequestConfig } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import { routing } from "./routing";

// The locale comes from the app/[locale] segment; admin and studio have no such segment
// (undefined) and fall back to the default.
export default getRequestConfig(async ({ locale: explicitLocale }) => {
    let locale = explicitLocale ?? (await rootLocale());

    if (!hasLocale(routing.locales, locale)) {
        locale = routing.defaultLocale;
    }

    return {
        locale,
        // One zone for server and client, so formatted dates match at hydration.
        timeZone: "Asia/Ho_Chi_Minh",
        messages: (await import(`../messages/${locale}/index.js`)).default,
    };
});
