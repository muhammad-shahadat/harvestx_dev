import { NavLink, Outlet, useLocation } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Toaster } from '@/components/ui/sonner';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
  SidebarTrigger,
} from '@/components/ui/sidebar';
import NotificationBell from '@/components/common/NotificationBell';
import LanguageSwitch from '@/components/common/LanguageSwitch';
import ThemeToggle from '@/components/common/ThemeToggle';
import TopProgressBar from '@/components/common/TopProgressBar';
import Logo from '@/layouts/Logo';
import UserMenu from '@/layouts/UserMenu';
import { useNotificationSocket } from '@/features/notifications/useNotificationSocket';
import { useAccess } from '@/features/auth/useAccess';
import { visibleStaffNav } from '@/lib/navigation';
import { homePathForRole } from '@/lib/roleHome';

/** Admin and logistics: collapsible grouped sidebar (a sheet on mobile). Items follow the staff member's permissions. */
export default function StaffLayout() {
  const { t } = useTranslation();
  const { user, ready, can } = useAccess();
  const { pathname } = useLocation();
  useNotificationSocket();
  const groups = visibleStaffNav({ role: user?.role, can });

  const isActive = (item) => (item.end ? pathname === item.to : pathname.startsWith(item.to));

  return (
    <SidebarProvider>
      <TopProgressBar />
      <Sidebar collapsible="icon">
        <SidebarHeader>
          <Logo to={homePathForRole(user?.role)} />
        </SidebarHeader>
        <SidebarContent>
          {!ready && (
            <div className="space-y-2 p-3" aria-busy="true">
              <Skeleton className="h-8 w-full" />
              <Skeleton className="h-8 w-full" />
              <Skeleton className="h-8 w-full" />
            </div>
          )}
          {groups.map((group) => (
            <SidebarGroup key={group.group}>
              <SidebarGroupLabel>{t(group.group)}</SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  {group.items.map((item) => (
                    <SidebarMenuItem key={item.to}>
                      <SidebarMenuButton asChild isActive={isActive(item)} tooltip={t(item.label)} className="min-h-11">
                        <NavLink to={item.to} end={item.end}>
                          <item.icon aria-hidden="true" />
                          <span>{t(item.label)}</span>
                        </NavLink>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  ))}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          ))}
        </SidebarContent>
        <SidebarRail />
      </Sidebar>
      <SidebarInset>
        <header className="sticky top-0 z-30 flex h-16 items-center gap-2 border-b bg-card px-4 md:px-6">
          <SidebarTrigger className="size-11" aria-label={t('nav.toggleMenu')} />
          <div className="flex-1" />
          <NotificationBell />
          <LanguageSwitch />
          <ThemeToggle />
          <UserMenu />
        </header>
        <main className="min-w-0 flex-1 px-4 py-6 md:px-6">
          <Outlet />
        </main>
      </SidebarInset>
      <Toaster />
    </SidebarProvider>
  );
}
