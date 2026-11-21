'use client';

import { useTranslations } from "next-intl";

import {
    AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
    AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/shadcn/alert-dialog";

// The admin ConfirmDialog has an English Cancel button, so the blog keeps its own (no extra fields).
// `variant`: "destructive" (the default) for deletes, "default" for confirms that lose nothing for good.
export default function ConfirmDialog({ open, onOpenChange, title, description, confirmLabel, onConfirm, variant = "destructive" }) {
    const t = useTranslations("blog.mine");
    return (
        <AlertDialog open={open} onOpenChange={onOpenChange}>
            <AlertDialogContent>
                <AlertDialogHeader>
                    <AlertDialogTitle>{title}</AlertDialogTitle>
                    <AlertDialogDescription>{description}</AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                    <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
                    <AlertDialogAction variant={variant} onClick={onConfirm}>{confirmLabel}</AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}
