import { afterEach, vi } from "vitest";

import { setTestLocale } from "../helpers/intl.js";

/**
 * Components call useTranslations / getTranslations with no NextIntlClientProvider or request config
 * in tests. These stand-ins keep next-intl's real exports and translate with the real dictionaries
 * in the locale chosen by setTestLocale (default "en"), so tests assert the text users see.
 * A test file's own vi.mock("next-intl") registers after this one and replaces it.
 */
const intl = async () => {
    const { createFormatter, createTranslator } = await vi.importActual("next-intl");
    const { getTestLocale, messagesFor } = await import("../helpers/intl.js");
    // Like the browser: no fixed time zone, so dates read as they do in a component test today.
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const translator = (locale = getTestLocale(), namespace) =>
        createTranslator({ locale, messages: messagesFor(locale), namespace, timeZone });
    const formatter = (locale = getTestLocale()) => createFormatter({ locale, timeZone });
    return { getTestLocale, messagesFor, translator, formatter };
};

vi.mock("next-intl", async (importOriginal) => {
    const { getTestLocale, messagesFor, translator, formatter } = await intl();
    return {
        ...(await importOriginal()),
        useTranslations: (namespace) => translator(undefined, namespace),
        useLocale: () => getTestLocale(),
        useFormatter: () => formatter(),
        useMessages: () => messagesFor(getTestLocale()),
        NextIntlClientProvider: ({ children }) => children,
    };
});

// getTranslations("ns") reads the test locale; getTranslations({ locale, namespace }) is how "use cache" scopes call it.
vi.mock("next-intl/server", async (importOriginal) => {
    const { getTestLocale, messagesFor, translator, formatter } = await intl();
    const options = (arg) => (typeof arg === "string" || arg === undefined ? { namespace: arg } : arg);
    return {
        ...(await importOriginal()),
        getTranslations: async (arg) => {
            const { locale, namespace } = options(arg);
            return translator(locale, namespace);
        },
        getLocale: async () => getTestLocale(),
        getFormatter: async (arg) => formatter(arg?.locale),
        getMessages: async (arg) => messagesFor(arg?.locale ?? getTestLocale()),
    };
});

afterEach(() => setTestLocale("en"));
