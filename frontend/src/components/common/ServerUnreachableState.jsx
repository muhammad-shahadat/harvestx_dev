import { useState } from 'react';
import { WifiOff } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import LoadingButton from '@/components/common/LoadingButton';

/** Full-page "cannot reach the server" with a Retry button. `onRetry` may return a promise. */
export default function ServerUnreachableState({ onRetry }) {
  const { t } = useTranslation();
  const [pending, setPending] = useState(false);

  async function retry() {
    setPending(true);
    try {
      await onRetry();
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="flex min-h-svh flex-col items-center justify-center gap-4 px-4 text-center">
      <WifiOff className="size-14 text-muted-foreground" aria-hidden="true" />
      <h1 className="text-2xl font-semibold">{t('errors.serverUnreachable')}</h1>
      <p className="max-w-md text-muted-foreground">{t('errors.network')}</p>
      <LoadingButton className="h-11" pending={pending} onClick={retry}>
        {t('common.retry')}
      </LoadingButton>
    </div>
  );
}
