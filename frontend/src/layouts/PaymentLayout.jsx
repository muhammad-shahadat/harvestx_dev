import { Outlet } from 'react-router';
import LanguageSwitch from '@/components/common/LanguageSwitch';
import ThemeToggle from '@/components/common/ThemeToggle';
import { Toaster } from '@/components/ui/sonner';

/** The secure payment page: no app navigation, so nothing pulls the buyer away in the middle of paying. */
export default function PaymentLayout() {
  return (
    <div className="flex min-h-svh flex-col bg-background">
      <div className="flex justify-end gap-2 px-4 py-3 md:px-6">
        <LanguageSwitch />
        <ThemeToggle />
      </div>
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 pb-10">
        <Outlet />
      </main>
      <Toaster />
    </div>
  );
}
