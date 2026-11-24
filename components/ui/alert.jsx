'use client';
import { useEffect } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { LuAward, LuCrown, LuMessageCircle, LuSparkles } from "react-icons/lu";

import UserAvatar from "@/components/chat/userAvatar";
import { Toaster } from "@/components/shadcn/sonner";
import { MOBILE_BREAKPOINT } from "@/hooks/use-mobile";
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
 * @param {number} status   200/201 success, 0 info, 5xx error, anything else warning
 * @param {string} message
 * @param {{ callback?: Function, id?: string|number, actionLabel?: string, undo?: { label: string, onClick: Function }, description?: string, preview?: boolean, severity?: "success"|"info"|"warning"|"error", kind?: "reward"|"achievement"|"rank"|"message", image?: string|null }} [options]
 *   `kind`: the content theme (its icon, tint and a longer stay); `image`: a message sender's photo,
 *   `null` for a sender without one (initials), omitted for no sender (the chat icon).
 *   `id`: a stable id for one event (e.g. a challenge or event id). Showing the same id again
 *   updates the toast in place instead of stacking a duplicate.
 *   `actionLabel`: the callback button's text (default "Continue").
 */
// Default callback-button text; AppToaster (mounted once) sets the translated one.
let defaultActionLabel = 'Continue';
// Translates the generic error fallbacks; AppToaster sets it, English until then.
let localizeError = (message) => message;

// Content themes on top of the severity: their own icon and how long they stay.
const KINDS = {
    reward: { icon: <LuSparkles className="size-4 text-xp" />, duration: 5000 },
    achievement: { icon: <LuAward className="size-4 text-xp" />, duration: 6000 },
    rank: { icon: <LuCrown className="size-4 text-xp" />, duration: 6000 },
    message: { icon: <LuMessageCircle className="size-4 text-primary-ink" />, duration: 8000 },
};

// Two zones, one Toaster each (sonner.jsx): what the user just did stays low and central; what happens
// to them (rewards, messages) goes under the account cluster. A phone has one stack: everything is "feedback".
const phone = () => typeof window !== "undefined" && window.matchMedia?.(`(max-width: ${MOBILE_BREAKPOINT - 1}px)`).matches === true;

export function notify(status, message, { callback, id, actionLabel = defaultActionLabel, undo, description, preview = false, severity, kind, image } = {}) {
    if (typeof message !== 'string' || message.trim() === '') return undefined;
    // Last net for errors: a technical message (network, driver, framework) never reaches a toast.
    let type = "warning";
    if (status === 200 || status === 201) type = "success";
    else if (status === 0) type = "info";
    else if (status >= 500 && status < 600) type = "error";
    if (["success", "info", "warning", "error"].includes(severity)) type = severity;

    if (type === "error" || type === "warning") {
        message = localizeError(userMessage(message));
        if (description) description = localizeError(userMessage(description));
    }

    const hasUndo = typeof undo?.label === 'string' && undo.label.trim() && typeof undo.onClick === 'function';
    const options = typeof callback === 'function'
        ? { action: { label: actionLabel, onClick: callback }, duration: 8000 }
        : { action: undefined, duration: type === "error" ? 8000 : description ? 6500 : 4000 };
    options.cancel = hasUndo ? undo : undefined;
    if (hasUndo) options.duration = 8000;
    if (id !== undefined && id !== null) options.id = id;
    const theme = KINDS[kind];
    options.toasterId = theme && !phone() ? "activity" : "feedback";
    if (theme) {
        options.duration = Math.max(options.duration, theme.duration);
        options.className = `toast-kind-${kind}`;
        // A message with a sender shows who wrote it; the name is the toast title.
        options.icon = kind === "message" && image !== undefined ? <UserAvatar name={message} image={image} className="size-full" /> : theme.icon;
    }

    return toast[type](message, { ...options, description, descriptionClassName: preview ? "toast-preview" : undefined });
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
    return (
        <>
            <Toaster zone="feedback" closeLabel={t("close")} closeButton containerAriaLabel={t("notifications")} />
            <Toaster zone="activity" closeLabel={t("close")} closeButton containerAriaLabel={t("activityNotifications")} />
        </>
    );
}
