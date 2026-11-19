import { getTranslations } from "next-intl/server";

import NotFound from "@/components/ui/pageNotFound";

export async function generateMetadata({ params }) {
    const { locale } = await params;
    const t = await getTranslations({ locale, namespace: "errors.notFound" });
    return { title: t("metaTitle"), description: t("metaDescription") };
}

// Rendered when a page calls notFound() (unknown course or roadmap). Unmatched URLs use
// app/global-not-found.jsx instead.
export default function NotFoundPage() {
    return <NotFound />;
}
