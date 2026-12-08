import { Link } from 'react-router';
import { Sprout, ShoppingBasket, Truck, MapPin } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { useAuthStore } from '@/stores/authStore';
import RedirectByRole from '@/routes/RedirectByRole';
import { PageSkeleton } from '@/components/common/Skeletons';

const POINTS = [
  { icon: MapPin, key: 'district' },
  { icon: ShoppingBasket, key: 'bulk' },
  { icon: Truck, key: 'delivery' },
];
const STEPS = ['one', 'two', 'three'];

/** `/`: signed-in users go to their home; everyone else sees what HarvestX is and two ways to start. */
export default function LandingPage() {
  const { t } = useTranslation();
  const status = useAuthStore((s) => s.status);

  if (status === 'loading') return <PageSkeleton />;
  if (status === 'authenticated') return <RedirectByRole />;

  return (
    <div className="space-y-12 py-6 md:py-10">
      <section className="mx-auto max-w-2xl space-y-6 text-center">
        <h1 className="text-2xl font-semibold md:text-3xl">{t('landing.title')}</h1>
        <p className="text-lg text-muted-foreground">{t('landing.subtitle')}</p>
        <div className="flex flex-col justify-center gap-3 sm:flex-row">
          <Button asChild className="h-11">
            <Link to="/register">
              <Sprout className="size-5" aria-hidden="true" />
              {t('landing.ctaFarmer')}
            </Link>
          </Button>
          <Button asChild variant="outline" className="h-11">
            <Link to="/register">
              <ShoppingBasket className="size-5" aria-hidden="true" />
              {t('landing.ctaBuyer')}
            </Link>
          </Button>
        </div>
        <p className="text-sm text-muted-foreground">
          {t('landing.haveAccount')}{' '}
          <Link to="/login" className="font-medium text-primary underline-offset-4 hover:underline">
            {t('auth.login')}
          </Link>
        </p>
      </section>

      <section className="grid gap-4 md:grid-cols-3" aria-label={t('landing.whatTitle')}>
        {POINTS.map(({ icon: Icon, key }) => (
          <Card key={key}>
            <CardContent className="space-y-2">
              <Icon className="size-6 text-primary" aria-hidden="true" />
              <h2 className="text-lg font-semibold">{t(`landing.points.${key}.title`)}</h2>
              <p className="text-muted-foreground">{t(`landing.points.${key}.text`)}</p>
            </CardContent>
          </Card>
        ))}
      </section>

      <section className="space-y-4">
        <h2 className="text-lg font-semibold">{t('landing.stepsTitle')}</h2>
        <ol className="grid gap-4 md:grid-cols-3">
          {STEPS.map((key, index) => (
            <li key={key} className="flex gap-4 rounded-xl border bg-card p-4 shadow-sm">
              <span
                className="flex size-9 shrink-0 items-center justify-center rounded-full bg-secondary font-semibold text-secondary-foreground"
                aria-hidden="true"
              >
                {t('landing.stepNumber', { n: index + 1 })}
              </span>
              <div className="space-y-1">
                <h3 className="font-semibold">{t(`landing.steps.${key}.title`)}</h3>
                <p className="text-muted-foreground">{t(`landing.steps.${key}.text`)}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
