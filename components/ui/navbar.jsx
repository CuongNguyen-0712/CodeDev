'use client';
import { Fragment, useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { usePathname } from "@/i18n/navigation";

import { useSession } from "next-auth/react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { useLogOut } from "@/mutations/auth.mutation";
import { useApp } from "@/contexts/appContext";
import { useTheme } from "@/contexts/themeContext";
import { userQueries } from "@/queries/user.query";
import { leaveSignedOut, LANDING_PATH } from "@/lib/authNavigation";
import { useQueryParams } from "@/router/useQueryParams";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/shadcn/avatar";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/shadcn/breadcrumb";
import { Button } from "@/components/shadcn/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/shadcn/dropdown-menu";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/shadcn/sheet";
import { Kbd, KbdGroup } from "@/components/shadcn/kbd";
import { Separator } from "@/components/shadcn/separator";
import { SidebarTrigger } from "@/components/shadcn/sidebar";
import { Skeleton } from "@/components/shadcn/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/shadcn/tooltip";
import { ExpBar, levelProgress } from "@/components/ui/level";
import { useCountUp } from "@/hooks/useCountUp";
import NotificationCenter from "@/components/ui/notificationCenter";
import LocaleSwitcher from "@/components/ui/localeSwitcher";
import MessagesNavButton from "@/components/chat/messagesNavButton";

import {
  LuChevronsUpDown,
  LuChevronRight,
  LuCircleHelp,
  LuCoins,
  LuLoaderCircle,
  LuLogIn,
  LuLogOut,
  LuMessageSquareText,
  LuMoon,
  LuReceipt,
  LuSettings,
  LuSun,
  LuTrophy,
  LuUser,
} from "react-icons/lu";

// Message keys (root translator) of the first path segment.
const SECTION_LABELS = {
  home: 'navigation.home',
  messages: 'navigation.messages',
  notifications: 'navigation.notifications',
  learning: 'shell.navbar.sections.learning',
  course: 'navigation.courses',
  roadmap: 'navigation.roadmap',
  blog: 'navigation.blog',
  contact: 'shell.navbar.sections.contact',
  ranking: 'navigation.ranking',
  about: 'navigation.about',
  help: 'navigation.help',
  profile: 'navigation.profile',
  settings: 'navigation.settings',
  orders: 'shell.navbar.sections.orders',
  admin: 'navigation.admin',
  onboarding: 'shell.navbar.sections.onboarding',
  checkout: 'shell.navbar.sections.checkout',
};

// Account menu entries, shared by the desktop dropdown and the phone sheet.
// The theme switch is not here: the navbar shows its own toggle at every width.
const MENU_GROUPS = [
  {
    id: 'account',
    msg: 'shell.navbar.menu.yourAccount',
    links: [
      { href: '/profile', msg: 'navigation.profile', icon: LuUser },
      { href: '/orders', msg: 'shell.navbar.sections.orders', icon: LuReceipt },
      { href: '/settings', msg: 'navigation.settings', icon: LuSettings },
    ],
  },
  {
    id: 'support',
    msg: 'shell.navbar.menu.support',
    links: [{ href: '/help', msg: 'shell.navbar.menu.helpCenter', icon: LuCircleHelp }],
    feedback: true,
  },
];

export function formatPoints(value, locale) {
  const points = Number(value || 0);
  return points > 999 ? `${(points / 1000).toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}k` : String(points);
}

function initials(name = '') {
  const parts = String(name).trim().split(/[\s._-]+/).filter(Boolean);
  return (parts[0]?.[0] || 'U').concat(parts[1]?.[0] || '').toUpperCase();
}

// Second crumb (a shell.navbar.subpages key) for sections whose subpages have names of their own ("details" otherwise).
const SUBPAGE_LABELS = {
  blog: (segment) => ({ me: 'myPosts', new: 'writePost', edit: 'editPost' })[segment] || 'post',
  orders: () => 'order',
};

function PageBreadcrumb() {
  const t = useTranslations();
  const pathname = usePathname() || '/';
  const segments = pathname.split('/').filter(Boolean);
  const section = segments[0] || 'home';
  const label = SECTION_LABELS[section] ? t(SECTION_LABELS[section]) : section.charAt(0).toUpperCase() + section.slice(1);

  const crumbs = segments.length > 1
    ? [{ label, href: `/${section}` }, { label: t(`shell.navbar.subpages.${SUBPAGE_LABELS[section]?.(segments[1]) || 'details'}`) }]
    : [{ label }];

  return (
    <Breadcrumb className="min-w-0">
      <BreadcrumbList className="flex-nowrap">
        {crumbs.map((crumb, index) => (
          <Fragment key={crumb.label + index}>
            {index > 0 && <BreadcrumbSeparator />}
            <BreadcrumbItem className={index < crumbs.length - 1 ? "shrink-0" : "min-w-0"}>
              {crumb.href ? (
                <BreadcrumbLink asChild>
                  <Link href={crumb.href} className="whitespace-nowrap">{crumb.label}</Link>
                </BreadcrumbLink>
              ) : (
                <BreadcrumbPage className="truncate font-medium">{crumb.label}</BreadcrumbPage>
              )}
            </BreadcrumbItem>
          </Fragment>
        ))}
      </BreadcrumbList>
    </Breadcrumb>
  );
}

function AccountMenu() {
  const t = useTranslations();
  const locale = useLocale();
  const { showAlert: alert } = useApp();
  const { status } = useSession();
  const updateQuery = useQueryParams();
  const queryClient = useQueryClient();
  const logoutMutation = useLogOut();

  const { data, isLoading, error, isError } = useQuery(userQueries.me(status));

  useEffect(() => {
    if (!isError) return;
    alert(error?.status || 500, error?.message || t('shell.navbar.errors.loadFailed'));
  }, [isError, alert, error, t]);

  const handleLogout = (event) => {
    event.preventDefault();
    if (logoutMutation.isPending) return;

    // mutateAsync, not mutate(…, { onSuccess }): signing out unmounts this menu (status flips to
    // unauthenticated) before the mutation resolves, and React Query drops callbacks of an unmounted mutate.
    logoutMutation.mutateAsync().then(
      ({ revoked }) => {
        // Full page load to the landing page: drops React Query, the router cache (which still
        // holds /home and the signed-in `/` redirect) and this history entry.
        leaveSignedOut(queryClient, {
          target: LANDING_PATH,
          notice: revoked ? null : {
            status: 503,
            message: t('shell.navbar.errors.signedOutOffline'),
          },
        });
      },
      (error) => {
        alert(error.status || 500, error.message || t('shell.navbar.errors.signOutFailed'));
      }
    );
  };

  const name = data?.username || data?.email || t('shell.navbar.menu.account');
  const progress = levelProgress(data);
  // Counted figures: null until /me answers, so they show at once and only a reward makes them move.
  const shownPoints = useCountUp(data ? Number(data.points) || 0 : null);
  const shownExp = useCountUp(data ? progress.exp : null) ?? progress.exp;
  const shownToNext = useCountUp(data ? progress.toNext : null) ?? progress.toNext;
  const points = formatPoints(shownPoints ?? data?.points, locale);
  const isMobile = useIsMobile();
  const pathname = usePathname() || '/';
  const [sheetOpen, setSheetOpen] = useState(false);
  const isCurrent = (href) => pathname === href || pathname.startsWith(`${href}/`);
  const signingOut = logoutMutation.isPending;

  const triggerButton = (
    <Button
      variant="ghost"
      className="h-9 gap-2 px-1.5 sm:px-2 data-[state=open]:bg-accent"
    >
      {/* No aria-label: the accessible name must contain the visible text (WCAG 2.5.3),
          so the name, level and points are read as shown, then "Account menu". */}
      <Avatar className="size-7 rounded-md">
        <AvatarImage src={data?.image || undefined} alt="" />
        <AvatarFallback className="rounded-md bg-primary-soft text-xs font-semibold text-primary-soft-foreground">
          {initials(name)}
        </AvatarFallback>
      </Avatar>
      <span className="sr-only sm:hidden">{name}</span>
      <span className="hidden max-w-[10rem] flex-col items-start gap-0.5 leading-tight sm:flex">
        {isLoading ? (
          // Level and points are unknown until /me answers: no placeholder "Lv 1 · 0 pts".
          <>
            <Skeleton className="h-3.5 w-20" />
            <Skeleton className="h-3 w-14" />
          </>
        ) : (
          <>
            <span className="max-w-full truncate text-[13px] font-medium">{name}</span>
            {data ? (
              <span className="flex items-center gap-1 text-xs text-muted-foreground tabular">
                <span className="font-semibold text-xp">{t('shell.level.badge', { level: Number(data.level) || 1 })}</span>
                <span aria-hidden="true">·</span>
                <LuCoins className="size-3 text-warning" aria-hidden="true" />
                {t('shell.level.points', { points })}
              </span>
            ) : (
              <span className="text-xs text-muted-foreground">{t('shell.navbar.stats.unavailable')}</span>
            )}
          </>
        )}
      </span>
      <LuChevronsUpDown className="hidden size-3.5 text-muted-foreground sm:block" aria-hidden="true" />
      <span className="sr-only">{t('shell.navbar.menu.accountMenu')}</span>
    </Button>
  );

  // Who is signed in, level progress and the points balance (links to the wallet).
  const summary = (
    <div className="space-y-3">
      {/* Until /me answers there is no name or email: the same rows as skeletons, not "-". */}
      <div className="flex items-center gap-3" aria-busy={isLoading || undefined}>
        {isLoading ? (
          <>
            <Skeleton className="size-10 shrink-0 rounded-full" />
            <span className="grid min-w-0 flex-1 gap-1.5">
              <Skeleton className="h-4 w-28" />
              <Skeleton className="h-3 w-40 max-w-full" />
            </span>
          </>
        ) : (
          <>
            <Avatar className="size-10 rounded-full border border-border/60 shadow-xs">
              <AvatarImage src={data?.image || undefined} alt="" />
              <AvatarFallback className="rounded-full bg-primary-soft text-sm font-semibold text-primary-soft-foreground">
                {initials(name)}
              </AvatarFallback>
            </Avatar>
            <span className="grid min-w-0 flex-1 leading-tight">
              <span className="truncate text-sm font-semibold text-foreground">{data?.username || data?.name || '-'}</span>
              <span className="truncate text-xs text-muted-foreground">{data?.email || '-'}</span>
            </span>
          </>
        )}
      </div>

      {/* /me failed: say so instead of a made-up "Lv 1 · 0 pts · Max level". */}
      {!data ? (
        isLoading ? <Skeleton className="h-20 w-full rounded-xl" /> : (
          <p className="rounded-xl border border-border/50 bg-muted/40 p-2.5 text-xs text-muted-foreground">
            {t('shell.navbar.stats.loadFailed')}
          </p>
        )
      ) : (
      <div className="rounded-xl border border-border/50 bg-muted/40 p-2.5 transition-colors">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 tabular text-xs font-semibold text-xp">
            <LuTrophy className="size-3.5 shrink-0" aria-hidden="true" />
            {t('shell.level.badge', { level: progress.level })}
            {progress.title && (
              <span className="max-w-[90px] truncate font-sans text-xs font-normal text-muted-foreground">
                · {progress.title}
              </span>
            )}
          </span>
          <Link
            href="/orders"
            className="inline-flex items-center gap-1 tabular text-xs font-semibold text-warning hover:underline"
          >
            <LuCoins className="size-3.5 shrink-0" aria-hidden="true" />
            {t('shell.level.points', { points })}
          </Link>
        </div>

        <ExpBar
          percent={progress.percent}
          isMax={progress.isMax}
          label={t('shell.navbar.stats.progress', { level: progress.level, percent: progress.percent })}
          className="my-2"
        />

        <div className="flex items-center justify-between tabular text-xs text-muted-foreground">
          <span>{t('shell.level.exp', { exp: shownExp.toLocaleString(locale) })}</span>
          <span>
            {progress.isMax ? t('shell.level.maxLevel') : t('shell.navbar.stats.toNext', { exp: shownToNext.toLocaleString(locale), level: progress.nextLevel })}
          </span>
        </div>
      </div>
      )}
    </div>
  );

  const openFeedback = () => updateQuery({ modal: 'feedback' });
  const logoutLabel = signingOut ? t('shell.navbar.menu.signingOut') : t('shell.navbar.menu.logOut');
  const LogoutIcon = signingOut ? LuLoaderCircle : LuLogOut;

  if (isMobile) {
    const row = "flex h-12 w-full items-center gap-3 rounded-lg px-3 text-left text-sm font-medium text-foreground transition-colors hover:bg-muted active:bg-accent aria-[current=page]:bg-primary-soft aria-[current=page]:text-primary-soft-foreground [&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:text-muted-foreground aria-[current=page]:[&>svg]:text-primary-soft-foreground";
    const close = () => setSheetOpen(false);

    return (
      <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
        <SheetTrigger asChild>
          {triggerButton}
        </SheetTrigger>

        <SheetContent side="bottom" showCloseButton={false} className="flex max-h-[85dvh] flex-col gap-0 rounded-t-2xl border-t bg-background p-0">
          <div className="mx-auto my-2.5 h-1 w-10 shrink-0 rounded-full bg-muted-foreground/30" aria-hidden="true" />
          <SheetHeader className="sr-only">
            <SheetTitle>{t('shell.navbar.menu.accountMenu')}</SheetTitle>
            <SheetDescription>{t('shell.navbar.menu.accountMenuDescription')}</SheetDescription>
          </SheetHeader>

          <div className="border-b px-4 pb-4">{summary}</div>

          <nav aria-label={t('shell.navbar.menu.account')} className="min-h-0 flex-1 overflow-y-auto p-2">
            {MENU_GROUPS.map((group, index) => (
              <Fragment key={group.id}>
                {index > 0 && <Separator className="my-1.5" />}
                <ul className="list-none" aria-label={t(group.msg)}>
                  {group.links.map(({ href, msg, icon: Icon }) => (
                    <li key={href}>
                      <Link href={href} onClick={close} className={row} aria-current={isCurrent(href) ? 'page' : undefined}>
                        <Icon aria-hidden="true" />
                        {t(msg)}
                      </Link>
                    </li>
                  ))}
                  {group.feedback && (
                    <li>
                      <button type="button" className={row} onClick={() => { close(); openFeedback(); }}>
                        <LuMessageSquareText aria-hidden="true" />
                        {t('shell.navbar.menu.sendFeedback')}
                      </button>
                    </li>
                  )}
                </ul>
              </Fragment>
            ))}
          </nav>

          <div className="border-t p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            {/* Signing out is undone by signing in again: an outline button, no confirm step. */}
            <Button
              variant="outline"
              className="h-11 w-full text-destructive hover:bg-destructive-soft hover:text-destructive"
              onClick={(event) => {
                close();
                handleLogout(event);
              }}
              disabled={signingOut}
            >
              <LogoutIcon className={signingOut ? 'animate-spin' : undefined} aria-hidden="true" />
              {logoutLabel}
            </Button>
          </div>
        </SheetContent>
      </Sheet>
    );
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        {triggerButton}
      </DropdownMenuTrigger>

      <DropdownMenuContent align="end" className="w-72 sm:w-80 p-1.5 border-border/80">
        <DropdownMenuLabel className="p-2 font-normal">{summary}</DropdownMenuLabel>
        {MENU_GROUPS.map((group) => (
          <Fragment key={group.id}>
            <DropdownMenuSeparator className="my-1" />
            <DropdownMenuGroup aria-label={t(group.msg)}>
              {group.links.map(({ href, msg, icon: Icon }) => (
                <DropdownMenuItem key={href} asChild className="rounded-lg px-2.5 py-2 text-sm cursor-pointer">
                  <Link
                    href={href}
                    aria-current={isCurrent(href) ? 'page' : undefined}
                    className="aria-[current=page]:bg-accent aria-[current=page]:font-medium"
                  >
                    <Icon className="size-4 text-muted-foreground" aria-hidden="true" />
                    <span>{t(msg)}</span>
                  </Link>
                </DropdownMenuItem>
              ))}
              {group.feedback && (
                <DropdownMenuItem onSelect={openFeedback} className="rounded-lg px-2.5 py-2 text-sm cursor-pointer">
                  <LuMessageSquareText className="size-4 text-muted-foreground" aria-hidden="true" />
                  <span>{t('shell.navbar.menu.sendFeedback')}</span>
                </DropdownMenuItem>
              )}
            </DropdownMenuGroup>
          </Fragment>
        ))}
        <DropdownMenuSeparator className="my-1" />
        <DropdownMenuItem
          variant="destructive"
          onSelect={handleLogout}
          disabled={signingOut}
          className="rounded-lg px-2.5 py-2 text-sm cursor-pointer"
        >
          <LogoutIcon className={cn("size-4", signingOut ? 'animate-spin' : undefined)} aria-hidden="true" />
          <span>{logoutLabel}</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function ThemeToggle() {
  const t = useTranslations('shell.navbar.theme');
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === 'dark';

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={toggleTheme}
          aria-label={isDark ? t('light') : t('dark')}
          className="size-8 text-muted-foreground hover:text-foreground"
        >
          {isDark ? <LuSun className="size-4 text-warning" /> : <LuMoon className="size-4" />}
        </Button>
      </TooltipTrigger>
      <TooltipContent side="bottom">
        {isDark ? t('light') : t('dark')}
      </TooltipContent>
    </Tooltip>
  );
}

export default function Navbar() {
  const t = useTranslations('shell.navbar');
  const { status } = useSession();

  return (
    <header className="sticky top-0 z-20 flex h-12 w-full shrink-0 items-center gap-2 border-b border-border/80 bg-background px-3 sm:px-4">
      <Tooltip>
        <TooltipTrigger asChild>
          <SidebarTrigger className="-ml-1 size-8 text-muted-foreground hover:text-foreground" />
        </TooltipTrigger>
        <TooltipContent side="bottom" className="flex items-center gap-2">
          {t('toggleSidebar')}
          <KbdGroup><Kbd>Ctrl</Kbd><Kbd>B</Kbd></KbdGroup>{/* i18n-ignore: key names */}
        </TooltipContent>
      </Tooltip>
      <Separator orientation="vertical" className="mr-1 data-[orientation=vertical]:h-4" />
      <PageBreadcrumb />

      <div className="ml-auto flex items-center gap-1.5 sm:gap-2">
        <LocaleSwitcher variant="ghost" size="sm" />
        <ThemeToggle />
        {status === 'authenticated' && <NotificationCenter />}
        {status === 'authenticated' && <MessagesNavButton />}
        {status === 'loading' && (
          <div className="flex items-center gap-1.5 sm:gap-2" aria-hidden="true">
            <Skeleton className="size-8 rounded-md" />
            <Skeleton className="size-8 rounded-md" />
            <Skeleton className="h-8 w-28 rounded-md" />
          </div>
        )}
        {status === 'authenticated' && <AccountMenu />}
        {status === 'unauthenticated' && (
          <Button asChild size="sm">
            <Link href="/auth"><LuLogIn />{t('signIn')}</Link>
          </Button>
        )}
      </div>
    </header>
  );
}
