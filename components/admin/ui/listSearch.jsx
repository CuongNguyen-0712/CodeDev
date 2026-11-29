'use client';

import { useEffect, useRef, useState } from "react";

import SearchInput from "@/components/ui/searchInput";

/** Case-insensitive match of a query against a row's text fields. */
export const matches = (query, ...fields) => {
    const needle = query.trim().toLowerCase();
    return !needle || fields.some((field) => String(field ?? "").toLowerCase().includes(needle));
};

export const trim = (text) => text.trim();
const identity = (text) => text;

/**
 * A search field above a list, with how many rows it shows (announced politely). With `delay` the
 * field types freely and `onChange` runs once typing pauses, as the Users search does for the URL.
 * `children` (filter selects) sit next to the field; without `total` the count is left out.
 * `normalize` (trim, lower-case) shapes what `onChange` gets, never what is shown in the box.
 * `className` replaces the wrapper's bottom margin (`mb-3`, the gap above the list); pass `className=""`
 * inside a `Toolbar`, which owns that gap. `inputClassName` sets the field's width.
 */
export default function ListSearch({ value, onChange, label, shown, total, noun = "rows", delay = 0, placeholder, maxLength = 100, normalize = identity, className, inputClassName = "w-full max-w-sm", children }) {
    const [draft, setDraft] = useState(value);
    const sent = useRef(value);

    // A value changed from outside (a tab switch, Back) replaces what was typed; our own emit
    // coming back as the URL value does not, so "john " keeps its space.
    useEffect(() => {
        if (value !== sent.current) { sent.current = value; setDraft((typed) => (normalize(typed) === value ? typed : value)); }
    }, [value, normalize]);

    useEffect(() => {
        const next = normalize(draft);
        if (next === sent.current) return undefined;
        const timer = setTimeout(() => { sent.current = next; onChange(next); }, delay);
        return () => clearTimeout(timer);
    }, [draft, delay, onChange, normalize]);

    return (
        <div className={`flex flex-wrap items-center gap-x-3 gap-y-1.5 ${className ?? "mb-3"}`}>
            <SearchInput className={inputClassName} value={draft} onChange={(event) => setDraft(event.target.value)} onClear={() => setDraft("")} label={label} placeholder={placeholder} maxLength={maxLength} />
            {children}
            {total != null && (
                <p className="text-sm text-muted-foreground" aria-live="polite">
                    {value.trim() || shown !== total ? `${shown} of ${total} ${noun}` : `${total} ${noun}`}
                </p>
            )}
        </div>
    );
}
