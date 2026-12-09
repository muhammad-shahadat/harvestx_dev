import { useState } from 'react';
import { History, Settings } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import DataTable from '@/components/common/DataTable';
import DateTime from '@/components/common/DateTime';
import EmptyState from '@/components/common/EmptyState';
import PageHeader from '@/components/common/PageHeader';
import { Button } from '@/components/ui/button';
import { useBusinessSettings } from '@/features/admin/catalogueApi';
import SettingChangeDialog from '@/features/admin/components/SettingChangeDialog';
import SettingValue from '@/features/admin/components/SettingValue';
import SettingVersionsDialog from '@/features/admin/components/SettingVersionsDialog';
import { SETTING_RULES } from '@/features/admin/settingRules';
import { toLocaleDigits } from '@/lib/format';
import { useLang } from '@/hooks/useLang';

/** /admin/settings: each business setting with its current value. "Change" asks for the new value and a reason. */
export default function AdminSettingsPage() {
  const { t } = useTranslation();
  const lang = useLang();
  const settings = useBusinessSettings();
  const [changing, setChanging] = useState(null);
  const [historyKey, setHistoryKey] = useState(null);

  const columns = [
    {
      id: 'setting',
      header: t('catalogue.settings.setting'),
      cell: ({ row }) => (
        <div className="min-w-0">
          <p className="font-medium">{t(`catalogue.settings.keys.${row.original.key}`, { defaultValue: row.original.key })}</p>
          <p className="break-all text-sm text-muted-foreground">{row.original.key}</p>
        </div>
      ),
    },
    { id: 'value', header: t('catalogue.settings.current'), cell: ({ row }) => <SettingValue value={row.original.value} /> },
    { id: 'version', header: t('catalogue.settings.versionShort'), cell: ({ row }) => toLocaleDigits(row.original.version, lang) },
    { id: 'since', header: t('catalogue.settings.since'), cell: ({ row }) => <DateTime value={row.original.effective_from} /> },
    {
      id: 'actions',
      header: t('catalogue.actions'),
      cell: ({ row }) => (
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="outline" className="h-11 md:h-10" onClick={() => setHistoryKey(row.original.key)}>
            <History className="size-4" aria-hidden="true" />
            {t('catalogue.settings.history')}
          </Button>
          {SETTING_RULES[row.original.key] && (
            <Button className="h-11 md:h-10" onClick={() => setChanging(row.original)}>
              {t('catalogue.settings.change')}
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader title={t('catalogue.settings.title')} subtitle={t('catalogue.settings.subtitle')} />
      <DataTable
        columns={columns}
        data={settings.data?.items}
        getRowId={(row) => row.key}
        isLoading={settings.isPending}
        error={settings.error}
        onRetry={settings.refetch}
        empty={<EmptyState icon={Settings} title={t('catalogue.settings.emptyTitle')} />}
      />
      {changing && <SettingChangeDialog key={changing.key} setting={changing} onClose={() => setChanging(null)} />}
      {historyKey && <SettingVersionsDialog settingKey={historyKey} onClose={() => setHistoryKey(null)} />}
    </div>
  );
}
