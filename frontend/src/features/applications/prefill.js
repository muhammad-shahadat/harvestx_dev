/**
 * The application to prefill from when the user chose "Fix and resubmit" (`?resubmit=1`): the newest of this kind,
 * only when it was sent back or rejected. Documents and the card number are never prefilled.
 */
export function resubmittable(applications, kind) {
  const newest = applications
    .filter((a) => a.kind === kind)
    .sort((a, b) => String(b.submitted_at).localeCompare(String(a.submitted_at)))[0];
  return newest && ['correction_requested', 'rejected'].includes(newest.status) ? newest : null;
}

const id = (value) => (value === null || value === undefined ? '' : String(value));

export const farmerDefaults = (application, fullName = '') => ({
  full_name: application?.details?.full_name ?? fullName,
  farm_address: application?.details?.farm_address ?? '',
  farmer_card_number: '',
  district_id: id(application?.details?.district_id),
  upazila_id: id(application?.details?.upazila_id),
});

export const buyerDefaults = (application, fullName = '') => ({
  business_name: application?.details?.business_name ?? '',
  business_type: application?.details?.business_type ?? '',
  contact_person: application?.details?.contact_person ?? fullName,
  mobile: application?.details?.mobile ?? '',
  address_line: application?.details?.address_line ?? '',
  district_id: id(application?.details?.district_id),
  upazila_id: id(application?.details?.upazila_id),
});
