"use client";

import { THEME_SCRIPT } from "@/lib/themeScript";

// The server HTML runs it before the first paint. When React builds the <head> on the client instead (a 404
// boundary, another root layout) it would never run it and warns about a script tag; marked as data there it
// stays inert and quiet. The type differs from the server HTML on purpose, hence suppressHydrationWarning.
export default function ThemeScript() {
    return (
        <script
            suppressHydrationWarning
            type={typeof window === "undefined" ? undefined : "application/json"}
            dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }}
        />
    );
}
