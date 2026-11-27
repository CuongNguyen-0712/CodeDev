import { LuX } from "react-icons/lu";

/** A removable "Scoped to <name>" chip for a list narrowed by an id in the URL (`?user=`, `?challenge=`). */
export function ScopeChip({ label, onClear }) {
    return (
        <span className="inline-flex max-w-full items-center gap-1 rounded-full border border-border bg-card py-1 pl-3 pr-1 text-sm">
            <span className="truncate">Scoped to {label}</span>
            <button type="button" onClick={onClear} aria-label={`Remove filter: ${label}`} className="rounded-full p-1 text-muted-foreground hover:bg-muted hover:text-foreground"><LuX className="size-3.5" aria-hidden="true" /></button>
        </span>
    );
}
