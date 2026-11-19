import { getTranslations } from "next-intl/server";
import { Suspense } from 'react';

import ErrorPage from '@/components/auth/errorPage';

import { LoadingContent } from "@/components/ui/loading";


export async function generateMetadata({ params }) {
    const { locale } = await params;
    const t = await getTranslations({ locale, namespace: "auth.meta.error" });

  return {
    title: t("title"),
    description: t("description"),
  };
}

export default function AuthErrorPage() {
  return (
    <Suspense fallback={<LoadingContent />}>
      <ErrorPage />
    </Suspense>
  );
};

