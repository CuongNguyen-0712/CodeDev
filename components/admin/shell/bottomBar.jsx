'use client';

import Link from "next/link";

import { useSidebar } from "@/components/shadcn/sidebar";
import { ICONS } from "@/components/admin/shell/navIcons";
import { ADMIN_NAV } from "@/lib/adminPermissions";
import { cn } from "@/lib/utils";
import { LuActivity, LuEllipsis } from "react-icons/lu";

const PREFERRED = ["overview", "users", "runs", "blog"];
const MAX_LINKS = 4;

const ITEM = "relative flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset";

/** Phone-only bottom navigation: Overview and the first sections the admin may open, then "More" for the full sidebar sheet. */
export default function BottomBar({ permissions, activeKey, counts = {} }) {
    const { openMobile, setOpenMobile } = useSidebar();
    const granted = new Set(permissions);
    const open = ADMIN_NAV.filter((item) => [].concat(item.permission).some((code) => granted.has(code)));
    const preferred = PREFERRED.map((key) => open.find((item) => item.key === key)).filter(Boolean);
    const items = [...preferred, ...open.filter((item) => !preferred.includes(item))].slice(0, MAX_LINKS);
    const hidden = open.filter((item) => !items.includes(item)).reduce((sum, item) => sum + (counts[item.key] || 0), 0);

    return (
        <nav
            aria-label="Admin sections"
            className="fixed inset-x-0 bottom-0 z-20 flex border-t border-border bg-card pb-[env(safe-area-inset-bottom)] md:hidden"
        >
            {items.map((item) => {
                const Icon = ICONS[item.key] || LuActivity;
                const active = item.key === activeKey;
                const count = counts[item.key];
                return (
                    <Link key={item.key} href={item.href} aria-current={active ? "page" : undefined} className={cn(ITEM, active && "text-primary-ink")}>
                        <span className="relative">
                            <Icon aria-hidden="true" className="size-5" />
                            {count > 0 && (
                                <span className="absolute -top-1.5 left-3 min-w-4 rounded-full bg-primary px-1 text-center text-xs leading-4 text-primary-foreground">
                                    <span aria-hidden="true">{count > 99 ? "99+" : count}</span>
                                    <span className="sr-only">{count} waiting</span>
                                </span>
                            )}
                        </span>
                        <span className="max-w-full truncate">{item.label}</span>
                    </Link>
                );
            })}
            <button type="button" aria-haspopup="dialog" aria-expanded={openMobile} onClick={() => setOpenMobile(true)} className={ITEM}>
                <span className="relative">
                    <LuEllipsis aria-hidden="true" className="size-5" />
                    {hidden > 0 && <span aria-hidden="true" className="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-primary" />}
                </span>
                <span>More</span>
                {hidden > 0 && <span className="sr-only">{hidden} waiting in other sections</span>}
            </button>
        </nav>
    );
}
