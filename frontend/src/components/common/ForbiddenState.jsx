import { Link } from 'react-router';
import { ShieldAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';

/** For 403: no permission. */
export default function ForbiddenState() {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col items-center gap-3 px-4 py-16 text-center">
      <ShieldAlert className="size-12 text-muted-foreground" aria-hidden="true" />
      <h1 className="text-2xl font-semibold">{t('errors.forbiddenTitle')}</h1>
      <p className="max-w-md text-muted-foreground">{t('errors.forbidden')}</p>
      <Button asChild className="h-11">
        <Link to="/">{t('common.goHome')}</Link>
      </Button>
    </div>
  );
}
