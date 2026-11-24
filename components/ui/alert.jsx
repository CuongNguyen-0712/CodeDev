'use client';
import { useEffect } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

import { Toaster } from "@/components/shadcn/sonner";
import { localizeUserMessage, userMessage } from "@/lib/userMessage";

/**
 * App-wide toasts (Sonner). `notify` is what showAlert(status, message, callback, options), and so
 * useApp().showAlert, calls; `AppToaster` renders the one toast region and is mounted once, in the root providers.
 *
 * It must not live in a page layout: Sonner keeps active toasts in a module-level store and
 * replays them to every Toaster that mounts, and each toast restarts its timer when mounted. A
 * Toaster per layout was unmounted/remounted on every navigation, so a toast reappeared with a
 * full timeout after each page change and never expired while the user kept navigating.
 *
 * @param {number} status   200/201 success, 0 info, 500 error, anything else warning
 * @param {string} message
 * @param {{ callback?: Function, id?: string|number, actionLabel?: string }} [options]
 *   `id`: a stable id for one event (e.g. a challenge or event id). Showing the same id again
 *   updates the toast in place instead of stacking a duplicate.
 *   `actionLabel`: the callback button's text (default "Continue").
 */
// Default callback-button text; AppToaster (mounted once) sets the translated one.
let defaultActionLabel = 'Continue';
// Translates the generic error fallbacks; AppToaster sets it, English until then.
let localizeError = (message) => message;

export function notify(status, message, { callback, id, actionLabel = defaultActionLabel, description, icon } = {}) {
    let title = message;
    let desc = description;
    if (typeof message === 'object' && message !== null) {
        title = message.title;
        desc = message.description || desc;
    }
    if (typeof title !== 'string' || title.trim() === '') return undefined;
    // Last net for errors: a technical message (network, driver, framework) never reaches a toast.
    if (status !== 200 && status !== 201 && status !== 0) title = localizeError(userMessage(title));

    const options = typeof callback === 'function'
        ? { action: { label: actionLabel, onClick: callback }, duration: 8000 }
        : { duration: 4000 };
    if (id !== undefined && id !== null) options.id = id;
    if (desc) options.description = desc;
    if (icon !== undefined) options.icon = icon;

    if (status === 200 || status === 201) return toast.success(title, options);
    if (status === 0) return toast.info(title, options);
    if (status === 500) return toast.error(title, options);
    return toast.warning(title, options);
}

/** `useApp().showAlert` signature: a callback adds a "Continue" action to the toast (`options.actionLabel` renames it). */
export const showAlert = (status, message, callback, options) => notify(status, message, { callback, ...options });

export default function AppToaster() {
    const t = useTranslations("common");
    const tError = useTranslations("errors.client");
    const label = t("continue");
    useEffect(() => { defaultActionLabel = label; }, [label]);
    useEffect(() => { localizeError = (message) => localizeUserMessage(message, tError); }, [tError]);
    // Sonner appends the hotkey to this label itself.
    return <Toaster position="bottom-right" closeButton gap={10} containerAriaLabel={t("notifications")} />;
}
