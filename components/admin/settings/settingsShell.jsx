'use client';

import Link from "next/link";
import { useSelectedLayoutSegment } from "next/navigation";

import { SETTINGS_SECTIONS, settingsSectionsFor } from "@/lib/adminPermissions";
import { useAdmin } from "@/components/admin/adminContext";
import PageHeader from "@/components/admin/shell/pageHeader";
import { cn } from "@/lib/utils";

/** Title and section list of /admin/settings: kept mounted while a section loads, so only its content changes. */
export default function SettingsShell({ children }) {
    const { granted } = useAdmin();
    const segment = useSelectedLayoutSegment();
    const sections = settingsSectionsFor(granted);
    const current = SETTINGS_SECTIONS.find((item) => item.key === segment) || SETTINGS_SECTIONS[0];

    return (
        <>
            <PageHeader title="Settings" description={current.key === "timezone" ? "Your display preference for the admin screens." : "Read-only configuration of this deployment."} />
            <div className="grid grid-cols-[minmax(0,1fr)] gap-4 @2xl:grid-cols-[12rem_minmax(0,1fr)] @2xl:gap-6">
                <nav aria-label="Settings sections">
                    <ul className="flex list-none gap-1 overflow-x-auto [scrollbar-width:none] @2xl:flex-col [&::-webkit-scrollbar]:hidden">
                        {sections.map((item) => (
                            <li key={item.key}>
                                <Link
                                    href={`/admin/settings/${item.key}`}
                                    aria-current={item.key === current.key ? "page" : undefined}
                                    className={cn(
                                        "block whitespace-nowrap rounded-md px-3 py-1.5 text-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                                        item.key === current.key ? "bg-muted font-medium" : "text-muted-foreground hover:text-foreground"
                                    )}
                                >
                                    {item.label}
                                </Link>
                            </li>
                        ))}
                    </ul>
                </nav>
                <div className="min-w-0">{children}</div>
            </div>
        </>
    );
}
