import Link from 'next/link';
import { cacheLife } from 'next/cache';
import { getTranslations } from 'next-intl/server';

import { FaFacebookF, FaGithub } from "react-icons/fa";

import { Button } from '@/components/shadcn/button';
import { getPathname } from '@/i18n/navigation';

const LINKS = [
    { href: '/course', key: 'courses' },
    { href: '/roadmap', key: 'roadmap' },
    { href: '/blog', key: 'blog' },
    { href: '/about', key: 'about' },
    { href: '/help', key: 'help' },
];

// Server-rendered and cached (Cache Components: the current year cannot be read while
// prerendering); a daily refresh keeps the year right. The locale is a prop so it is part of the
// cache key; nothing inside reads it implicitly. getPathname, not the next-intl Link: its locale
// prop always forces a prefix (/en/course, which the proxy then redirects to /course).
export default async function Footer({ locale }) {
    "use cache";
    cacheLife("days");
    const currentYear = new Date().getFullYear();
    const t = await getTranslations({ locale, namespace: 'navigation' });
    const ts = await getTranslations({ locale, namespace: 'shell.footer' });

    return (
        <footer className="mt-auto w-full border-t">
            <div className="mx-auto flex w-full max-w-6xl flex-col gap-3 px-4 py-4 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:px-6">
                <p>&copy; {currentYear} CodeDev</p>

                <nav aria-label={ts('label')} className="flex flex-wrap gap-x-4 gap-y-1">
                    {LINKS.map((link) => (
                        <Link
                            key={link.href}
                            href={getPathname({ href: link.href, locale })}
                            className="inline-flex min-h-6 items-center rounded-sm hover:text-foreground"
                        >
                            {t(link.key)}
                        </Link>
                    ))}
                </nav>

                <div className="flex items-center gap-1">
                    <Button asChild variant="ghost" size="icon-sm" className="text-muted-foreground hover:text-foreground">
                        <a href="https://github.com/CuongNguyen-0712" target="_blank" rel="noopener noreferrer" aria-label={ts('github')}>
                            <FaGithub />
                        </a>
                    </Button>
                    <Button asChild variant="ghost" size="icon-sm" className="text-muted-foreground hover:text-foreground">
                        <a href="https://www.facebook.com/cuongnguyen0712?locale=vi_VN" target="_blank" rel="noopener noreferrer" aria-label={ts('facebook')}>
                            <FaFacebookF />
                        </a>
                    </Button>
                </div>
            </div>
        </footer>
    );
}
