import { cn } from "@/lib/utils";

/**
 * A titled card. `bare` drops the body padding so a table can sit flush, and the body follows the card's radius;
 * `busy` marks it as refreshing. The footer is pinned to the bottom of a stretched card.
 */
export default function Panel({ title, label, description, badge, action, footer, bare = false, busy = false, className, children }) {
    const hasHeader = title || badge || action;
    return (
        <section className={cn("flex flex-col rounded-lg border border-border bg-card shadow-sm dark:shadow-none", className)} aria-label={label ?? title} aria-busy={busy || undefined}>
            {hasHeader && (
                <header className={cn("flex items-center justify-between gap-3 px-4 py-3", "border-b border-border")}>
                    <div className="min-w-0">
                        <div className="flex min-w-0 items-center gap-2">{title && <h2 className="text-base font-semibold">{title}</h2>}{badge}</div>
                        {description && <p className="text-sm text-muted-foreground">{description}</p>}
                    </div>
                    {action}
                </header>
            )}
            <div className={cn("flex-1", bare ? cn(!hasHeader && !footer && "rounded-[inherit]", hasHeader && !footer && "rounded-b-[inherit]", !hasHeader && footer && "rounded-t-[inherit]") : "p-4")}>{children}</div>
            {footer && <div className="border-t border-border px-4 py-3 text-sm">{footer}</div>}
        </section>
    );
}
