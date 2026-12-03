'use client';

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useQuery } from "@tanstack/react-query";

import { adminQueries } from "@/queries/premium.query";
import {
    Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupContent, SidebarGroupLabel, SidebarHeader, SidebarInset,
    SidebarMenu, SidebarMenuBadge, SidebarMenuButton, SidebarMenuItem, SidebarProvider, SidebarTrigger,
} from "@/components/shadcn/sidebar";
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "@/components/shadcn/breadcrumb";
import { Button } from "@/components/shadcn/button";
import { Kbd } from "@/components/shadcn/kbd";
import { LogoMark } from "@/components/ui/logo";
import Hint from "@/components/admin/ui/hint";
import useSettled from "@/components/admin/ui/useSettled";
import { AdminProvider } from "@/components/admin/adminContext";
import StepUpDialog from "@/components/admin/mfa/stepUpDialog";
import { ConfirmDialog } from "@/components/admin/confirmDialog";
import BottomBar from "@/components/admin/shell/bottomBar";
import { ICONS } from "@/components/admin/shell/navIcons";
import HelpMenu from "@/components/admin/shell/helpMenu";
import CommandPalette from "@/components/admin/shell/commandPalette";
import { CrumbNameProvider, useRegisteredCrumbName } from "@/components/admin/shell/crumbName";
import { useTheme } from "@/contexts/themeContext";
import { ADMIN_FOOTER_NAV, ADMIN_NAV, SETTINGS_SECTIONS, activeNavKey } from "@/lib/adminPermissions";
import { cn } from "@/lib/utils";
import { LogoutStatus, useLogoutState } from "@/components/auth/logoutStatus";
import { useLogOut } from "@/mutations/auth.mutation";
import { useAdminTimeZoneStore } from "@/stores/adminTimeZoneStore";

import { LuActivity, LuArrowLeft, LuLoaderCircle, LuLogOut, LuMoon, LuSearch, LuSun } from "react-icons/lu";

// Highest role rank (lib/authz) to the name shown under the username.
const roleName = (rank) => (rank >= 100 ? "Super admin" : rank >= 80 ? "Admin" : rank >= 50 ? "Course manager" : rank >= 30 ? "Instructor" : "Staff");

// Quiet rows with muted icons; the open screen is the one violet-tinted row (its icon in the brand ink).
// Same treatment as the learner sidebar (components/ui/dashboard.jsx): dark item text with grey icons,
// the current page a violet pill.
const NAV_BUTTON = [
    "relative h-8 gap-2.5 px-2.5 text-foreground/85 hover:text-foreground [&>svg]:text-muted-foreground hover:[&>svg]:text-foreground",
    "data-[active=true]:bg-primary-soft data-[active=true]:font-semibold data-[active=true]:text-primary-soft-foreground data-[active=true]:[&>svg]:text-primary-ink",
].join(" ");

const ENVIRONMENTS = {
    production: { label: "Production", short: "Prod", chip: "border-border bg-muted text-foreground", dot: "bg-foreground" },
    staging: { label: "Staging", short: "Stg", chip: "border-info/30 bg-info-soft text-info", dot: "bg-info" },
    development: { label: "Development", short: "Dev", chip: "border-success/30 bg-success-soft text-success", dot: "bg-success" },
};

function NavItems({ items, activeKey, counts = {} }) {
    return (
        <SidebarMenu>
            {items.map((item) => {
                const Icon = ICONS[item.key] || LuActivity;
                const active = item.key === activeKey;
                return (
                    <SidebarMenuItem key={item.key}>
                        <SidebarMenuButton asChild isActive={active} tooltip={item.label} className={NAV_BUTTON}>
                            <Link href={item.href} aria-current={active ? "page" : undefined}>
                                <Icon aria-hidden="true" />
                                <span>{item.label}</span>
                            </Link>
                        </SidebarMenuButton>
                        {counts[item.key] > 0 && (
                            <SidebarMenuBadge className="right-2 h-5 min-w-5 rounded-full bg-primary px-1.5 text-xs font-semibold text-primary-foreground shadow-sm peer-hover/menu-button:text-primary-foreground peer-data-[active=true]/menu-button:text-primary-foreground">
                                <span aria-hidden="true">{counts[item.key] > 99 ? "99+" : counts[item.key]}</span>
                                <span className="sr-only">{counts[item.key]} waiting</span>
                            </SidebarMenuBadge>
                        )}
                    </SidebarMenuItem>
                );
            })}
        </SidebarMenu>
    );
}

function Crumbs({ pathname }) {
    const crumbName = useRegisteredCrumbName();
    const lastRef = useRef(null);
    const segments = pathname.split("/").filter(Boolean).slice(1);
    const section = [...ADMIN_NAV, ...ADMIN_FOOTER_NAV].find((item) => item.href === `/admin/${segments[0]}`);

    return (
        <Breadcrumb className="min-w-0">
            <BreadcrumbList className="flex-nowrap">
                <BreadcrumbItem className="shrink-0">
                    {segments.length === 0
                        ? <BreadcrumbPage>Overview</BreadcrumbPage>
                        : <BreadcrumbLink asChild><Link href="/admin">Admin</Link></BreadcrumbLink>}
                </BreadcrumbItem>
                {segments.map((segment, index) => {
                    const href = `/admin/${segments.slice(0, index + 1).join("/")}`;
                    const label = index === 0 ? section?.label || (segment === "help" ? "Admin guide" : segment)
                        : segments[0] === "settings" ? SETTINGS_SECTIONS.find((item) => item.key === segment)?.label || segment
                        : segment === "new" ? "New" : index === segments.length - 1 && crumbName || decodeURIComponent(segment);
                    const last = index === segments.length - 1;
                    return [
                        <BreadcrumbSeparator key={`s-${href}`} className="shrink-0" />,
                        <BreadcrumbItem key={href} className={last ? "min-w-0" : "shrink-0"}>
                            {last
                                ? <Hint content={label} when={() => lastRef.current && lastRef.current.scrollWidth > lastRef.current.clientWidth}><BreadcrumbPage ref={lastRef} className="truncate">{label}</BreadcrumbPage></Hint>
                                : <BreadcrumbLink asChild><Link href={href}>{label}</Link></BreadcrumbLink>}
                        </BreadcrumbItem>,
                    ];
                })}
            </BreadcrumbList>
        </Breadcrumb>
    );
}

/** The sidebar sections: Overview on its own, then one labelled group per `group` of ADMIN_NAV. */
function NavGroups({ items, activeKey, counts }) {
    const groups = [];
    for (const item of items) {
        const last = groups[groups.length - 1];
        if (last && last.label === item.group) last.items.push(item);
        else groups.push({ label: item.group, items: [item] });
    }
    return groups.map((group) => (
        <SidebarGroup key={group.label || "main"} className="py-1">
            {group.label && <SidebarGroupLabel className="h-7 px-2.5 text-xs font-medium text-muted-foreground">{group.label}</SidebarGroupLabel>}
            <SidebarGroupContent>
                <NavItems items={group.items} activeKey={activeKey} counts={counts} />
            </SidebarGroupContent>
        </SidebarGroup>
    ));
}

/** The signed-in admin with their role, and a sign-out button that asks first (a slip would end the MFA session). */
function Account({ username, rank }) {
    const logout = useLogOut();
    const [confirming, setConfirming] = useState(false);
    const signingOut = logout.isPending;
    const LogoutIcon = signingOut ? LuLoaderCircle : LuLogOut;

    const signOut = () => {
        if (signingOut) return;
        logout.mutate();
    };

    return (
        <>
            <span className="flex min-w-0 flex-1 items-center gap-2.5">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary-soft text-sm font-semibold text-primary-ink uppercase" aria-hidden="true">
                    {(username || "?").slice(0, 1)}
                </span>
                <span className="min-w-0 flex-1 leading-tight">
                    <span className="block truncate text-sm font-medium">{username}</span>
                    <span className="block truncate text-xs text-muted-foreground">{roleName(rank)}</span>
                </span>
            </span>
            <Hint content={signingOut ? "Signing out" : "Log out"}>
                <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => setConfirming(true)}
                    disabled={signingOut}
                    aria-label={signingOut ? "Signing out" : "Log out"}
                    className="size-8 shrink-0 text-muted-foreground hover:bg-destructive-soft hover:text-destructive"
                >
                    <LogoutIcon className={cn("size-4", signingOut && "animate-spin")} aria-hidden="true" />
                </Button>
            </Hint>
            <ConfirmDialog
                open={confirming}
                onOpenChange={setConfirming}
                title="Log out of CodeDev?"
                description="This ends your session on this device. Next time you sign in to the admin, you will enter your two-factor code again."
                confirmLabel="Log out"
                onConfirm={signOut}
            />
        </>
    );
}

/**
 * Admin chrome (docs/admin-panel-plan.md 5.2): a sidebar on the page ground (⌘B / Ctrl B hides it),
 * a 48px top bar with the breadcrumb and the environment, and the content centred, up to 1280px wide.
 */
export default function AdminShell({ permissions, environment, user, children }) {
    const pathname = usePathname();
    const { theme, toggleTheme } = useTheme();
    const env = ENVIRONMENTS[environment] || ENVIRONMENTS.development;
    const logout = useLogoutState();
    const granted = new Set(permissions);
    // An item may name several permissions: any one of them shows it.
    const visible = (items) => items.filter((item) => [].concat(item.permission).some((code) => granted.has(code)));
    const activeKey = activeNavKey(pathname);
    const [paletteOpen, setPaletteOpen] = useState(false);
    // The server returns only the kinds this admin may open; polled every 60 s while the tab is visible.
    const { data: counts } = useQuery(adminQueries.counts());
    // The viewer's time zone is read after mount (the server renders UTC); dates re-render when it changes.
    const zone = useAdminTimeZoneStore((s) => s.zone);
    useEffect(() => useAdminTimeZoneStore.getState().hydrate(), []);
    // One view per screen: sections of a screen (settings) swap their content without remounting it.
    const viewKey = `${pathname.replace(/^(\/admin\/settings)\/.*/, "$1")}|${zone}`;
    const settled = useSettled(viewKey, 1500);

    return (
        <AdminProvider permissions={permissions} environment={environment}>
            <CrumbNameProvider>
                <SidebarProvider className="admin-shell h-dvh min-h-0 overflow-hidden">
                    <a
                        href="#admin-main"
                        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-md focus:bg-background focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:ring-2 focus:ring-ring"
                    >
                        Skip to content
                    </a>
                    {/* The card colour, as in the learner sidebar: the lavender tint made the active pill and the grey
                        items wash out. The border separates it from the content. */}
                    <Sidebar
                        collapsible="offcanvas"
                        resizable
                        role="navigation"
                        aria-label="Admin navigation"
                        className="border-r border-sidebar-border [--sidebar:var(--card)] [--sidebar-accent:var(--muted)] [--sidebar-accent-foreground:var(--foreground)] [--sidebar-border:var(--border)]"
                    >
                        {/* 48px, level with the top bar, so the two borders meet in one line. */}
                        <SidebarHeader className="h-12 justify-center border-b border-sidebar-border px-3 py-0">
                            <Link href="/admin" className="flex items-center gap-2 rounded-md px-1.5 py-1 text-sm font-semibold focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
                                <LogoMark size={22} />
                                <span>CodeDev</span>
                                <span className="rounded border border-border px-1.5 py-px text-xs font-medium text-muted-foreground">Admin</span>
                            </Link>
                        </SidebarHeader>
                        <SidebarContent className="gap-0 px-1 py-2">
                            <NavGroups items={visible(ADMIN_NAV)} activeKey={activeKey} counts={counts} />
                        </SidebarContent>
                        <SidebarFooter className="gap-2 border-t border-sidebar-border px-3 pt-2 pb-3">
                            <div className="-mx-1">
                                <NavItems items={visible(ADMIN_FOOTER_NAV)} activeKey={activeKey} counts={counts} />
                                <SidebarMenu>
                                    <SidebarMenuItem>
                                        <SidebarMenuButton asChild className={NAV_BUTTON}>
                                            <Link href="/home">
                                                <LuArrowLeft aria-hidden="true" />
                                                <span>Back to CodeDev</span>
                                            </Link>
                                        </SidebarMenuButton>
                                    </SidebarMenuItem>
                                </SidebarMenu>
                            </div>
                            <div className="flex items-center gap-1 rounded-lg border border-sidebar-border bg-background p-2">
                                {!logout && <Account username={user?.username} rank={user?.rank} />}
                                <Hint content={theme === "dark" ? "Use light theme" : "Use dark theme"}>
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="icon"
                                        onClick={toggleTheme}
                                        className="size-8 shrink-0 text-muted-foreground"
                                        aria-label={theme === "dark" ? "Use light theme" : "Use dark theme"}
                                    >
                                        {theme === "dark" ? <LuSun aria-hidden="true" /> : <LuMoon aria-hidden="true" />}
                                    </Button>
                                </Hint>
                            </div>
                        </SidebarFooter>
                    </Sidebar>

                    <SidebarInset className="min-h-0 min-w-0 overflow-hidden">
                        <header className="flex h-12 shrink-0 items-center gap-2 border-b border-border px-4">
                            <Hint content="Toggle navigation"><SidebarTrigger aria-label="Toggle navigation" className="-ml-1" /></Hint>
                            <Crumbs pathname={pathname} />
                            <Hint content="Go to a screen or find a user">
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    onClick={() => setPaletteOpen(true)}
                                    aria-label="Go to a screen or find a user"
                                    aria-keyshortcuts="Control+K Meta+K"
                                    className="ml-auto shrink-0 text-muted-foreground max-sm:size-8 max-sm:px-0 max-sm:has-[>svg]:px-0"
                                >
                                    <LuSearch aria-hidden="true" className="size-4" />
                                    <span className="max-sm:hidden">Search</span>
                                    <Kbd className="max-sm:hidden">Ctrl K</Kbd>
                                </Button>
                            </Hint>
                            <HelpMenu />
                            <span className={cn("inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold max-sm:px-2", env.chip)} title={env.label}>
                                <span aria-hidden="true" className={cn("size-1.5 rounded-full", env.dot)} />
                                {/* Narrow screens show the short form, so the breadcrumb keeps its room. */}
                                <span aria-hidden="true" className="sm:hidden">{env.short}</span>
                                <span className="max-sm:sr-only">{env.label}</span>
                            </span>
                        </header>
                        {/* SidebarInset is already the page's <main>; this is the skip link's scroll target. */}
                        <div id="admin-main" tabIndex={-1} className="min-h-0 flex-1 overflow-y-auto pb-[calc(3.5rem+env(safe-area-inset-bottom))] outline-none md:pb-0">
                            {logout ? <div className="flex min-h-full"><LogoutStatus centered /></div> : <div key={viewKey} data-admin-view data-settled={settled ? "" : undefined} className="@container mx-auto w-full max-w-7xl px-4 py-6 md:px-6">{children}</div>}
                        </div>
                        {!logout && <BottomBar permissions={permissions} activeKey={activeKey} counts={counts} />}
                    </SidebarInset>
                </SidebarProvider>
                {!logout && <StepUpDialog />}
                <CommandPalette permissions={permissions} open={!logout && paletteOpen} onOpenChange={setPaletteOpen} />
            </CrumbNameProvider>
        </AdminProvider>
    );
}
