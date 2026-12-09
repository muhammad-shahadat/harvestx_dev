import { useTranslation } from 'react-i18next';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { PERMISSION_LIST } from '@/features/admin/schemas';

/** One checkbox per staff permission. `value` is the list of ticked permissions; `onChange` gets the new list. */
export default function PermissionChecklist({ value, onChange, idPrefix = 'perm', disabled = false }) {
  const { t } = useTranslation();
  const toggle = (permission, checked) =>
    onChange(checked ? [...new Set([...value, permission])] : value.filter((p) => p !== permission));
  return (
    <div className="grid gap-1 sm:grid-cols-2">
      {PERMISSION_LIST.map((permission) => (
        <div key={permission} className="flex min-h-11 items-center gap-3">
          <Checkbox
            id={`${idPrefix}-${permission}`}
            checked={value.includes(permission)}
            disabled={disabled}
            onCheckedChange={(checked) => toggle(permission, checked === true)}
          />
          <Label htmlFor={`${idPrefix}-${permission}`} className="flex-1 cursor-pointer">
            {t(`admin.permissions.${permission}`)}
          </Label>
        </div>
      ))}
    </div>
  );
}
