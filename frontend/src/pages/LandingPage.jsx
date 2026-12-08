import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { useAuthStore } from '@/stores/authStore';
import RedirectByRole from '@/routes/RedirectByRole';
import { PageSkeleton } from '@/components/common/Skeletons';

/** `/`: signed-in users go to their home; everyone else sees the welcome page. */
export default function LandingPage() {
  const { t } = useTranslation();
  const status = useAuthStore((s) => s.status);

  if (status === 'loading') return <PageSkeleton />;
  if (status === 'authenticated') return <RedirectByRole />;

  return (
    <section className="mx-auto max-w-2xl space-y-6 py-10 text-center">
      <h1 className="text-2xl font-semibold md:text-3xl">{t('landing.title')}</h1>
      <p className="text-lg text-muted-foreground">{t('landing.subtitle')}</p>
      <div className="flex flex-col justify-center gap-3 sm:flex-row">
        <Button asChild className="h-11">
          <Link to="/browse">{t('nav.browse')}</Link>
        </Button>
        <Button asChild variant="outline" className="h-11">
          <Link to="/login">{t('auth.login')}</Link>
        </Button>
      </div>
    </section>
  );
}
