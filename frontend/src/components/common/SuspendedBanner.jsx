import { Link } from 'react-router';
import { TriangleAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';

/** Warning banner under the top bar for a suspended account. Links to /account/suspended. */
export default function SuspendedBanner() {
  const { t } = useTranslation();
  return (
    <div role="status" className="border-b border-warning/30 bg-warning-bg text-warning">
      <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-3 md:px-6">
        <TriangleAlert className="size-5 shrink-0" aria-hidden="true" />
        <p className="flex-1 text-sm">{t('account.suspendedBanner')}</p>
        <Link to="/account/suspended" className="min-h-11 content-center text-sm font-medium underline">
          {t('account.suspendedMore')}
        </Link>
      </div>
    </div>
  );
}
