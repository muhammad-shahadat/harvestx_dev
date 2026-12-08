import { Link } from 'react-router';
import { SearchX } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';

/** For 404. Another user's record is also a 404. */
export default function NotFoundState() {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col items-center gap-3 px-4 py-16 text-center">
      <SearchX className="size-12 text-muted-foreground" aria-hidden="true" />
      <h1 className="text-2xl font-semibold">{t('errors.notFoundTitle')}</h1>
      <p className="max-w-md text-muted-foreground">{t('errors.notFound')}</p>
      <Button asChild className="h-11">
        <Link to="/">{t('common.goHome')}</Link>
      </Button>
    </div>
  );
}
