import '@/app/globals.css';

import { NextIntlClientProvider } from 'next-intl';
import { getMessages, getTimeZone } from 'next-intl/server';

import { fontVariables } from '@/app/fonts';
import { ROOT_NAMESPACES, pickMessages } from '@/i18n/clientMessages';

import ThemeScript from '@/components/layouts/themeScript';

import { Provider } from '@/contexts/providers';
import { AuthSessionWatcher } from '@/components/auth/sessionWatcher';
import ViewportReset from '@/components/ui/viewportReset';

// The <html> document shared by the three root layouts: app/[locale], app/admin and app/studio.
// Only the shared namespaces go to the browser; pages add theirs with <PageMessages>.
export default async function AppDocument({ locale, namespaces = ROOT_NAMESPACES, children }) {
  const messages = pickMessages(await getMessages({ locale }), namespaces);
  const timeZone = await getTimeZone({ locale });

  return (
    <html lang={locale} className={fontVariables} suppressHydrationWarning>
      {/* App Router root document (rendered by the root layouts); the rule only knows files under app/. */}
      {/* eslint-disable-next-line @next/next/no-head-element */}
      <head>
        <ThemeScript />
        <link rel="icon" href='/image/static/logo.svg' />
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
      </head>
      <body>
        <NextIntlClientProvider locale={locale} messages={messages} timeZone={timeZone}>
          <Provider>
            <AuthSessionWatcher />
            <ViewportReset />
            {children}
          </Provider>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
