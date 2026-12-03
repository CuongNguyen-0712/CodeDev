'use client';

import { useState } from "react";

import { cn } from "@/lib/utils";

/** The digits of `text`, cut to `length`: "123 456" and "123-456" both give "123456". */
export function digitsOnly(text, length) {
    return String(text ?? "").replace(/\D/g, "").slice(0, length);
}

/**
 * A one-time code drawn as `length` slots. One real input lies transparently on top, so paste,
 * one-time-code autofill, IME and screen readers work as for a plain text field.
 * `onComplete` fires when the last digit lands, never while `disabled` (a request is pending).
 * `disabled` keeps the field focusable (read-only) so the caret and focus survive a check.
 */
export default function PinInput({ id, value, onChange, onComplete, length = 6, disabled = false, invalid = false, describedBy, autoFocus, ref }) {
    const [focused, setFocused] = useState(false);
    const active = Math.min(value.length, length - 1);
    const half = Math.ceil(length / 2);

    const change = (event) => {
        const digits = digitsOnly(event.target.value, Infinity);
        // More digits than slots: a key or a paste went into a full field (a rejected code, caret
        // collapsed by a tap). Keep what was added, so the field starts over instead of going dead.
        const added = digits.startsWith(value) ? digits.slice(value.length) : digits.endsWith(value) ? digits.slice(0, digits.length - value.length) : digits;
        const next = digits.length <= length ? digits : value ? added.slice(-length) : digits.slice(0, length);
        onChange(next);
        if (!disabled && next.length === length && next !== value) onComplete?.(next);
    };

    const slot = (index) => {
        const current = focused && index === active;
        return (
            <span
                key={index}
                className={cn(
                    "relative grid size-11 place-items-center rounded-md border border-input bg-background font-mono text-lg font-medium tabular-nums shadow-xs transition-[border-color,box-shadow] sm:size-12 dark:bg-input/30",
                    current && "border-ring ring-[3px] ring-ring/50",
                    invalid && "border-destructive",
                    invalid && current && "ring-destructive/20 dark:ring-destructive/40",
                )}
            >
                {value[index] ?? ""}
                {current && !value[index] && <span className="h-5 w-px bg-foreground motion-safe:animate-pulse" />}
            </span>
        );
    };

    return (
        <div className="relative w-fit">
            <div aria-hidden="true" className="flex items-center gap-2 sm:gap-2.5">
                <div className="flex gap-1.5 sm:gap-2">{Array.from({ length: half }, (_, index) => slot(index))}</div>
                <span className="h-px w-2 bg-border" />
                <div className="flex gap-1.5 sm:gap-2">{Array.from({ length: length - half }, (_, index) => slot(half + index))}</div>
            </div>
            <input
                ref={ref}
                id={id}
                value={value}
                onChange={change}
                onFocus={() => setFocused(true)}
                onBlur={() => setFocused(false)}
                inputMode="numeric"
                pattern="[0-9]*"
                autoComplete="one-time-code"
                // No maxLength: browsers cut a paste to it before onChange, so "123-456" would lose a digit.
                readOnly={disabled}
                aria-disabled={disabled || undefined}
                aria-invalid={invalid || undefined}
                aria-describedby={describedBy}
                autoFocus={autoFocus}
                spellCheck={false}
                className="absolute inset-0 size-full cursor-text bg-transparent font-mono text-transparent caret-transparent outline-none selection:bg-transparent"
            />
        </div>
    );
}
