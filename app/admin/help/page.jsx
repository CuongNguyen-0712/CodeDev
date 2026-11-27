import Link from "next/link";

import NoAccess from "@/components/admin/shell/noAccess";
import PageHeader from "@/components/admin/shell/pageHeader";
import { adminCan } from "@/lib/adminPage";
import { ADMIN_FOOTER_NAV, ADMIN_NAV } from "@/lib/adminPermissions";

// The admin layout gates every request (`instant = false` there), but Next validates each page
// segment on its own, so without this the layout session read is reported as blocking navigation.
export const instant = false;

export const metadata = { title: "Admin guide" };

// What each screen is for, by ADMIN_NAV key (from the screen's own header).
const PURPOSE = {
    overview: "What needs attention now: waiting work and system health at a glance.",
    users: "Find learners and staff, open a profile, and export the list.",
    enrollments: "Who is learning or has access to a course, by course or by user.",
    access: "Points and EXP of one learner.",
    orders: "Course purchases with points and online payment.",
    courses: "Metadata, publishing and prices. Every change is written to the audit log.",
    catalog: "Reference lists used by courses, filters and onboarding.",
    challenges: "Status, publishing, points and test cases; pass rate and attempts per course.",
    announcements: "Notifications the team sent: reach, read rate, cancel or retract.",
    blog: "Review first posts, decide appeals, and see when hidden posts are deleted.",
    "chat-reports": "Review messages members reported, then hide them or dismiss the reports.",
    runs: "Code runs of the last 7 days; close the ones past their deadline.",
    feedback: "Feedback sent from the site and comments learners leave on courses.",
    payments: "Online payments and the webhook deliveries behind them.",
    audit: "Every privileged change, newest first. The log is append-only.",
    system: "Database, cache, storage and job health, and the background jobs that failed for good (dead letters).",
    settings: "Your display preference for the admin screens; the other sections are read-only configuration of this deployment.",
};

export default async function HelpRoute() {
    if (!(await adminCan("admin.read"))) return <NoAccess title="Admin guide" />;
    return (
        <>
            <PageHeader title="Admin guide" description="What each admin screen is for, and the permission it needs." />
            <div className="space-y-4">
                {[...ADMIN_NAV, ...ADMIN_FOOTER_NAV].map((item) => (
                    <section key={item.key} className="rounded-lg border border-border bg-card p-4">
                        <h2 className="font-semibold"><Link href={item.href} className="hover:underline">{item.label}</Link></h2>
                        <p className="mt-1 text-sm text-muted-foreground">{PURPOSE[item.key]}</p>
                        <p className="mt-1 text-xs text-muted-foreground">Needs {[].concat(item.permission).join(" or ")}.</p>
                    </section>
                ))}
            </div>
        </>
    );
}
