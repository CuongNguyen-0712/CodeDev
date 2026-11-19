import { afterEach, vi } from "vitest";

import { setTestLocale } from "../helpers/intl.js";

/**
 * Components call useTranslations / getTranslations with no NextIntlClientProvider or request config
 * in tests. These stand-ins keep next-intl's real exports and translate with the real dictionaries
 * in the locale chosen by setTestLocale (default "en"), so tests assert the text users see.
 * A test file's own vi.mock("next-intl") registers after this one and replaces it.
 */
// Pinned so formatted dates do not depend on the machine running the tests. Only next-intl's
// formatters use it; process TZ is untouched, so tests that format with Date / Intl directly keep working.
const timeZone = "UTC";

// One translator per locale|namespace and one formatter per locale: the real hooks return stable
// functions, and effects that depend on `t` or `format` must not re-run on every render.
const cache = new Map();
const memo = (key, create) => {
    if (!cache.has(key)) cache.set(key, create());
    return cache.get(key);
};

const intl = async () => {
    const { createFormatter, createTranslator } = await vi.importActual("next-intl");
    const { getTestLocale, messagesFor } = await import("../helpers/intl.js");
    // The default onError only logs and renders the key path, so a missing key or ICU argument would pass silently.
    const onError = (error) => {
        throw error;
    };
    const translator = (locale = getTestLocale(), namespace) =>
        memo(`t|${locale}|${namespace ?? ""}`, () => createTranslator({ locale, messages: messagesFor(locale), namespace, timeZone, onError }));
    const formatter = (locale = getTestLocale()) => memo(`f|${locale}`, () => createFormatter({ locale, timeZone, onError }));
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
