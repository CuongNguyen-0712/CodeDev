import { hasLocale } from 'next-intl';
import { notFound } from 'next/navigation';

import { routing } from '@/i18n/routing';
import { SUPPORTED_LOCALES, DEFAULT_LOCALE } from '@/lib/localization/locale.config';
import { siteOrigin } from '@/lib/siteUrl';

import AppDocument from '@/components/layouts/appDocument';
import VercelInsights from '@/components/analytics/vercelInsights';

export function generateStaticParams() {
  return SUPPORTED_LOCALES.map((locale) => ({ locale }));
}

export async function generateMetadata({ params }) {
  const { locale } = await params;
  return {
    metadataBase: new URL(siteOrigin()),
    title: "CodeDev",
    ...(locale !== DEFAULT_LOCALE && { robots: { index: false, follow: true } }),
  };
}

// Root layout of every learner page. Paths the proxy leaves alone (/x.y/..., /_x/...) still land
// here with a bogus locale, so anything outside routing.locales is a 404.
export default async function LocaleLayout({ children, params }) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();

  return (
    <AppDocument locale={locale}>
      {children}
      {/* Only on Vercel: Docker and load tests have no /_vercel/* endpoints. */}
      {process.env.VERCEL && <VercelInsights />}
    </AppDocument>
  );
}
