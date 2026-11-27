import { Button } from "@/components/shadcn/button";

/** Download link for the CSV export of the filtered list; same API base as the client (lib/axios.js). */
export default function ExportLink({ kind, filters }) {
    const query = new URLSearchParams(Object.entries(filters).filter(([, value]) => value)).toString();
    return (
        <Button asChild variant="outline" size="sm">
            <a href={`${process.env.NEXT_PUBLIC_API_URL || "/api"}/admin/${kind}/export${query ? `?${query}` : ""}`} download>Export CSV</a>
        </Button>
    );
}
