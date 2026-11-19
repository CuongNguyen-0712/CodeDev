import { useLocale, useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";

import { formatRelative } from "@/lib/format";
import { previewLabel } from "@/lib/chat/previewLabel";
import { cn } from "@/lib/utils";

import TeamAvatar from "@/components/chat/teamAvatar";
import UserAvatar from "@/components/chat/userAvatar";
import { Badge } from "@/components/shadcn/badge";
import { Skeleton } from "@/components/shadcn/skeleton";

export function ConversationRow({ item, active = false }) {
    const t = useTranslations("chat");
    const locale = useLocale();
    const title = item.title || t("row.conversation");
    const team = item.kind === "team";
    // Unread is told by ink (foreground vs muted) and the dot, never by a background tint alone.
    const ink = item.unread ? "text-foreground" : "text-muted-foreground";

    return (
        <Link
            href={`/messages/${item.id}`}
            aria-current={active ? "page" : undefined}
            className={cn(
                "flex min-w-0 items-start gap-3 px-4 py-4 outline-none transition-colors hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                active && "bg-muted/50"
            )}
        >
            {team ? <TeamAvatar /> : <UserAvatar name={title} image={item.image} />}
            <div className="min-w-0 flex-1 space-y-0.5">
                <p className={cn("flex min-w-0 items-center gap-2 text-sm", item.unread ? "font-semibold" : "font-medium", ink)}>
                    <span className="truncate">{title}</span>
                    {team && <Badge variant="secondary" className="shrink-0">{t("teamBadge")}</Badge>}
                </p>
                <p className={cn("line-clamp-2 text-xs", ink)}>{previewLabel(item.lastMessage?.preview, t) || t("row.noMessages")}</p>
                {item.lastMessageAt && (
                    <p className="text-xs text-muted-foreground">
                        <time dateTime={item.lastMessageAt}>{formatRelative(item.lastMessageAt, locale)}</time>
                    </p>
                )}
            </div>
            {item.unread && (
                <span className="mt-1.5 size-2 shrink-0 rounded-full bg-primary-ink">
                    <span className="sr-only">{t("row.unread")}</span>
                </span>
            )}
        </Link>
    );
}

export function ConversationSkeleton({ rows = 5 }) {
    return Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-start gap-3 px-4 py-4" aria-hidden="true">
            <Skeleton className="size-9 rounded-full" />
            <div className="flex-1 space-y-2">
                <Skeleton className="h-3.5 w-1/2" />
                <Skeleton className="h-3 w-5/6" />
            </div>
        </div>
    ));
}
