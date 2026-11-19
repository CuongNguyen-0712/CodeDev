import './globals.css';

import { NextIntlClientProvider } from 'next-intl';
import { getMessages } from 'next-intl/server';

import { fontVariables } from './fonts';

import ThemeScript from '@/components/layouts/themeScript';

import NotFound from '@/components/ui/pageNotFound';
import { pickMessages } from '@/i18n/clientMessages';

export const metadata = {
    title: "Page not found | CodeDev",
    description: "The page you are looking for does not exist.",
};

export default async function GlobalNotFound() {
    return (
        <html lang='en' className={fontVariables} suppressHydrationWarning>
            <head>
                {/* Same theme as the rest of the app: without it a dark-mode visitor gets a white 404. */}
                <ThemeScript />
                <link rel="icon" href='/image/static/logo.svg' height={32} width={32} />
            </head>
            <body>
                {/* NotFound's Link is locale-aware and needs the intl context; this tree has no [locale]. */}
                <NextIntlClientProvider locale="en" messages={pickMessages(await getMessages({ locale: 'en' }), ['errors'])}>
                    <NotFound />
                </NextIntlClientProvider>
            </body>
        </html>
    );
}
