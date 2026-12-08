import { pickName } from '@/lib/format';

/** "Home · Savar, Dhaka": the address label, then upazila and district in the current language. */
export function addressLabel(address, lang) {
  const place = [
    pickName({ name_bn: address.upazila_name_bn, name_en: address.upazila_name_en }, lang),
    pickName({ name_bn: address.district_name_bn, name_en: address.district_name_en }, lang),
  ].join(', ');
  return address.label ? `${address.label} · ${place}` : place;
}
