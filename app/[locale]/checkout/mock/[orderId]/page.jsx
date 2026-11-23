import { Suspense } from 'react';
import { getTranslations } from 'next-intl/server';

import DefaultLayout from '@/components/layouts/defaultLayout';

import { LoadingRedirect } from '@/components/ui/loading';

import MockCheckoutPage from '@/components/commerce/mockCheckoutPage';
import PageMessages from "@/components/layouts/pageMessages";

// Checkout is per request and never cached.
export const instant = false;

export async function generateMetadata({ params }) {
    const { locale } = await params;
    const t = await getTranslations({ locale, namespace: 'commerce.meta' });

    return {
        title: `${t('mockTitle')} | CodeDev`,
        description: t('mockDescription'),
        robots: { index: false, follow: false },
    };
}

// Development only: the API behind it answers 404 when the mock payment provider is disabled.
export default async function Page({ params }) {
    const { orderId } = await params;

    return (
        <PageMessages namespaces={["commerce"]}>
            <Suspense fallback={<LoadingRedirect />}>
                <DefaultLayout privatePage>
                    <main className="w-full">
                        <MockCheckoutPage orderId={orderId} />
                    </main>
                </DefaultLayout>
            </Suspense>
        </PageMessages>
    );
}
