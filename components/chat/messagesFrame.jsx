'use client'

import { Suspense } from "react";
import { useTranslations } from "next-intl";
import { useSelectedLayoutSegment } from "next/navigation";
import { useVisualViewportHeight } from "@/hooks/useVisualViewportHeight";

import { CHAT_COLUMN, CHAT_GRID_HEIGHT, CHAT_LAYOUT_HEIGHT, CHAT_LAYOUT_PADDING } from "@/components/chat/chatHeight";
import Inbox, { InboxSkeleton } from "@/components/chat/inbox";
import { cn } from "@/lib/utils";

// The two-column frame of the messages layout; it reads the open segment (null on /messages), so pages stay
// plain content. Below 768px one column shows: the inbox on /messages, the pane on /messages/[id].
// Pure CSS (`md:`), so nothing flashes on load. Height: components/chat/chatHeight.js.
export default function MessagesFrame({ children }) {
    const t = useTranslations("chat.page");
    useVisualViewportHeight();
    const segment = useSelectedLayoutSegment();
    const open = segment !== null;

    return (
        <div className={cn("mx-auto flex w-full max-w-6xl flex-col gap-6", CHAT_LAYOUT_HEIGHT, CHAT_LAYOUT_PADDING)}>
            <h1 className="sr-only">{t("title")}</h1>
            <div className={cn("grid md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)] md:gap-6", CHAT_GRID_HEIGHT)}>
                <aside className={cn(CHAT_COLUMN, open && "max-md:hidden")} aria-label={t("conversations")}>
                    <Suspense fallback={<InboxSkeleton />}>
                        <Inbox activeId={segment} />
                    </Suspense>
                </aside>
                <section className={cn(CHAT_COLUMN, !open && "max-md:hidden")}>{children}</section>
            </div>
        </div>
    );
}
