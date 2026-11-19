import { notFound } from "next/navigation";

// Always a 404: there is no instant shell to validate or prefetch for it.
export const instant = false;

// Any path under a locale that matches no page (and the proxy's 404 rewrite, `/<locale>/__not-found`)
// renders app/[locale]/not-found.jsx inside that locale's layout.
export default function MissingPage() {
    notFound();
}
