import { notFound } from "next/navigation";

import SettingsPage from "@/components/admin/settings/settingsPage";
import NoAccess from "@/components/admin/shell/noAccess";
import { adminCan } from "@/lib/adminPage";
import { SETTINGS_SECTIONS } from "@/lib/adminPermissions";

// The admin layout gates every request (`instant = false` there), but Next validates each page
// segment on its own, so without this the layout session read is reported as blocking navigation.
export const instant = false;

export const metadata = { title: "Settings" };

export default async function AdminSettingsPage({ params }) {
    const { section } = await params;
    const item = SETTINGS_SECTIONS.find((entry) => entry.key === section);
    if (!item) notFound();
    if (!(await adminCan(item.permission || "platform.settings"))) return <NoAccess title="Settings" bare />;
    return <SettingsPage section={section} />;
}
