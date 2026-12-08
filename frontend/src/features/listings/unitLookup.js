import { useUnits } from '@/features/browse/masterData';

/**
 * Unit object ({ name_bn, name_en }) for a row that has no unit names: it matches `unit_id`, or `unit_code` for rows
 * that only carry the code (order rows). Falls back to the code text.
 */
export function useUnitFor() {
  const units = useUnits();
  return (row) => {
    const unit = units.data?.find((u) =>
      row.unit_id !== undefined && row.unit_id !== null ? String(u.id) === String(row.unit_id) : u.code === row.unit_code,
    );
    return unit ?? row.unit_code ?? '';
  };
}
