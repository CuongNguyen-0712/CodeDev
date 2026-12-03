import { Skeleton } from "@/components/shadcn/skeleton";
import { cn } from "@/lib/utils";

/**
 * Loading shapes for admin screens: they keep the frame the data will land in (a bordered card with
 * a header row and rows), so nothing jumps when it arrives. Announced once as "Loading".
 */
export function TableSkeleton({ rows = 6, columns = 4, label = "Loading", className, bare = false, decorative = false }) {
    const cell = (index, header) => (
        <Skeleton
            key={index}
            className={cn(
                header ? "h-3" : "h-3.5",
                index === 0 ? (header ? "w-24" : "w-full max-w-sm") : index === columns - 1 ? "ml-auto w-16" : "w-20",
                // Same breakpoints as the real tables: the middle columns drop on a phone.
                index > 0 && index < columns - 1 && "@max-2xl:hidden",
            )}
        />
    );
    return (
        <div {...(decorative ? { "aria-hidden": "true" } : { role: "status", "aria-label": label })} className={cn(!bare && "overflow-hidden rounded-lg border border-border bg-card shadow-sm dark:shadow-none", className)}>
            <div className="flex h-10 items-center gap-6 border-b border-border bg-muted px-4">
                {Array.from({ length: columns }, (_, index) => (index === 0 ? <span key={index} className="min-w-0 flex-1">{cell(index, true)}</span> : cell(index, true)))}
            </div>
            <ul className="divide-y divide-border">
                {Array.from({ length: rows }, (_, row) => (
                    <li key={row} className="flex items-center gap-6 px-4 py-3">
                        {Array.from({ length: columns }, (_, index) => (index === 0
                            ? <span key={index} className="min-w-0 flex-1 space-y-1.5"><Skeleton className="h-3.5" style={{ width: `${75 - (row % 3) * 12}%` }} /><Skeleton className="h-3 w-1/4 @2xl:hidden" /></span>
                            : cell(index, false)))}
                    </li>
                ))}
            </ul>
            {!decorative && <span className="sr-only">{label}</span>}
        </div>
    );
}

/** A settings card: title, description, then label/value rows, as `SettingsPanel` draws them. */
export function SettingsPanelSkeleton({ rows = 3, label = "Loading settings" }) {
    return (
        <div role="status" aria-label={label} className="overflow-hidden rounded-lg border border-border bg-card shadow-sm dark:shadow-none">
            <div className="space-y-2 border-b border-border px-4 py-3">
                <Skeleton className="h-5 w-32" />
                <Skeleton className="h-4 w-72 max-w-full" />
            </div>
            <div className="divide-y divide-border">
                {Array.from({ length: rows }, (_, index) => (
                    <div key={index} className="flex items-center justify-between gap-4 px-4 py-3">
                        <Skeleton className="h-4 w-28" />
                        <Skeleton className="h-4 w-40" />
                    </div>
                ))}
            </div>
            <div className="border-t border-border px-4 py-3"><Skeleton className="h-4 w-64 max-w-full" /></div>
            <span className="sr-only">{label}</span>
        </div>
    );
}

/** The title row: a title bar and the finding line under it. */
export function HeaderSkeleton({ withAction = false }) {
    return (
        <div className="mb-6 flex items-start justify-between gap-6" aria-hidden="true">
            <div className="space-y-2.5">
                <Skeleton className="h-7 w-40" />
                <Skeleton className="h-4 w-64 max-w-[60vw]" />
            </div>
            {withAction && <Skeleton className="h-8 w-24" />}
        </div>
    );
}

/** A strip of figures in one divided card, as the overview and system screens draw them. */
export function StripSkeleton({ cells = 4 }) {
    return (
        <div className="grid grid-cols-2 overflow-hidden rounded-lg border border-border bg-card shadow-sm dark:shadow-none @3xl:grid-cols-4" aria-hidden="true">
            {Array.from({ length: cells }, (_, index) => (
                <div key={index} className={cn("space-y-2 px-4 py-3.5", index % 2 === 1 && "border-l border-border", index > 1 && "border-t border-border @3xl:border-t-0", index === 2 && "@3xl:border-l")}>
                    <Skeleton className="h-3 w-24" />
                    <Skeleton className="h-6 w-12" />
                </div>
            ))}
        </div>
    );
}

/** What a screen shows while its server part loads: title row, a strip of figures and a table. */
export default function AdminPageSkeleton() {
    return (
        <div className="space-y-4">
            <HeaderSkeleton withAction />
            <StripSkeleton />
            <TableSkeleton rows={5} label="Loading this screen" />
        </div>
    );
}

/** A detail screen while it loads: title row, a facts card (2 x `facts / 2` cells), the tab row and a table. */
export function DetailPageSkeleton({ label, facts = 8, tabs = 4, rows = 5, aside = false }) {
    return (
        <div role="status" aria-label={label} className="space-y-4">
            <h1 className="sr-only">{label}</h1>
            <div className="mb-6 flex items-start justify-between gap-6" aria-hidden="true">
                <div className="space-y-2.5">
                    <Skeleton className="h-8 w-56 max-w-[70vw]" />
                    <Skeleton className="h-4 w-72 max-w-[60vw]" />
                </div>
                <Skeleton className="h-9 w-28" />
            </div>
            {facts > 0 && (
                <div className="grid grid-cols-2 overflow-hidden rounded-lg border border-border bg-card shadow-sm @xl:grid-cols-4 dark:shadow-none" aria-hidden="true">
                    {Array.from({ length: facts }, (_, index) => (
                        <div key={index} className={cn("space-y-2 border-border p-4", index % 2 === 1 && "border-l", index > 1 && "border-t @xl:border-t-0", index > 3 && "@xl:border-t", index % 4 !== 0 && "@xl:border-l")}>
                            <Skeleton className="h-3.5 w-20" />
                            <Skeleton className="h-4 w-28" />
                        </div>
                    ))}
                </div>
            )}
            <div className="flex gap-1 border-b border-border" aria-hidden="true">
                {Array.from({ length: tabs }, (_, index) => <Skeleton key={index} className="mx-3 my-3 h-4 w-16" />)}
            </div>
            <div className={cn("grid gap-4", aside && "@3xl:grid-cols-[minmax(0,1fr)_20rem]")}>
                <TableSkeleton decorative rows={rows} columns={4} label={label} />
                {aside && <div className="hidden space-y-4 @3xl:block"><Skeleton className="h-40 w-full rounded-lg" /><Skeleton className="h-32 w-full rounded-lg" /></div>}
            </div>
            <span className="sr-only">{label}</span>
        </div>
    );
}
