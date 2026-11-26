import { redirect } from "next/navigation";

import { adminCan } from "@/lib/adminPage";

// The admin layout gates every request (`instant = false` there), but Next validates each page
// segment on its own, so without this the layout session read is reported as blocking navigation.
export const instant = false;

// Admins without platform.settings can only open their time zone.
export default async function SettingsIndex() {
    redirect((await adminCan("platform.settings")) ? "/admin/settings/general" : "/admin/settings/timezone");
}
