import { getTranslations } from "next-intl/server";
import { Suspense } from "react"

import VerifyRequired from "@/components/auth/verifyRequired"

import DefaultLayout from '@/components/layouts/defaultLayout'

export async function generateMetadata({ params }) {
    const { locale } = await params;
    const t = await getTranslations({ locale, namespace: "auth.meta.verifyRequired" });

    return {
        title: `${t("title")} | CodeDev`,
        description: t("description"),
    }
}

export default function Page() {
    return (
        <DefaultLayout privatePage>
            <main className="flex min-h-[70dvh] w-full items-center justify-center px-4 py-16 sm:px-6">
                {/* useSearchParams needs a Suspense boundary for static rendering. */}
                <Suspense>
                    <VerifyRequired />
                </Suspense>
            </main>
        </DefaultLayout>
    )
}
