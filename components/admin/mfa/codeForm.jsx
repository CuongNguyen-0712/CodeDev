'use client';

import { useRef, useState } from "react";

import PinInput from "@/components/admin/ui/pinInput";
import { Button } from "@/components/shadcn/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/shadcn/field";
import { Input } from "@/components/shadcn/input";

const RECOVERY_HINT = "One of the codes you saved when you set this up. Each works once.";

/**
 * The authenticator-code form of the MFA gate and the step-up dialog. The app code goes in a
 * six-slot PIN field that submits on the sixth digit; a rejected code stays visible (selected,
 * so the next key starts over) with the error. `allowRecovery` offers a recovery code instead.
 */
export default function CodeForm({ id = "mfa-code", label, hint, submitLabel, onSubmit, allowRecovery = false, onCancel, autoFocus = true }) {
    const [code, setCode] = useState("");
    const [recovery, setRecovery] = useState(false);
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(false);
    const pending = useRef(false);
    const field = useRef(null);
    const hintId = `${id}-hint`;

    const check = async (value) => {
        if (pending.current) return;   // a ref, not state: auto-submit and Enter can land in one render
        pending.current = true;
        setBusy(true);
        setError("");
        try {
            await onSubmit(value.trim());
        } catch (failure) {
            setError(failure?.message || "That code is not valid.");
            setBusy(false);
            field.current?.focus();
            field.current?.select();
        }
        pending.current = false;
    };

    const change = (value) => {
        setCode(value);
        if (error) setError("");
    };

    const toggle = () => {
        setRecovery(!recovery);
        setCode("");
        setError("");
    };

    return (
        <form onSubmit={(event) => { event.preventDefault(); check(code); }} className="space-y-4">
            <Field data-invalid={Boolean(error) || undefined}>
                <FieldLabel htmlFor={id}>{recovery ? "Recovery code" : label}</FieldLabel>
                {recovery ? (
                    <Input
                        ref={field}
                        id={id}
                        value={code}
                        onChange={(event) => change(event.target.value)}
                        autoComplete="off"
                        spellCheck={false}
                        maxLength={20}
                        aria-invalid={Boolean(error) || undefined}
                        aria-describedby={hintId}
                        className="h-10 font-mono tracking-wider"
                        autoFocus
                    />
                ) : (
                    <PinInput
                        ref={field}
                        id={id}
                        value={code}
                        onChange={change}
                        onComplete={check}
                        disabled={busy}
                        invalid={Boolean(error)}
                        describedBy={hintId}
                        autoFocus={autoFocus}
                    />
                )}
                {error
                    ? <FieldError id={hintId}>{error}</FieldError>
                    : <FieldDescription id={hintId}>{recovery ? RECOVERY_HINT : hint}</FieldDescription>}
            </Field>
            <div className="flex flex-wrap items-center justify-between gap-3">
                {allowRecovery
                    ? <Button type="button" variant="link" className="h-auto px-0" onClick={toggle}>{recovery ? "Use the app code" : "Use a recovery code"}</Button>
                    : <span />}
                <div className="flex gap-2">
                    {onCancel && <Button type="button" variant="outline" onClick={onCancel}>Cancel</Button>}
                    <Button type="submit" disabled={busy || code.trim().length < 6}>{busy ? "Checking…" : submitLabel}</Button>
                </div>
            </div>
        </form>
    );
}
