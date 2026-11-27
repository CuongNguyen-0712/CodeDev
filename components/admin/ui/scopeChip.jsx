import { LuX } from "react-icons/lu";

/** A removable "Scoped to <name>" chip for a list narrowed by an id in the URL (`?user=`, `?challenge=`). */
export function ScopeChip({ kind, label, onClear }) {
    const name = kind ? `${kind}: ${label}` : label;
    return (
        <span className="inline-flex max-w-full items-center gap-1 rounded-full border border-border bg-card py-1 pl-3 pr-1 text-sm">
            <span className="truncate">Scoped to {name}</span>
            <button type="button" onClick={onClear} aria-label={`Remove filter ${name}`} className="rounded-full p-1 text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"><LuX className="size-3.5" aria-hidden="true" /></button>
        </span>
    );
}
