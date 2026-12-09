import { Wheat } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import CropAliases from '@/features/admin/components/CropAliases';
import { ActiveBadge, NameFields, SwitchField } from '@/features/admin/components/CrudFields';
import SimpleCrudPage from '@/features/admin/components/SimpleCrudPage';
import { useAdminCrops, useCreateCrop, useUpdateCrop } from '@/features/admin/catalogueApi';
import { cropSchema, savePatch } from '@/features/admin/catalogueSchemas';
import { usePageParams } from '@/features/admin/usePage';
import { useLang } from '@/hooks/useLang';
import { pickName } from '@/lib/format';

/** /admin/crops: the crop list, with inactive ones. Add and edit in a sheet; aliases as chips. */
export default function AdminCropsPage() {
  const { t } = useTranslation();
  const lang = useLang();
  const crops = useAdminCrops(usePageParams());
  const create = useCreateCrop();
  const update = useUpdateCrop();

  const columns = [
    {
      id: 'name',
      header: t('catalogue.name'),
      cell: ({ row }) => (
        <div className="min-w-0">
          <p className="font-medium">{pickName(row.original, lang)}</p>
          <p className="text-sm text-muted-foreground">{lang === 'bn' ? row.original.name_en : row.original.name_bn}</p>
        </div>
      ),
    },
    {
      id: 'aliases',
      header: t('catalogue.crops.aliases'),
      cell: ({ row }) => row.original.aliases.map((a) => a.alias).join(', ') || '—',
    },
    { id: 'status', header: t('catalogue.status'), cell: ({ row }) => <ActiveBadge active={row.original.is_active} /> },
  ];

  return (
    <SimpleCrudPage
      title={t('catalogue.crops.title')}
      subtitle={t('catalogue.crops.subtitle')}
      addLabel={t('catalogue.crops.add')}
      query={crops}
      columns={columns}
      emptyIcon={Wheat}
      emptyTitle={t('catalogue.crops.emptyTitle')}
      emptyText={t('catalogue.crops.emptyText')}
      form={{
        schema: cropSchema,
        fieldNames: ['name_bn', 'name_en', 'is_active'],
        title: (record) => t(record ? 'catalogue.crops.editTitle' : 'catalogue.crops.addTitle'),
        defaults: (record) => ({ name_bn: record?.name_bn ?? '', name_en: record?.name_en ?? '', is_active: record?.is_active ?? true }),
        fields: ({ register, control, errors, isNew }) => (
          <>
            <NameFields register={register} errors={errors} idPrefix="crop" />
            {!isNew && <SwitchField id="crop-active" control={control} name="is_active" label={t('catalogue.activeLabel')} hint={t('catalogue.crops.activeHint')} />}
          </>
        ),
        submit: (values, record) =>
          record
            ? savePatch(update, record, values, ['name_bn', 'name_en', 'is_active'])
            : create.mutateAsync({ name_bn: values.name_bn.trim(), name_en: values.name_en.trim() }),
        extra: (record) => <CropAliases crop={record} />,
      }}
    />
  );
}
