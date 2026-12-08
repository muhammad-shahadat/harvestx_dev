import { Link, Outlet } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Toaster } from '@/components/ui/sonner';
import LanguageSwitch from '@/components/common/LanguageSwitch';
import ThemeToggle from '@/components/common/ThemeToggle';
import TopProgressBar from '@/components/common/TopProgressBar';
import Logo from '@/layouts/Logo';

/** Pages anyone can open: landing, login, register. */
export default function PublicLayout() {
  const { t } = useTranslation();
  return (
    <div className="flex min-h-svh flex-col bg-background">
      <TopProgressBar />
      <header className="sticky top-0 z-40 border-b bg-card">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-2 px-4 md:px-6">
          <Logo />
          <div className="flex items-center gap-2">
            <LanguageSwitch />
            <ThemeToggle />
            <Button asChild className="hidden h-11 sm:inline-flex">
              <Link to="/login">{t('auth.login')}</Link>
            </Button>
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 md:px-6">
        <Outlet />
      </main>
      <footer className="border-t bg-card">
        <p className="mx-auto max-w-6xl px-4 py-4 text-sm text-muted-foreground md:px-6">{t('common.tagline')}</p>
      </footer>
      <Toaster />
    </div>
  );
}
