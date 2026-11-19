// Namespaces shipped to the browser. Server components read every namespace; client components
// see only what the root document plus their page's <PageMessages> pass, and a namespace missing
// there renders key paths. A dotted path ships one branch of a large namespace.

// Shared client UI on (almost) every learner page: shell, navbar, sidebar, toasts, error pages,
// the email banner, the messages button, realtime toasts and the rate prompt in the root providers.
export const ROOT_NAMESPACES = [
    "common", "navigation", "shell", "errors", "catalog", "validation", "notification",
    "auth.banner", "auth.sendFailed", "chat.nav", "chat.toast", "course.ratePrompt", "course.ratings",
];

// /admin is English-only and its own screens are not translated; this covers the shared providers.
export const ADMIN_NAMESPACES = ["common", "errors", "shell", "notification", "chat.toast", "course.ratePrompt", "course.ratings"];

export function pickMessages(messages, paths) {
    const picked = {};
    for (const path of paths) {
        const keys = path.split(".");
        let source = messages;
        let target = picked;
        keys.forEach((key, index) => {
            if (index === keys.length - 1) target[key] = source?.[key];
            else target = target[key] ??= {};
            source = source?.[key];
        });
    }
    return picked;
}
