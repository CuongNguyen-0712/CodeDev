import '@/app/globals.css';

import { Suspense } from "react"
import { getTranslations } from "next-intl/server"

import { LoadingRedirect } from "@/components/ui/loading"
import Forbidden from "@/components/ui/forbidden"

export async function generateMetadata({ params }) {
    const { locale } = await params;
    const t = await getTranslations({ locale, namespace: "errors.forbidden" });
    return { title: t("metaTitle"), description: t("metaDescription") };
}

export default function Page() {
    return (
        <Suspense fallback={<LoadingRedirect />}>
            <Forbidden />
        </Suspense>
    )
}