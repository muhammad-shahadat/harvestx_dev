import { Inbox } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';

/** Icon, title, one line of help and an optional action (a Button). */
export default function EmptyState({ icon: Icon = Inbox, title, description, action, className }) {
  const { t } = useTranslation();
  return (
    <div className={cn('flex flex-col items-center gap-3 px-4 py-12 text-center', className)}>
      <Icon className="size-10 text-muted-foreground" aria-hidden="true" />
      <p className="text-lg font-semibold">{title ?? t('common.empty')}</p>
      {description && <p className="max-w-md text-sm text-muted-foreground">{description}</p>}
      {action}
    </div>
  );
}
