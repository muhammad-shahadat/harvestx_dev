import { useTranslation } from 'react-i18next';
import KeyValueList from '@/components/common/KeyValueList';
import { useDistricts, useUpazilas } from '@/features/browse/masterData';
import { pickName } from '@/lib/format';
import { useLang } from '@/hooks/useLang';

/** Applicant and form details of one application (farmer or buyer). The card number is never sent, only its last 4 digits. */
export default function ApplicationDetails({ application }) {
  const { t } = useTranslation();
  const lang = useLang();
  const d = application.details ?? {};
  const districts = useDistricts();
  const upazilas = useUpazilas(d.district_id);
  const district = districts.data?.find((x) => x.id === d.district_id);
  const upazila = upazilas.data?.find((x) => x.id === d.upazila_id);
  const place = [upazila && pickName(upazila, lang), district && pickName(district, lang)].filter(Boolean).join(', ');

  const applicant = [
    { label: t('admin.applications.applicant'), value: application.applicant_name },
    { label: t('admin.applications.email'), value: application.applicant_email },
    { label: t('admin.applications.mobile'), value: application.mobile_number },
  ];
  const form =
    application.kind === 'farmer'
      ? [
          { label: t('admin.applications.fullName'), value: d.full_name },
          { label: t('admin.applications.place'), value: place },
          { label: t('applications.farmer.farmAddress'), value: d.farm_address },
          {
            label: t('applications.farmer.cardNumber'),
            value: d.farmer_card_last4 && t('applications.cardEnding', { last4: d.farmer_card_last4 }),
          },
        ]
      : [
          { label: t('applications.buyer.businessName'), value: d.business_name },
          {
            label: t('applications.buyer.businessType'),
            value: d.business_type && t(`applications.businessType.${d.business_type}`, { defaultValue: d.business_type }),
          },
          { label: t('applications.buyer.contactPerson'), value: d.contact_person },
          { label: t('applications.buyer.mobile'), value: d.mobile },
          { label: t('admin.applications.place'), value: place },
          { label: t('admin.applications.address'), value: d.address_line },
        ];

  return (
    <div className="space-y-6">
      <section>
        <h2 className="mb-1 text-lg font-semibold">{t('admin.applications.applicantTitle')}</h2>
        <KeyValueList items={applicant} />
      </section>
      <section>
        <h2 className="mb-1 text-lg font-semibold">{t('admin.applications.formTitle')}</h2>
        <KeyValueList items={form} />
      </section>
    </div>
  );
}
