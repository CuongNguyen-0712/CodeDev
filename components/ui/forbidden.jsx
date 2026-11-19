'use client'

import { useTranslations } from 'next-intl';

import { useRouterActions } from '@/router/useRouterActions';

import { Button } from '@/components/shadcn/button';

import { LuArrowLeft, LuHouse } from "react-icons/lu";

export default function Forbidden() {
    const t = useTranslations('errors');
    const { navigateBack, navigate } = useRouterActions();

    return (
        <main className="flex min-h-dvh w-full items-center justify-center bg-background px-6 py-16">
            <div className="flex max-w-md flex-col items-start gap-5">
                <div className="space-y-2">
                    <h1 className="text-5xl font-semibold tracking-[-0.03em]">{t('forbidden.title')}</h1>
                    <p className="text-base leading-relaxed text-muted-foreground">
                        {t('forbidden.description')}
                    </p>
                </div>
                <div className="flex flex-wrap gap-2">
                    <Button variant="outline" onClick={() => navigateBack()}>
                        <LuArrowLeft />
                        {t('goBack')}
                    </Button>
                    <Button onClick={() => navigate({ path: '/home' })}>
                        <LuHouse />
                        {t('forbidden.returnHome')}
                    </Button>
                </div>
            </div>
        </main>
    );
}
