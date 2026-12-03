import SettingsShell from "@/components/admin/settings/settingsShell";

// Same reason as the pages below: each segment is validated on its own.
export const instant = false;

// The title and the section list live here, so choosing a section swaps only its content.
export default function AdminSettingsLayout({ children }) {
    return <SettingsShell>{children}</SettingsShell>;
}
