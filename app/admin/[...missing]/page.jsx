import { notFound } from "next/navigation";

// Always a 404: there is no instant shell to validate or prefetch for it.
export const instant = false;

// Same title as not-found.jsx, for the reason given in app/[locale]/[...missing]/page.jsx.
export const metadata = {
    title: "Page not found | CodeDev",
    description: "The page you are looking for does not exist.",
};

// Without this, /admin/<unknown> falls into app/[locale]/[...missing] with locale "admin" and gets Next's bare 404.
export default function MissingAdminPage() {
    notFound();
}
