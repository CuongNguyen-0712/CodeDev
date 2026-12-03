import { Skeleton } from "@/components/shadcn/skeleton";

/**
 * Screen title row (docs/admin-panel-plan.md 5.2): a noun as the h1, one grey line with the
 * finding of the data (never a description of the interface), at most one primary action.
 */
export default function PageHeader({ title, description, actions, children }) {
    return (
        <header className="mb-6 flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
            <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                    <h1 className="min-w-0 text-2xl font-semibold tracking-tight break-words">{title}</h1>
                    {children}
                </div>
                {description && <p className="text-sm text-muted-foreground">{description}</p>}
            </div>
            {actions && <div className="flex max-w-full flex-wrap items-center gap-2">{actions}</div>}
        </header>
    );
}

/** The title row while a detail screen loads: same height as PageHeader, so the page does not jump. */
export function PageHeaderSkeleton({ label }) {
    return (
        <header className="mb-6 space-y-2">
            <h1 className="sr-only">{label}</h1>
            <Skeleton aria-hidden="true" className="h-8 w-48 max-w-full" />
            <Skeleton aria-hidden="true" className="h-4 w-72 max-w-full" />
        </header>
    );
}
