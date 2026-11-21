"use client";

import { useLocale, useTranslations } from "next-intl";

import {
    AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
    AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/shadcn/alert-dialog";

// Open while the autosave is in conflict. No Escape and no outside click: a lost choice would be silent data loss.
// The safer "server copy" sits in the Cancel slot, so it takes the first focus.
export default function ConflictDialog({ conflict, onResolve }) {
    const t = useTranslations("blog.editor");
    const locale = useLocale();
    const time = conflict?.savedAt ? new Date(conflict.savedAt).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" }) : "";

    return (
        <AlertDialog open={!!conflict}>
            <AlertDialogContent onEscapeKeyDown={(event) => event.preventDefault()}>
                <AlertDialogHeader>
                    <AlertDialogTitle>{t("conflictTitle", { time })}</AlertDialogTitle>
                    <AlertDialogDescription>{t("conflictBody")}</AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                    <AlertDialogCancel onClick={() => onResolve("server")}>{t("useServer")}</AlertDialogCancel>
                    <AlertDialogAction onClick={() => onResolve("mine")}>{t("keepMine")}</AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}
