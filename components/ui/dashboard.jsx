'use client';
import SignInLink from "@/components/auth/signInLink";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";
import { LogoMark, LogoWordmark } from "@/components/ui/logo";
import { usePathname } from "@/i18n/navigation";

import { useLogoutState } from "@/components/auth/logoutStatus";
import { useSession } from "next-auth/react";
import { useQueryParams } from "@/router/useQueryParams";

import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSkeleton,
  SidebarRail,
  useSidebar,
} from "@/components/shadcn/sidebar";

import {
  LuHouse,
  LuCode,
  LuLibrary,
  LuMap,
  LuNewspaper,
  LuContact,
  LuTrophy,
  LuInfo,
  LuMessageSquareText,
  LuSettings,
  LuCircleHelp,
  LuLogIn,
} from "react-icons/lu";

const NAVIGATION = [
  {
    title: 'workspace', // i18n-ignore: message key
    items: [
      { name: 'navigation.home', value: 'home', icon: LuHouse, access: 'auth' },
      { name: 'shell.sidebar.learning', value: 'learning', icon: LuCode, access: 'auth' },
      { name: 'navigation.courses', value: 'course', icon: LuLibrary, access: 'public' },
    ]
  },
  {
    title: 'resources', // i18n-ignore: message key
    items: [
      { name: 'navigation.roadmap', value: 'roadmap', icon: LuMap, access: 'public' },
      { name: 'navigation.blog', value: 'blog', icon: LuNewspaper, access: 'public' },
      { name: 'navigation.about', value: 'about', icon: LuInfo, access: 'public' },
    ]
  },
  {
    title: 'community', // i18n-ignore: message key
    items: [
      { name: 'navigation.contacts', value: 'contact', icon: LuContact, access: 'auth' },
      { name: 'navigation.ranking', value: 'ranking', icon: LuTrophy, access: 'auth' },
    ]
  },
];

function hrefFor(value, session) {
  if (value === 'home') return session ? '/home' : '/';
  return `/${value}`;
}

export default function Dashboard() {
  const logout = useLogoutState();
  const t = useTranslations();
  const { data, status } = useSession();
  const session = !logout && data?.user ? data : null;
  const pathname = usePathname();
  const updateQuery = useQueryParams();
  const { isMobile, setOpenMobile } = useSidebar();

  const menus = session
    ? NAVIGATION
    : NAVIGATION
      .map((section) => ({
        ...section,
        items: section.items.filter((item) => item.access === 'public')
      }))
      .filter((section) => section.items.length > 0);

  const isItemActive = (value) => {
    if (value === 'home') {
      return pathname === '/' || pathname === '/home';
    }
    return pathname === `/${value}` || pathname.startsWith(`/${value}/`);
  };

  // Phones: 44px rows and 16px text, a comfortable thumb target in the sheet.
  // Phone rows stay 40px tall (44px apart with the menu gap) at a slightly smaller type and icon.
  const hit = isMobile ? "h-10 text-[0.9375rem] [&>svg]:size-[1.125rem]" : undefined;

  // On phones the sidebar is a sheet; close it once a destination is picked.
  const closeOnMobile = () => {
    if (isMobile) setOpenMobile(false);
  };

  return (
    // role makes the aria-label count (a role-less div ignores it) and puts the sidebar in a landmark.
    // Learner sidebar on the card colour (the lavender sidebar tokens stay for admin): hover is the
    // muted tint, the current page a violet pill with a bar on its left edge.
    <Sidebar
      collapsible="icon"
      role="navigation"
      aria-label={t('shell.sidebar.label')}
      className="[--sidebar:var(--card)] [--sidebar-accent:var(--muted)] [--sidebar-accent-foreground:var(--foreground)] [--sidebar-border:var(--border)]"
    >
      <SidebarHeader className="h-12 justify-center border-b border-sidebar-border">
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton asChild className={cn("font-semibold", hit)} tooltip="CodeDev">
              <Link href={hrefFor('home', session)} onClick={closeOnMobile}>
                <LogoMark size={20} />
                <LogoWordmark />
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>

      <SidebarContent>
        {status === 'loading' ? (
          <SidebarGroup>
            <SidebarMenu>
              {['72%', '58%', '80%', '64%', '76%', '52%'].map((width, index) => (
                <SidebarMenuItem key={index}>
                  <SidebarMenuSkeleton showIcon width={width} />
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroup>
        ) : (
          menus.map((section) => (
            <SidebarGroup key={section.title} className="py-1 first:pt-2">
              <SidebarGroupLabel className="text-[0.6875rem] font-semibold tracking-wider uppercase text-muted-foreground">{t(`shell.sidebar.groups.${section.title}`)}</SidebarGroupLabel>
              <SidebarMenu>
                {section.items.map((item) => {
                  const active = isItemActive(item.value);
                  const Icon = item.icon;
                  return (
                    <SidebarMenuItem key={item.value}>
                      <SidebarMenuButton
                        asChild
                        isActive={active}
                        tooltip={t(item.name)}
                        className={cn(
                          "relative text-foreground/85 [&>svg]:text-muted-foreground hover:[&>svg]:text-foreground",
                          "data-[active=true]:bg-primary-soft data-[active=true]:font-semibold data-[active=true]:text-primary-soft-foreground data-[active=true]:[&>svg]:text-primary-ink",
                          "data-[active=true]:before:absolute data-[active=true]:before:inset-y-2 data-[active=true]:before:left-0 data-[active=true]:before:w-[3px] data-[active=true]:before:rounded-r-full data-[active=true]:before:bg-primary",
                          // Collapsed to icons: the pill alone marks the page, the edge bar read as a heavy border.
                          "group-data-[collapsible=icon]:before:hidden",
                          hit
                        )}
                      >
                        <Link
                          href={hrefFor(item.value, session)}
                          aria-current={active ? 'page' : undefined}
                          onClick={closeOnMobile}
                        >
                          <Icon />
                          <span>{t(item.name)}</span>
                        </Link>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  );
                })}
              </SidebarMenu>
            </SidebarGroup>
          ))
        )}
      </SidebarContent>

      <SidebarFooter className="border-t border-sidebar-border">
        <SidebarMenu>
          {session ? (
            <>
              <SidebarMenuItem>
                <SidebarMenuButton
                  className={hit}
                  tooltip={t('shell.navbar.menu.sendFeedback')}
                  onClick={() => {
                    closeOnMobile();
                    updateQuery({ modal: 'feedback' });
                  }}
                >
                  <LuMessageSquareText />
                  <span>{t('navigation.feedback')}</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
              <SidebarMenuItem>
                <SidebarMenuButton asChild isActive={isItemActive('help')} tooltip={t('navigation.help')} className={hit}>
                  <Link href="/help" onClick={closeOnMobile}>
                    <LuCircleHelp />
                    <span>{t('navigation.help')}</span>
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
              <SidebarMenuItem>
                <SidebarMenuButton asChild isActive={isItemActive('settings')} tooltip={t('navigation.settings')} className={hit}>
                  <Link href="/settings" onClick={closeOnMobile}>
                    <LuSettings />
                    <span>{t('navigation.settings')}</span>
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </>
          ) : status !== 'loading' && (
            <SidebarMenuItem>
              <SidebarMenuButton
                asChild
                tooltip={t('shell.navbar.signIn')}
                className={cn("bg-primary text-primary-foreground hover:bg-primary-hover hover:text-primary-foreground active:bg-primary-hover active:text-primary-foreground dark:text-white dark:hover:text-white", hit)}
              >
                <SignInLink onClick={closeOnMobile}>
                  <LuLogIn />
                  <span>{t('shell.navbar.signIn')}</span>
                </SignInLink>
              </SidebarMenuButton>
            </SidebarMenuItem>
          )}
        </SidebarMenu>
      </SidebarFooter>

      <SidebarRail />
    </Sidebar>
  );
}
