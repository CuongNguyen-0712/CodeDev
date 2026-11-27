import ContentKpiAdmin from "@/components/admin/contentKpiAdmin";
import NoAccess from "@/components/admin/shell/noAccess";
import PageHeader from "@/components/admin/shell/pageHeader";
import { adminCan } from "@/lib/adminPage";

// The admin layout gates every request (`instant = false` there), but Next validates each page
// segment on its own, so without this the layout session read is reported as blocking navigation.
export const instant = false;

export const metadata = { title: "Challenges" };

export default async function ChallengesPage() {
    if (!(await adminCan("admin.read"))) return <NoAccess title="Challenges" />;
    return (
        <>
            <PageHeader title="Challenges" description="Status, publishing, points and test cases; pass rate and attempts per course." />
            <ContentKpiAdmin />
        </>
    );
}
