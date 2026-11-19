import { Suspense } from 'react';
import { getTranslations } from 'next-intl/server';

import OrdersPage, { OrdersPageSkeleton } from '@/components/commerce/ordersPage';
import { getAuthSession } from '@/lib/session';

export async function generateMetadata({ params }) {
    const { locale } = await params;
    const t = await getTranslations({ locale, namespace: 'commerce.meta' });

    return {
        title: `${t('ordersTitle')} | CodeDev`,
        description: t('ordersDescription'),
    };
}

export const instant = false;

export default async function Page() {
    const session = await getAuthSession({ soft: true });
    const viewerId = session?.user?.id;

    return (
        <Suspense fallback={<OrdersPageSkeleton />}>
            <OrdersPage viewerId={viewerId} />
        </Suspense>
    );
}
