import { Suspense } from "react";

import AccessAdmin from "@/components/admin/accessAdmin";
import NoAccess from "@/components/admin/shell/noAccess";
import PageHeader from "@/components/admin/shell/pageHeader";
import { adminCan } from "@/lib/adminPage";

// The admin layout gates every request (`instant = false` there), but Next validates each page
// segment on its own, so without this the layout session read is reported as blocking navigation.
export const instant = false;

export const metadata = { title: "Access" };

export default async function AccessPage() {
    if (!(await adminCan("points.adjust"))) return <NoAccess title="Access" />;
    return (
        <>
            <PageHeader title="Access" description="Points and EXP of one learner." />
            <Suspense><AccessAdmin /></Suspense>
        </>
    );
}
