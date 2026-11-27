'use client';

import { useEffect, useRef, useState } from "react";

import SearchInput from "@/components/ui/searchInput";

/** Case-insensitive match of a query against a row's text fields. */
export const matches = (query, ...fields) => {
    const needle = query.trim().toLowerCase();
    return !needle || fields.some((field) => String(field ?? "").toLowerCase().includes(needle));
};

/**
 * A search field above a list, with how many rows it shows (announced politely). With `delay` the
 * field types freely and `onChange` runs once typing pauses, as the Users search does for the URL.
 * `children` (filter selects) sit next to the field; without `total` the count is left out.
 */
export default function ListSearch({ value, onChange, label, shown, total, noun = "rows", delay = 0, placeholder, className, children }) {
    const [draft, setDraft] = useState(value);
    const sent = useRef(value);

    // A value changed from outside (a tab switch clearing the search) replaces what was typed.
    useEffect(() => {
        if (value !== sent.current) { sent.current = value; setDraft(value); }
    }, [value]);

    useEffect(() => {
        if (draft === sent.current) return undefined;
        const timer = setTimeout(() => { sent.current = draft; onChange(draft); }, delay);
        return () => clearTimeout(timer);
    }, [draft, delay, onChange]);

    return (
        <div className={`mb-3 flex flex-wrap items-center gap-x-3 gap-y-1.5${className ? ` ${className}` : ""}`}>
            <SearchInput className="w-full max-w-sm" value={draft} onChange={(event) => setDraft(event.target.value)} onClear={() => setDraft("")} label={label} placeholder={placeholder} maxLength={100} />
            {children}
            {total != null && (
                <p className="text-sm text-muted-foreground" aria-live="polite">
                    {value.trim() || shown !== total ? `${shown} of ${total} ${noun}` : `${total} ${noun}`}
                </p>
            )}
        </div>
    );
}
