'use client'

import { useId, useState } from "react";
import { useTranslations } from "next-intl";

import { translateIssue } from "@/lib/localization/translateIssue";
import { reportFormSchema } from "@/lib/validation/blog";

import {
    AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
    AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/shadcn/alert-dialog";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/shadcn/field";
import { Textarea } from "@/components/shadcn/textarea";

/**
 * Asks why a message is reported (5-500 characters, the blog's report rule) and calls `onConfirm(reason)`.
 * The admin ConfirmDialog is the model; it lives under components/admin, so chat keeps its own.
 */
export default function ReportDialog({ open, onOpenChange, onConfirm }) {
    const t = useTranslations("chat");
    const tRoot = useTranslations();
    const id = useId();
    const [reason, setReason] = useState("");
    const [error, setError] = useState("");

    const handleOpenChange = (next) => {
        if (!next) { setReason(""); setError(""); }
        onOpenChange(next);
    };

    const confirm = (event) => {
        const parsed = reportFormSchema.safeParse({ reason });
        if (!parsed.success) {
            event.preventDefault();
            setError(translateIssue(tRoot, parsed.error.issues[0]?.message) || t("report.short"));
            return;
        }
        onConfirm(parsed.data.reason);
        handleOpenChange(false);
    };

    return (
        <AlertDialog open={open} onOpenChange={handleOpenChange}>
            <AlertDialogContent>
                <AlertDialogHeader>
                    <AlertDialogTitle>{t("report.title")}</AlertDialogTitle>
                    <AlertDialogDescription>{t("report.body")}</AlertDialogDescription>
                </AlertDialogHeader>
                <Field data-invalid={Boolean(error) || undefined}>
                    <FieldLabel htmlFor={`${id}-reason`}>{t("report.reason")}</FieldLabel>
                    <Textarea
                        id={`${id}-reason`}
                        value={reason}
                        onChange={(event) => { setReason(event.target.value); if (error) setError(""); }}
                        aria-invalid={Boolean(error) || undefined}
                        aria-describedby={`${id}-reason-hint`}
                        maxLength={500}
                        className="h-24 resize-none field-sizing-fixed"
                        autoFocus
                    />
                    {error ? <FieldError id={`${id}-reason-hint`}>{error}</FieldError> : (
                        <FieldDescription id={`${id}-reason-hint`}>{t("report.hint")}</FieldDescription>
                    )}
                </Field>
                <AlertDialogFooter>
                    <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
                    <AlertDialogAction variant="destructive" onClick={confirm}>{t("report.report")}</AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}
