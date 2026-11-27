'use client';

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";

import { useApp } from "@/contexts/appContext";
import { useAdmin } from "@/components/admin/adminContext";
import { adminQueries } from "@/queries/premium.query";
import { newIdempotencyKey, useAdminAdjustExperience, useAdminAdjustPoints } from "@/mutations/premium.mutation";

import { ConfirmDialog } from "@/components/admin/confirmDialog";
import { Button } from "@/components/shadcn/button";
import { Input } from "@/components/shadcn/input";
import SearchInput from "@/components/ui/searchInput";
import { Label } from "@/components/shadcn/label";
import { Skeleton } from "@/components/shadcn/skeleton";
import { formatNumber } from "@/components/admin/ui/format";

import { LuCheck } from "react-icons/lu";
import { cn } from "@/lib/utils";

function Initial({ name, className }) {
    return (
        <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-full bg-primary-soft text-sm font-semibold text-primary-ink uppercase", className)} aria-hidden="true">
            {(name || "?").trim().slice(0, 1)}
        </span>
    );
}

const levelAndPoints = (user) => `Lv ${formatNumber(user.level || 1)} · ${formatNumber(user.points)} pts`;

/** The user picker: one card with the search field and the matches as rows, the picked one tinted. */
function UserPicker({ query, onQuery, users, selected, onSelect }) {
    const term = query.trim();
    const results = users.data || [];
    return (
        <section className="overflow-hidden rounded-lg border border-border bg-card" aria-labelledby="user-search-heading">
            <div className="space-y-2 border-b border-border p-3">
                <h2 id="user-search-heading" className="text-sm font-semibold">Find a user</h2>
                <Label htmlFor="admin-user-search" className="sr-only">Username, email or user id</Label>
                <SearchInput
                    id="admin-user-search"
                    placeholder="Username, email or user id"
                    value={query}
                    onChange={(event) => onQuery(event.target.value)}
                    onClear={() => onQuery("")}
                    spellCheck={false}
                />
            </div>
            <div aria-live="polite" aria-busy={users.isFetching}>
                {term.length < 2 ? (
                    <p className="px-3 py-4 text-sm text-muted-foreground">Type at least 2 characters of a username or email, or paste a user id.</p>
                ) : users.isPending || (users.isFetching && results.length === 0) ? (
                    <div className="space-y-2 p-3">{[0, 1, 2].map((key) => <Skeleton key={key} className="h-10 w-full" />)}</div>
                ) : users.isError ? (
                    <p className="px-3 py-4 text-sm">Search failed. <button type="button" className="font-medium text-primary-ink hover:underline" onClick={() => users.refetch()}>Retry</button></p>
                ) : results.length === 0 ? (
                    <p className="px-3 py-4 text-sm text-muted-foreground">No user matches “{term}”.</p>
                ) : (
                    <ul className="max-h-[26rem] list-none divide-y divide-border overflow-y-auto" aria-label="Matching users">
                        {results.map((user) => {
                            const picked = selected?.id === user.id;
                            return (
                                <li key={user.id}>
                                    <button
                                        type="button"
                                        onClick={() => onSelect(user)}
                                        aria-pressed={picked}
                                        className={cn(
                                            "flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors focus-visible:bg-muted focus-visible:outline-none",
                                            picked ? "bg-primary-soft" : "hover:bg-muted"
                                        )}
                                    >
                                        <Initial name={user.username} />
                                        <span className="min-w-0 flex-1">
                                            <span className="block truncate text-sm font-medium">{user.username}</span>
                                            <span className="block truncate text-xs text-muted-foreground">{user.email || user.id}</span>
                                            <span className="block text-xs text-muted-foreground tabular-nums">{levelAndPoints(user)}</span>
                                        </span>
                                        {picked && <LuCheck aria-hidden="true" className="size-4 shrink-0 text-primary-ink" />}
                                    </button>
                                </li>
                            );
                        })}
                    </ul>
                )}
            </div>
            {results.length >= 20 && <p className="border-t border-border px-3 py-2 text-xs text-muted-foreground">Showing the first 20. Type more to narrow it down.</p>}
        </section>
    );
}

export default function AccessAdmin() {
    const { can } = useAdmin();
    const [query, setQuery] = useState("");
    const [picked, setSelected] = useState(null);
    const users = useQuery(adminQueries.users(query));
    // /admin/access?user=<publicId> (from Enrollments or a user page) opens that user; the user lookup also matches a public id.
    const preset = useSearchParams().get("user")?.slice(0, 64) || "";
    const preselected = useQuery(adminQueries.users(preset)).data?.find((user) => user.id === preset);
    const selected = picked ?? preselected ?? null;

    return (
        <div className="grid grid-cols-1 items-start gap-6 @3xl:grid-cols-[20rem_minmax(0,1fr)]">
            <UserPicker query={query} onQuery={setQuery} users={users} selected={selected} onSelect={setSelected} />

            {selected ? (
                <div className="min-w-0 space-y-6">
                    <header className="flex min-w-0 items-center gap-3 rounded-lg border border-border bg-card p-4">
                        <Initial name={selected.username} className="size-10 text-base" />
                        <div className="min-w-0 flex-1">
                            <h2 className="truncate text-lg font-semibold">{selected.username}</h2>
                            <p className="truncate text-sm text-muted-foreground">{selected.email || "No email shown"} · <span className="font-mono text-xs">{selected.id}</span></p>
                        </div>
                        <p className="shrink-0 text-sm text-muted-foreground tabular-nums max-sm:hidden">{levelAndPoints(selected)}</p>
                    </header>
                    {can("points.adjust") && <AdjustBalance key={selected.id} kind="points" user={selected} onAdjusted={(points) => setSelected({ ...selected, points })} />}
                    {can("points.adjust") && <AdjustBalance key={`x-${selected.id}`} kind="exp" user={selected} onAdjusted={(exp) => setSelected({ ...selected, exp })} />}
                    {can("user.read") && (
                        <p className="text-sm text-muted-foreground">
                            Course access moved to{" "}
                            <Link href={`/admin/enrollments?user=${encodeURIComponent(selected.id)}`} className="font-medium text-primary-ink hover:underline">Enrollments</Link>.
                        </p>
                    )}
                </div>
            ) : (
                <p className="rounded-lg border border-dashed border-border px-5 py-10 text-center text-sm text-muted-foreground">
                    Pick a user to adjust their points and EXP.
                </p>
            )}
        </div>
    );
}

// Points can never go below 0 (the adjustment is refused); EXP is floored at 0 (and the level recomputed).
const BALANCE_KINDS = {
    points: { title: "Points", noun: "points", unit: "pts", field: "points", resultField: "balanceAfter", floors: false },
    exp: { title: "Experience (EXP)", noun: "EXP", unit: "EXP", field: "exp", resultField: "expAfter", floors: true },
};

export function AdjustBalance({ kind, user, onAdjusted }) {
    const config = BALANCE_KINDS[kind];
    const { showAlert } = useApp();
    const adjustPoints = useAdminAdjustPoints();
    const adjustExperience = useAdminAdjustExperience();
    const adjust = kind === "exp" ? adjustExperience : adjustPoints;
    const [amount, setAmount] = useState("");
    const [confirming, setConfirming] = useState(false);
    // One key per form submission intent: a double click or a retry is applied once.
    const [idempotencyKey, setIdempotencyKey] = useState(newIdempotencyKey);

    const current = Number(user[config.field]) || 0;
    const value = Number.parseInt(amount, 10);
    const valid = Number.isInteger(value) && value !== 0;
    const rawAfter = Number.isInteger(value) ? current + value : null;
    const after = rawAfter !== null && config.floors ? Math.max(0, rawAfter) : rawAfter;
    const blocked = !config.floors && after !== null && after < 0;
    const id = `adjust-${kind}`;

    const submit = (event) => {
        event.preventDefault();
        if (valid && !blocked) setConfirming(true);
    };

    const apply = (reason) => {
        adjust.mutate(
            { userId: user.id, amount: value, reason, idempotencyKey },
            {
                onSuccess: (result) => {
                    const next = result[config.resultField];
                    showAlert(200, result.replayed ? "Already applied" : `${config.title} is now ${next} ${config.unit}${kind === "exp" ? ` (level ${result.level})` : ""}`);
                    onAdjusted(next);
                    setAmount("");
                    setIdempotencyKey(newIdempotencyKey());
                },
                onError: (error) => showAlert(error?.status || 500, error?.message || "Adjustment failed"),
            }
        );
    };

    return (
        <section className="space-y-3 rounded-lg border border-border p-4" aria-labelledby={`${id}-heading`}>
            <h3 id={`${id}-heading`} className="text-sm font-semibold">{config.title}</h3>
            <p className="text-sm">Current: <span className="font-medium tabular-nums">{current.toLocaleString()} {config.unit}</span></p>
            <form onSubmit={submit} className="space-y-3">
                <div className="space-y-1.5">
                    <Label htmlFor={`${id}-amount`}>Amount (negative to deduct)</Label>
                    <Input id={`${id}-amount`} inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d-]/g, ""))} className="w-40" />
                    {after !== null && (
                        <p className={blocked ? "text-sm text-destructive" : "text-sm text-muted-foreground"}>
                            After: {after.toLocaleString()} {config.unit}
                            {blocked ? " (not allowed: balances never go below 0)" : ""}
                            {config.floors && rawAfter < 0 ? " (EXP never goes below 0)" : ""}
                        </p>
                    )}
                </div>
                <Button type="submit" disabled={!valid || adjust.isPending || blocked}>
                    {adjust.isPending ? "Applying..." : "Apply adjustment"}
                </Button>
            </form>
            <ConfirmDialog
                open={confirming}
                onOpenChange={setConfirming}
                title={`Adjust ${config.noun}?`}
                description={`${user.username}: ${current.toLocaleString()} → ${after?.toLocaleString()} ${config.unit} (${value > 0 ? "+" : ""}${value}).${config.floors && rawAfter < 0 ? ` ${config.unit} never goes below 0.` : ""}`}
                confirmLabel="Apply adjustment"
                destructive={value < 0}
                reasonLabel="Reason"
                onConfirm={apply}
            />
        </section>
    );
}
