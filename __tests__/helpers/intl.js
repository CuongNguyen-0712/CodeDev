import en from "@/messages/en/index.js";
import vi from "@/messages/vi/index.js";

// The locale the global next-intl mock (__tests__/setup/intl.js) renders in; reset to "en" after each test.
let current = "en";

export const setTestLocale = (locale) => {
    current = locale;
};

export const getTestLocale = () => current;

export const messagesFor = (locale) => ({ en, vi })[locale];
