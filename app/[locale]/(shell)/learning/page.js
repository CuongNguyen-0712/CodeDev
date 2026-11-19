import { Suspense } from 'react';
import { getTranslations } from 'next-intl/server';

import LearningPage, { LearningPageSkeleton } from '@/components/learning/learningPage';
import { getAuthSession } from '@/lib/session';
import PageMessages from "@/components/layouts/pageMessages";

export async function generateMetadata({ params }) {
    const { locale } = await params;
    const t = await getTranslations({ locale, namespace: 'learning' });

    return {
        title: `${t('metaTitle')} | CodeDev`,
        description: t('metaDescription'),
    };
}

export const instant = false;

export default async function Page() {
    const session = await getAuthSession({ soft: true });
    const viewerId = session?.user?.id;

    return (
        <PageMessages namespaces={["learning"]}>
            <Suspense fallback={<LearningPageSkeleton />}>
                <LearningPage viewerId={viewerId} />
            </Suspense>
        </PageMessages>
    );
}