import { ChevronRight, MapPin } from 'lucide-react';
import { Link, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { NameFields } from '@/features/admin/components/CrudFields';
import SimpleCrudPage from '@/features/admin/components/SimpleCrudPage';
import {
  useAdminDistricts,
  useAdminUpazilas,
  useCreateUpazila,
  useUpdateDistrict,
  useUpdateUpazila,
} from '@/features/admin/catalogueApi';
import { namesSchema, savePatch } from '@/features/admin/catalogueSchemas';
import { Button } from '@/components/ui/button';
import { useLang } from '@/hooks/useLang';
import { pickName } from '@/lib/format';

const NAME_FIELDS = ['name_bn', 'name_en'];
const nameDefaults = (record) => ({ name_bn: record?.name_bn ?? '', name_en: record?.name_en ?? '' });

/** /admin/locations: the district list; "Upazilas" opens the upazilas of one district (`?district=`). */
export default function AdminLocationsPage() {
  const [params] = useSearchParams();
  const districtId = params.get('district');
  return districtId ? <UpazilaList districtId={districtId} /> : <DistrictList />;
}

function DistrictList() {
  const { t } = useTranslation();
  const lang = useLang();
  const districts = useAdminDistricts();
  const update = useUpdateDistrict();

  const columns = [
    { id: 'name', header: t('catalogue.name'), cell: ({ row }) => <span className="font-medium">{pickName(row.original, lang)}</span> },
    { id: 'other', header: lang === 'bn' ? t('catalogue.nameEn') : t('catalogue.nameBn'), cell: ({ row }) => (lang === 'bn' ? row.original.name_en : row.original.name_bn) },
    { id: 'division', header: t('catalogue.locations.division'), cell: ({ row }) => row.original.division_name_en },
  ];

  return (
    <SimpleCrudPage
      title={t('catalogue.locations.title')}
      subtitle={t('catalogue.locations.subtitle')}
      query={districts}
      columns={columns}
      emptyIcon={MapPin}
      emptyTitle={t('catalogue.locations.emptyDistricts')}
      rowActions={(district) => (
        <Button asChild variant="outline" className="h-11 md:h-10">
          <Link to={`?district=${district.id}`}>
            {t('catalogue.locations.upazilas')}
            <ChevronRight className="size-4" aria-hidden="true" />
          </Link>
        </Button>
      )}
      form={{
        schema: namesSchema,
        fieldNames: NAME_FIELDS,
        title: () => t('catalogue.locations.editDistrict'),
        defaults: nameDefaults,
        fields: ({ register, errors }) => <NameFields register={register} errors={errors} idPrefix="district" />,
        submit: (values, record) => savePatch(update, record, values, NAME_FIELDS),
      }}
    />
  );
}

function UpazilaList({ districtId }) {
  const { t } = useTranslation();
  const lang = useLang();
  const districts = useAdminDistricts();
  const upazilas = useAdminUpazilas(districtId);
  const create = useCreateUpazila();
  const update = useUpdateUpazila();
  const district = districts.data?.items.find((item) => String(item.id) === String(districtId));

  const columns = [
    { id: 'name', header: t('catalogue.name'), cell: ({ row }) => <span className="font-medium">{pickName(row.original, lang)}</span> },
    { id: 'other', header: lang === 'bn' ? t('catalogue.nameEn') : t('catalogue.nameBn'), cell: ({ row }) => (lang === 'bn' ? row.original.name_en : row.original.name_bn) },
  ];

  return (
    <SimpleCrudPage
      title={t('catalogue.locations.upazilasOf', { district: district ? pickName(district, lang) : '…' })}
      subtitle={t('catalogue.locations.upazilaSubtitle')}
      addLabel={t('catalogue.locations.addUpazila')}
      headerActions={
        <Button asChild variant="outline" className="h-11">
          <Link to="/admin/locations">{t('catalogue.locations.backToDistricts')}</Link>
        </Button>
      }
      query={upazilas}
      columns={columns}
      emptyIcon={MapPin}
      emptyTitle={t('catalogue.locations.emptyUpazilas')}
      form={{
        schema: namesSchema,
        fieldNames: NAME_FIELDS,
        title: (record) => t(record ? 'catalogue.locations.editUpazila' : 'catalogue.locations.addUpazila'),
        defaults: nameDefaults,
        fields: ({ register, errors }) => <NameFields register={register} errors={errors} idPrefix="upazila" />,
        submit: (values, record) =>
          record
            ? savePatch(update, record, values, NAME_FIELDS)
            : create.mutateAsync({ district_id: Number(districtId), name_bn: values.name_bn.trim(), name_en: values.name_en.trim() }),
      }}
    />
  );
}
