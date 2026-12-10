import { Link } from 'react-router';
import { ArrowLeft } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';

/** Title, optional subtitle and badge, back link on mobile, actions on the right. */
export default function PageHeader({ title, subtitle, backTo, badge, actions, className }) {
  const { t } = useTranslation();
  return (
    <header className={cn('space-y-2', className)}>
      {backTo && (
        <Link
          to={backTo}
          className="inline-flex min-h-11 items-center gap-1 text-sm text-primary md:hidden"
        >
          <ArrowLeft className="size-5" aria-hidden="true" />
          {t('common.back')}
        </Link>
      )}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold md:text-3xl">{title}</h1>
            {badge}
          </div>
          {subtitle && <p className="text-sm text-muted-foreground">{subtitle}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </header>
  );
}
