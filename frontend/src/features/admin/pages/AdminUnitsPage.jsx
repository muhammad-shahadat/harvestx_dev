import { Weight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { ActiveBadge, NameFields, SwitchField } from '@/features/admin/components/CrudFields';
import SimpleCrudPage from '@/features/admin/components/SimpleCrudPage';
import { useAdminUnits, useCreateUnit, useUpdateUnit } from '@/features/admin/catalogueApi';
import { savePatch, unitSchema } from '@/features/admin/catalogueSchemas';
import { usePageParams } from '@/features/admin/usePage';
import TextField from '@/features/auth/components/TextField';
import { useLang } from '@/hooks/useLang';
import { pickName, toLocaleDigits } from '@/lib/format';

/** /admin/units: units and how many kg each one is. A changed factor does not touch orders already made. */
export default function AdminUnitsPage() {
  const { t } = useTranslation();
  const lang = useLang();
  const units = useAdminUnits(usePageParams());
  const create = useCreateUnit();
  const update = useUpdateUnit();

  const columns = [
    { id: 'name', header: t('catalogue.name'), cell: ({ row }) => <span className="font-medium">{pickName(row.original, lang)}</span> },
    { id: 'code', header: t('catalogue.units.code'), cell: ({ row }) => <code>{row.original.code}</code> },
    {
      id: 'kg',
      header: t('catalogue.units.kg'),
      meta: { align: 'right' },
      cell: ({ row }) => `${toLocaleDigits(row.original.kg_equivalent, lang)} ${t('browse.kg')}`,
    },
    { id: 'status', header: t('catalogue.status'), cell: ({ row }) => <ActiveBadge active={row.original.is_active} /> },
  ];

  return (
    <SimpleCrudPage
      title={t('catalogue.units.title')}
      subtitle={t('catalogue.units.subtitle')}
      addLabel={t('catalogue.units.add')}
      query={units}
      columns={columns}
      emptyIcon={Weight}
      emptyTitle={t('catalogue.units.emptyTitle')}
      emptyText={t('catalogue.units.emptyText')}
      form={{
        schema: (record) => unitSchema(!record),
        fieldNames: ['code', 'name_bn', 'name_en', 'kg_equivalent', 'is_active'],
        title: (record) => t(record ? 'catalogue.units.editTitle' : 'catalogue.units.addTitle'),
        description: () => t('catalogue.units.oldOrders'),
        defaults: (record) => ({
          code: record?.code ?? '',
          name_bn: record?.name_bn ?? '',
          name_en: record?.name_en ?? '',
          kg_equivalent: record?.kg_equivalent ?? '',
          is_active: record?.is_active ?? true,
        }),
        fields: ({ register, control, errors, isNew }) => (
          <>
            <TextField
              id="unit-code"
              label={t('catalogue.units.code')}
              hint={isNew ? t('catalogue.units.codeHint') : t('catalogue.units.codeFixed')}
              disabled={!isNew}
              error={errors.code}
              {...register('code')}
            />
            <NameFields register={register} errors={errors} idPrefix="unit" />
            <TextField
              id="unit-kg"
              inputMode="decimal"
              label={t('catalogue.units.kg')}
              hint={t('catalogue.units.kgHint')}
              error={errors.kg_equivalent}
              {...register('kg_equivalent')}
            />
            {!isNew && <SwitchField id="unit-active" control={control} name="is_active" label={t('catalogue.activeLabel')} />}
          </>
        ),
        submit: (values, record) =>
          record
            ? savePatch(update, record, values, ['name_bn', 'name_en', 'kg_equivalent', 'is_active'])
            : create.mutateAsync({
                code: values.code,
                name_bn: values.name_bn.trim(),
                name_en: values.name_en.trim(),
                kg_equivalent: values.kg_equivalent.trim(),
              }),
      }}
    />
  );
}
