import { NavLink, Outlet } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Toaster } from '@/components/ui/sonner';
import NotificationBell from '@/components/common/NotificationBell';
import LanguageSwitch from '@/components/common/LanguageSwitch';
import SuspendedBanner from '@/components/common/SuspendedBanner';
import ThemeToggle from '@/components/common/ThemeToggle';
import TopProgressBar from '@/components/common/TopProgressBar';
import Logo from '@/layouts/Logo';
import UserMenu from '@/layouts/UserMenu';
import { useChatSocket } from '@/features/chat/useChatSocket';
import { useNotificationSocket } from '@/features/notifications/useNotificationSocket';
import { useAuthStore } from '@/stores/authStore';
import { APP_TABS } from '@/lib/navigation';
import { homePathForRole } from '@/lib/roleHome';
import { cn } from '@/lib/utils';

/** Buyer, farmer and general user: top bar, bottom tabs on mobile, left sidebar from `lg`. */
export default function AppLayout() {
  const { t } = useTranslation();
  const user = useAuthStore((s) => s.user);
  const tabs = APP_TABS[user?.role] ?? [];
  useNotificationSocket();
  useChatSocket();

  return (
    <div className="min-h-svh bg-background">
      <TopProgressBar />
      <header className="sticky top-0 z-40 border-b bg-card">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-2 px-4 md:px-6">
          <Logo to={homePathForRole(user?.role)} />
          <div className="flex items-center gap-2">
            <NotificationBell />
            <LanguageSwitch />
            <ThemeToggle />
            <UserMenu />
          </div>
        </div>
      </header>
      {user?.account_status === 'suspended' && <SuspendedBanner />}

      <div className="mx-auto flex max-w-6xl">
        <aside className="sticky top-16 hidden h-[calc(100svh-4rem)] w-56 shrink-0 border-e p-4 lg:block">
          <nav aria-label={t('nav.main')} className="space-y-1">
            {tabs.map(({ to, label, icon: Icon, end }) => (
              <NavLink
                key={to}
                to={to}
                end={end}
                className={({ isActive }) =>
                  cn(
                    'flex min-h-11 items-center gap-3 rounded-lg px-3 text-base transition-colors hover:bg-accent',
                    isActive && 'bg-secondary font-medium text-secondary-foreground',
                  )
                }
              >
                <Icon className="size-6" aria-hidden="true" />
                {t(label)}
              </NavLink>
            ))}
          </nav>
        </aside>
        <main className="min-w-0 flex-1 px-4 py-6 pb-24 md:px-6 lg:pb-6">
          <Outlet />
        </main>
      </div>

      <nav
        aria-label={t('nav.main')}
        className="fixed inset-x-0 bottom-0 z-40 flex border-t bg-card pb-[env(safe-area-inset-bottom)] lg:hidden"
      >
        {tabs.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) =>
              cn(
                'flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 px-1 text-sm text-muted-foreground',
                isActive && 'font-medium text-primary',
              )
            }
          >
            <Icon className="size-6" aria-hidden="true" />
            <span className="max-w-full truncate">{t(label)}</span>
          </NavLink>
        ))}
      </nav>
      <Toaster />
    </div>
  );
}
