/**
 * Form issues (zod messages, server field errors) hold either a `validation.*` dictionary key or a
 * plain English sentence. `t` is the root translator from useTranslations(); a key it does not
 * know is shown as-is rather than as next-intl's missing-message fallback.
 */
export function translateIssue(t, message) {
    if (typeof message === "string" && message.startsWith("validation.") && t.has(message)) return t(message);
    return message;
}
