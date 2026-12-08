import { useUnits } from '@/features/browse/masterData';

/** Unit object ({ name_bn, name_en }) for a row that only has `unit_id` and `unit_code` (the list has no unit names). */
export function useUnitFor() {
  const units = useUnits();
  return (row) => {
    const unit = units.data?.find((u) => String(u.id) === String(row.unit_id));
    return unit ?? row.unit_code ?? '';
  };
}
