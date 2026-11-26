'use client';
import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import { useTranslations } from "next-intl";

import { LuSearch, LuX } from "react-icons/lu";

import {
    InputGroup,
    InputGroupAddon,
    InputGroupButton,
    InputGroupInput,
} from "@/components/shadcn/input-group";

// The one search box: magnifier, a single app-drawn clear (the native one is hidden in globals.css),
// Esc clears. `children` are extra inline-end controls (spinner, filter button). Leave `label` out when a
// <label htmlFor> already names the input, so the name is not given twice.
export default function SearchInput({
    value,
    onChange,
    onClear,
    label,
    placeholder,
    className,
    children,
    ref,
    readOnly,
    disabled,
    autoComplete = "off",
    onKeyDown,
    ...inputProps
}) {
    const t = useTranslations("shell.search");
    const inputRef = useRef(null);
    const clearable = typeof onClear === "function" && Boolean(value) && !readOnly && !disabled;

    // Stable, so a parent's callback ref is not re-called with null + node on every render.
    const setRef = useCallback((node) => {
        inputRef.current = node;
        if (typeof ref === "function") ref(node);
        else if (ref) ref.current = node;
    }, [ref]);

    const clear = () => {
        onClear();
        inputRef.current?.focus();
    };

    const latest = useRef(null);
    useLayoutEffect(() => {
        latest.current = clearable ? clear : null;
    });

    // Radix overlays catch Esc on `document` in the capture phase, before React's onKeyDown; a capture
    // listener on `window` runs first. Esc is swallowed only when it clears, so an empty box still closes a dialog.
    useEffect(() => {
        const onEscape = (event) => {
            if (event.key !== "Escape" || event.target !== inputRef.current || !latest.current) return;
            event.preventDefault();
            event.stopPropagation();
            latest.current();
        };
        window.addEventListener("keydown", onEscape, { capture: true });
        return () => window.removeEventListener("keydown", onEscape, { capture: true });
    }, []);

    return (
        <InputGroup className={className} data-disabled={disabled ? true : undefined}>
            <InputGroupAddon aria-hidden="true">
                <LuSearch />
            </InputGroupAddon>
            <InputGroupInput
                ref={setRef}
                type="search"
                value={value}
                onChange={onChange}
                onKeyDown={onKeyDown}
                aria-label={label}
                placeholder={placeholder ?? label}
                autoComplete={autoComplete}
                readOnly={readOnly}
                disabled={disabled}
                {...inputProps}
            />
            {(clearable || children) && (
                <InputGroupAddon align="inline-end">
                    {clearable && (
                        <InputGroupButton size="icon-xs" className="rounded-full" onClick={clear} aria-label={t("clearSearch")}>
                            <LuX aria-hidden="true" />
                        </InputGroupButton>
                    )}
                    {children}
                </InputGroupAddon>
            )}
        </InputGroup>
    );
}
