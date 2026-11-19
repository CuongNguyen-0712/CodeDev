import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";

// Always a 404: there is no instant shell to validate or prefetch for it.
export const instant = false;

// Same title as not-found.jsx: without its own title this page resolves the layout default, which the client
// then renders over the not-found metadata.
export async function generateMetadata({ params }) {
    const { locale } = await params;
    const t = await getTranslations({ locale, namespace: "errors.notFound" });
    return { title: t("metaTitle"), description: t("metaDescription") };
}

// Any path under a locale that matches no page (and the proxy's 404 rewrite, `/<locale>/__not-found`)
// renders app/[locale]/not-found.jsx inside that locale's layout.
export default function MissingPage() {
    notFound();
}
