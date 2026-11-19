import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import AuthCardSkeleton from "@/components/auth/authCardSkeleton";

import LinkAccount from "@/components/auth/linkAccount"

import DefaultLayout from '@/components/layouts/defaultLayout'

export async function generateMetadata({ params }) {
    const { locale } = await params;
    const t = await getTranslations({ locale, namespace: "auth.meta.link" });

    return {
        title: `${t("title")} | CodeDev`,
        description: t("description"),
    }
}

export default function Page() {
    return (
        <DefaultLayout>
            <main className="flex min-h-[70dvh] w-full items-center justify-center px-4 py-16 sm:px-6">
                <Suspense fallback={<AuthCardSkeleton />}>
                    <LinkAccount />
                </Suspense>
            </main>
        </DefaultLayout>
    )
}
