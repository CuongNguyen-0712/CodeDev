import { Suspense } from 'react';
import { getTranslations } from 'next-intl/server';

import NotificationsPage, { NotificationsPageSkeleton } from '@/components/notifications/notificationsPage';
import { getAuthSession } from '@/lib/session';

export async function generateMetadata({ params }) {
    const { locale } = await params;
    const t = await getTranslations({ locale, namespace: 'notification.meta' });
    return { title: t('title'), description: t('description') };
}

export const instant = false;

export default async function Page() {
    const session = await getAuthSession({ soft: true });
    const viewerId = session?.user?.id;

    return (
        <Suspense fallback={<NotificationsPageSkeleton />}>
            <NotificationsPage viewerId={viewerId} />
        </Suspense>
    );
}
