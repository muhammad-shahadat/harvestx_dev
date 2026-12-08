import { TriangleAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { getErrorMessage } from '@/lib/errors';
import { cn } from '@/lib/utils';

/** Message from the error, with a "Try again" button that calls `onRetry` (usually `refetch`). */
export default function ErrorState({ error, onRetry, className }) {
  const { t } = useTranslation();
  return (
    <div
      role="alert"
      className={cn('flex flex-col items-center gap-3 px-4 py-12 text-center', className)}
    >
      <TriangleAlert className="size-10 text-destructive-text" aria-hidden="true" />
      <p className="max-w-md text-base">{getErrorMessage(error, t)}</p>
      {onRetry && (
        <Button className="h-11" variant="outline" onClick={() => onRetry()}>
          {t('common.retry')}
        </Button>
      )}
    </div>
  );
}
