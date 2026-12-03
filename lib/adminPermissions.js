/**
 * The admin navigation and the permission each screen needs (docs/admin-panel-plan.md 3.3).
 * Used by the sidebar (hides what the viewer cannot open) and by each page's server check.
 * Hiding is never the security boundary: every API checks its permissions again.
 */
// `group` is the sidebar section heading; items keep this order inside their group.
export const ADMIN_NAV = [
    { key: "overview", href: "/admin", label: "Overview", permission: "admin.read", group: null },
    { key: "users", href: "/admin/users", label: "Users", permission: "user.read", group: "People" },
    { key: "enrollments", href: "/admin/enrollments", label: "Enrollments", permission: "user.read", group: "People" },
    // experience.adjust is granted to the same roles as points.adjust (migration 20261203_037).
    { key: "access", href: "/admin/access", label: "Access", permission: "points.adjust", group: "People" },
    { key: "orders", href: "/admin/orders", label: "Orders", permission: "order.list", group: "People" },
    { key: "courses", href: "/admin/courses", label: "Courses", permission: "admin.read", group: "Content" },
    { key: "catalog", href: "/admin/catalog", label: "Catalog", permission: "admin.read", group: "Content" },
    { key: "challenges", href: "/admin/challenges", label: "Challenges", permission: "admin.read", group: "Content" },
    { key: "announcements", href: "/admin/announcements", label: "Announcements", permission: "announcement.send", group: "Content" },
    { key: "blog", href: "/admin/blog", label: "Blog", permission: "blog.moderate", group: "Content" },
    { key: "chat-reports", href: "/admin/chat-reports", label: "Chat reports", permission: "chat.moderate", group: "Content" },
    { key: "runs", href: "/admin/runs", label: "Runs", permission: "submission.read", group: "Operations" },
    // Either permission opens the page (app/admin/feedback); each section checks its own.
    { key: "feedback", href: "/admin/feedback", label: "Feedback", permission: ["feedback.read", "comment.moderate"], group: "Operations" },
    { key: "payments", href: "/admin/payments", label: "Payments", permission: "payment.read", group: "Operations" },
    { key: "audit", href: "/admin/audit", label: "Audit", permission: "audit.read", group: "Operations" },
    { key: "system", href: "/admin/system", label: "System", permission: "ops.read", group: "Operations" },
];

export const ADMIN_FOOTER_NAV = [
    // Every admin sets their own time zone there; the other sections need platform.settings (settingsSectionsFor).
    { key: "settings", href: "/admin/settings", label: "Settings", permission: ["platform.settings", "admin.read"] },
];

/** The nav item a pathname belongs to (longest matching href), for the active state. */
export function activeNavKey(pathname) {
    const items = [...ADMIN_NAV, ...ADMIN_FOOTER_NAV]
        .filter((item) => pathname === item.href || (item.href !== "/admin" && pathname.startsWith(`${item.href}/`)))
        .sort((a, b) => b.href.length - a.href.length);
    return items[0]?.key ?? null;
}

/** Settings screens (docs/admin-panel-plan.md 06), one route each under /admin/settings. */
export const SETTINGS_SECTIONS = [
    { key: "general", label: "General" },
    { key: "roles", label: "Roles & permissions" },
    { key: "storage", label: "Storage" },
    { key: "mail", label: "Mail" },
    { key: "limits", label: "Limits" },
    { key: "observability", label: "Observability" },
    // This browser's display preference, not deployment configuration (components/admin/settings/timeZoneSettings.jsx).
    { key: "timezone", label: "Time zone", permission: "admin.read" },
];

/** The settings sections this admin can open (a section without `permission` needs platform.settings). */
export const settingsSectionsFor = (granted) =>
    SETTINGS_SECTIONS.filter((section) => granted.has(section.permission || "platform.settings"));
