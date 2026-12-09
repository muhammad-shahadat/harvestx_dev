import { useTranslation } from 'react-i18next';
import DateTime from '@/components/common/DateTime';
import KeyValueList from '@/components/common/KeyValueList';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';

/** Values are shown as text only (never as HTML), formatted JSON. */
function Values({ title, value }) {
  const { t } = useTranslation();
  return (
    <section className="space-y-2">
      <h3 className="text-sm font-medium">{title}</h3>
      {value == null ? (
        <p className="text-sm text-muted-foreground">{t('admin.audit.noValues')}</p>
      ) : (
        <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-muted p-3 text-sm">
          {JSON.stringify(value, null, 2)}
        </pre>
      )}
    </section>
  );
}

/** One audit entry: who, what, and the values before and after. */
export default function AuditEntrySheet({ entry, onClose }) {
  const { t } = useTranslation();
  return (
    <Sheet open={Boolean(entry)} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
        {entry && (
          <>
            <SheetHeader>
              <SheetTitle className="break-all">{entry.action}</SheetTitle>
              <SheetDescription>
                <DateTime value={entry.created_at} />
              </SheetDescription>
            </SheetHeader>
            <div className="space-y-4 px-4 pb-6">
              <KeyValueList
                items={[
                  { label: t('admin.audit.actor'), value: entry.actor_name ?? t(`admin.audit.actorTypes.${entry.actor_type}`, { defaultValue: entry.actor_type }) },
                  { label: t('admin.audit.entityType'), value: t(`admin.audit.entityTypes.${entry.entity_type}`, { defaultValue: entry.entity_type }) },
                  { label: t('admin.audit.entityId'), value: <span className="break-all">{entry.entity_id}</span> },
                  { label: t('admin.audit.reason'), value: entry.reason },
                  { label: t('admin.audit.ip'), value: entry.ip },
                ]}
              />
              <Values title={t('admin.audit.before')} value={entry.old_values} />
              <Values title={t('admin.audit.after')} value={entry.new_values} />
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
