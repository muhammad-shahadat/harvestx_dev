import { Link } from 'react-router';
import { Sprout } from 'lucide-react';
import { useTranslation } from 'react-i18next';

/** App name with a leaf icon; the name hides on very narrow screens to leave room for the buttons. */
export default function Logo({ to = '/' }) {
  const { t } = useTranslation();
  return (
    <Link to={to} className="flex min-h-11 items-center gap-2 font-semibold text-primary" aria-label={t('common.appName')}>
      <Sprout className="size-7" aria-hidden="true" />
      <span className="hidden text-xl min-[420px]:inline">{t('common.appName')}</span>
    </Link>
  );
}
