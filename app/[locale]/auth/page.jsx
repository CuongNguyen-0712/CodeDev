import { getTranslations } from "next-intl/server";
import { Suspense } from 'react'

import AuthPage from "@/components/auth/authPage"

import { LoadingRedirect } from '@/components/ui/loading'

import DefaultLayout from '@/components/layouts/defaultLayout'

export async function generateMetadata({ params }) {
    const { locale } = await params;
    const t = await getTranslations({ locale, namespace: "auth.meta.signIn" });

    return {
        title: `${t("title")} | CodeDev`,
        description: t("description"),
    }
}

export default function Page() {
    return (
        <Suspense fallback={<LoadingRedirect />}>
            <DefaultLayout>
                <AuthPage />
            </DefaultLayout>
        </Suspense>
    )
}