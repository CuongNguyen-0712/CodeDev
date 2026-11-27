'use client';

import { useState } from "react";

import { useApp } from "@/contexts/appContext";
import { ConfirmDialog } from "@/components/admin/confirmDialog";
import { Button } from "@/components/shadcn/button";
import { Checkbox } from "@/components/shadcn/checkbox";

const EMPTY = new Set();
export const MAX_BATCH = 50;   // the bulk routes reject more

/**
 * Selected ids of one list. Cleared when `resetKey` (tab / filters) changes, and only ids still in
 * `listed` count (a refetch can drop a row), so the bar never acts on rows the admin cannot see.
 */
export function useSelection(resetKey, listed) {
    const [state, setState] = useState({ key: resetKey, ids: EMPTY });
    // Reset during render when the key changes, so coming back to an earlier tab starts empty.
    if (state.key !== resetKey) setState({ key: resetKey, ids: EMPTY });
    const shown = new Set(listed);
    const selected = state.key === resetKey ? new Set([...state.ids].filter((id) => shown.has(id))) : EMPTY;
    const full = selected.size >= MAX_BATCH;
    const set = (ids) => setState({ key: resetKey, ids: new Set(ids) });
    const toggle = (id) => {
        const next = new Set(selected);
        if (next.has(id)) next.delete(id); else if (next.size < MAX_BATCH) next.add(id);
        set(next);
    };
    return {
        selected, full, toggle, set,
        clear: () => set([]),
        // Disabled only for rows that would go past the limit.
        blocked: (id) => full && !selected.has(id),
    };
}

export function RowCheckbox({ selection, id, title }) {
    return <Checkbox checked={selection.selected.has(id)} disabled={selection.blocked(id)} onCheckedChange={() => selection.toggle(id)} aria-label={`Select ${title}`} />;
}

export function SelectAll({ selection, ids }) {
    const page = ids.slice(0, MAX_BATCH);
    const all = page.length > 0 && page.every((id) => selection.selected.has(id));
    return (
        <label className="flex items-center gap-2 border-b border-border px-4 py-2 text-sm text-muted-foreground">
            <Checkbox checked={all} onCheckedChange={() => selection.set(all ? [] : page)} aria-label="Select all on this page" />
            Select all on this page{ids.length > MAX_BATCH && ` (first ${MAX_BATCH})`}
        </label>
    );
}

/**
 * Sticky bar for a selection. `actions`: [{ key, label, title, description, reason?, destructive? }];
 * `run(action, ids, reason)` resolves to { results: [{ id, result }] }. Failed ids stay selected.
 */
export default function BatchBar({ selection, actions, run }) {
    const { showAlert } = useApp();
    const [pending, setPending] = useState(null);
    const [busy, setBusy] = useState(false);
    const ids = [...selection.selected];
    if (ids.length === 0) return null;

    const go = async (action, reason) => {
        if (busy) return;
        setBusy(true);
        try {
            const { results } = (await run(action.key, ids, reason)) || {};
            if (!Array.isArray(results)) { showAlert(500, "The server answered without a result; check the list before retrying"); return; }
            const count = (kind) => results.filter((item) => item.result === kind).length;
            const failed = results.filter((item) => item.result === "failed").map((item) => item.id);
            showAlert(failed.length ? 409 : 200, `${count("ok")} done, ${count("skipped")} skipped, ${failed.length} failed`);
            selection.set(failed);
        } catch (error) {
            showAlert(error?.status || 500, error?.message || "The batch was not applied");
        } finally {
            setBusy(false);
        }
    };

    return (
        <>
            {/* Phones: the admin bottom bar is fixed under the content, so sit above it. */}
            <div role="region" aria-label="Selection" className="sticky bottom-4 max-md:bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-10 mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-border bg-card px-4 py-2 shadow-md">
                <span className="text-sm font-medium" aria-live="polite">{ids.length} selected</span>
                {selection.full && <span className="text-xs text-muted-foreground">Up to {MAX_BATCH} at a time.</span>}
                <span className="ml-auto flex flex-wrap items-center gap-2">
                    {actions.map((action) => (
                        <Button key={action.key} size="sm" variant={action.destructive ? "destructive" : "default"} disabled={busy} onClick={() => setPending(action)}>{action.label}</Button>
                    ))}
                    <Button size="sm" variant="ghost" disabled={busy} onClick={selection.clear}>Clear</Button>
                </span>
            </div>
            <ConfirmDialog
                open={Boolean(pending)}
                onOpenChange={(open) => !open && setPending(null)}
                title={pending ? `${pending.title || pending.label} ${ids.length} selected?` : ""}
                description={pending?.description}
                confirmLabel={pending?.label}
                destructive={Boolean(pending?.destructive)}
                reasonLabel={pending?.reason ? "Reason" : undefined}
                onConfirm={(reason) => go(pending, reason)}
            />
        </>
    );
}
