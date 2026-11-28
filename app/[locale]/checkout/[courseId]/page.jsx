import { Suspense } from 'react';
import { getTranslations } from 'next-intl/server';

import DefaultLayout from '@/components/layouts/defaultLayout';

import { LoadingRedirect } from '@/components/ui/loading';

import CheckoutPage from '@/components/commerce/checkout/checkoutPage';
import PageMessages from "@/components/layouts/pageMessages";

// Checkout is per request and never cached.
export const instant = false;

export async function generateMetadata({ params }) {
    const { locale } = await params;
    const t = await getTranslations({ locale, namespace: 'commerce.meta' });

    return {
        title: `${t('checkoutTitle')} | CodeDev`,
        description: t('checkoutDescription'),
        robots: { index: false, follow: false },
    };
}

export default async function Page({ params }) {
    const { courseId } = await params;

    return (
        <PageMessages namespaces={["commerce"]}>
            <Suspense fallback={<LoadingRedirect />}>
                <DefaultLayout privatePage>
                    <main className="w-full">
                        <CheckoutPage courseId={courseId} />
                    </main>
                </DefaultLayout>
            </Suspense>
        </PageMessages>
    );
}
