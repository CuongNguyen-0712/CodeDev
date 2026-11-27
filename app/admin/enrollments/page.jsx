import { Suspense } from "react";

import EnrollmentsPage from "@/components/admin/enrollments/enrollmentsPage";
import NoAccess from "@/components/admin/shell/noAccess";
import PageHeader from "@/components/admin/shell/pageHeader";
import { adminCan } from "@/lib/adminPage";

// The admin layout gates every request (`instant = false` there), but Next validates each page
// segment on its own, so without this the layout session read is reported as blocking navigation.
export const instant = false;

export const metadata = { title: "Enrollments" };

export default async function EnrollmentsRoute() {
    if (!(await adminCan("user.read"))) return <NoAccess title="Enrollments" />;
    return (
        <>
            <PageHeader title="Enrollments" description="Who is learning or has access to a course, by course or by user." />
            <Suspense><EnrollmentsPage /></Suspense>
        </>
    );
}
