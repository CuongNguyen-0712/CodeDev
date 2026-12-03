'use client';

import { useEffect, useId, useRef, useState } from "react";

import { cn } from "@/lib/utils";

import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@/components/shadcn/alert-dialog";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/shadcn/field";
import { Input } from "@/components/shadcn/input";
import { Textarea } from "@/components/shadcn/textarea";

const MIN_REASON = 10;   // same as adminReason in lib/validation/premium.js

/**
 * Accessible replacement for window.confirm / window.prompt in the admin screens.
 * With `reasonLabel` it asks for a reason (at least `minReason` characters, the server's rule for
 * audit entries) and keeps the dialog open with an inline error instead of ignoring a short answer.
 * `confirmPhrase` makes the admin type a word (the username) first, for actions that lock someone out.
 * `children` adds fields (a date); `validate()` returns an error message or null before confirming.
 * `confirmDisabled` greys the confirm button (data it needs is still loading).
 * `onCancel` runs when the dialog closes without confirming (Cancel or Escape).
 */
export function ConfirmDialog({
    open, onOpenChange, title, description, confirmLabel, destructive = true, reasonLabel, onConfirm,
    minReason = MIN_REASON, confirmPhrase, children, validate, onCancel, confirmDisabled = false,
}) {
    const id = useId();
    const [reason, setReason] = useState("");
    const [phrase, setPhrase] = useState("");
    const [error, setError] = useState("");

    // Set by confirm until the next open: the confirm button is also a Radix close, which reports
    // onOpenChange(false) a second time, and that close is not a cancel.
    const confirmed = useRef(false);
    useEffect(() => { if (open) confirmed.current = false; }, [open]);

    const handleOpenChange = (next) => {
        if (!next) {
            setReason(""); setPhrase(""); setError("");
            if (!confirmed.current) onCancel?.();
        }
        onOpenChange(next);
    };

    const confirm = (event) => {
        const problem = (confirmPhrase && phrase.trim() !== confirmPhrase && `Type ${confirmPhrase} to confirm.`)
            || validate?.()
            || (reasonLabel && reason.trim().length < minReason && `Enter at least ${minReason} characters so the audit log explains this change.`);
        if (problem) {
            event.preventDefault();
            setError(problem);
            return;
        }
        onConfirm(reasonLabel ? reason.trim() : undefined);
        confirmed.current = true;   // only once onConfirm returned: a throw leaves the dialog open and cancellable
        handleOpenChange(false);
    };

    const body = Boolean(children || reasonLabel || confirmPhrase || error);

    return (
        <AlertDialog open={open} onOpenChange={handleOpenChange}>
            {/* Radix focuses Cancel on open (and autoFocus loses to it inside another dialog), so a typed
                space would cancel: start in the reason box instead. */}
            {/* Capped at 85dvh: the fields scroll between a fixed header and footer, so the buttons stay visible. */}
            <AlertDialogContent className={cn("max-h-[85dvh]", body && "grid-rows-[auto_minmax(0,1fr)_auto]")} onOpenAutoFocus={(event) => {
                const box = reasonLabel && document.getElementById(`${id}-reason`);
                if (box) { event.preventDefault(); box.focus(); }
            }}>
                <AlertDialogHeader>
                    <AlertDialogTitle>{title}</AlertDialogTitle>
                    <AlertDialogDescription>{description}</AlertDialogDescription>
                </AlertDialogHeader>
                {body && (
                    <div className="@container -mx-1 min-h-0 space-y-4 overflow-y-auto px-1 py-0.5">
                    {children}
                    {reasonLabel && (
                        <Field data-invalid={Boolean(error) || undefined}>
                            <FieldLabel htmlFor={`${id}-reason`}>{reasonLabel}</FieldLabel>
                            <Textarea
                                id={`${id}-reason`}
                                value={reason}
                                onChange={(event) => { setReason(event.target.value); if (error) setError(""); }}
                                aria-invalid={Boolean(error) || undefined}
                                aria-describedby={`${id}-reason-hint`}
                                maxLength={500}
                                className="h-24 resize-none field-sizing-fixed"
                            />
                            {error ? <FieldError id={`${id}-reason-hint`}>{error}</FieldError> : (
                                <FieldDescription id={`${id}-reason-hint`}>Kept in the audit log. At least {minReason} characters.</FieldDescription>
                            )}
                        </Field>
                    )}
                    {confirmPhrase && (
                        <Field>
                            <FieldLabel htmlFor={`${id}-phrase`}>Type <span className="font-mono">{confirmPhrase}</span> to confirm</FieldLabel>
                            <Input
                                id={`${id}-phrase`}
                                value={phrase}
                                onChange={(event) => { setPhrase(event.target.value); if (error) setError(""); }}
                                autoComplete="off"
                                spellCheck={false}
                                className="font-mono"
                            />
                        </Field>
                    )}
                    {error && !reasonLabel && <FieldError>{error}</FieldError>}
                    </div>
                )}
                <AlertDialogFooter>
                    <AlertDialogCancel>Cancel</AlertDialogCancel>
                    <AlertDialogAction variant={destructive ? "destructive" : "default"} onClick={confirm} disabled={confirmDisabled}>{confirmLabel}</AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}
