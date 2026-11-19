import '@/app/globals.css';

import { NextIntlClientProvider } from 'next-intl';
import { getMessages } from 'next-intl/server';

import { fontVariables } from '@/app/fonts';

import { THEME_SCRIPT } from '@/lib/themeScript';

import { Provider } from '@/contexts/providers';
import { AuthSessionWatcher } from '@/components/auth/sessionWatcher';
import ViewportReset from '@/components/ui/viewportReset';

// The <html> document shared by the three root layouts: app/[locale], app/admin and app/studio.
export default async function AppDocument({ locale, children }) {
  const messages = await getMessages({ locale });

  return (
    <html lang={locale} className={fontVariables} suppressHydrationWarning>
      {/* App Router root document (rendered by the root layouts); the rule only knows files under app/. */}
      {/* eslint-disable-next-line @next/next/no-head-element */}
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
        <title>CodeDev</title>
        <link rel="icon" href='/image/static/logo.svg' />
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
      </head>
      <body>
        <NextIntlClientProvider locale={locale} messages={messages}>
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
