import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { AUDIT_ENTITY_TYPES, AUDIT_FILTER_KEYS, auditFilterErrors } from '@/features/admin/auditFilters';

const ALL = '__all__';

/** Filter form of the audit log. Applied with the button (not while typing), so a half-typed id never reaches the server. */
export default function AuditFilters() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const fromUrl = () => Object.fromEntries(AUDIT_FILTER_KEYS.map((key) => [key, params.get(key) ?? '']));
  const [draft, setDraft] = useState(fromUrl);
  const [errors, setErrors] = useState({});
  const set = (key) => (value) => setDraft((d) => ({ ...d, [key]: value }));

  function apply(e) {
    e.preventDefault();
    const found = auditFilterErrors(draft);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    const copy = new URLSearchParams(params);
    for (const key of AUDIT_FILTER_KEYS) {
      const value = draft[key].trim();
      if (value) copy.set(key, value);
      else copy.delete(key);
    }
    copy.delete('page');
    setParams(copy, { replace: true });
  }

  function clear() {
    setDraft(Object.fromEntries(AUDIT_FILTER_KEYS.map((key) => [key, ''])));
    setErrors({});
    const copy = new URLSearchParams(params);
    for (const key of [...AUDIT_FILTER_KEYS, 'page']) copy.delete(key);
    setParams(copy, { replace: true });
  }

  const field = (key, label, props = {}) => (
    <div className="space-y-2">
      <Label htmlFor={`audit-${key}`}>{label}</Label>
      <Input
        id={`audit-${key}`}
        className="h-11"
        value={draft[key]}
        onChange={(e) => set(key)(e.target.value)}
        aria-invalid={errors[key] ? true : undefined}
        {...props}
      />
      {errors[key] && <p className="text-sm text-destructive-text">{t(errors[key])}</p>}
    </div>
  );

  return (
    <form onSubmit={apply} className="space-y-4 rounded-xl border bg-card p-4 shadow-sm">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {field('actor_id', t('admin.audit.actor'), { placeholder: t('admin.audit.actorPlaceholder') })}
        <div className="space-y-2">
          <Label htmlFor="audit-entity_type">{t('admin.audit.entityType')}</Label>
          <Select value={draft.entity_type || ALL} onValueChange={(v) => set('entity_type')(v === ALL ? '' : v)}>
            <SelectTrigger id="audit-entity_type" className="h-11 w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>{t('admin.audit.allEntityTypes')}</SelectItem>
              {AUDIT_ENTITY_TYPES.map((type) => (
                <SelectItem key={type} value={type}>
                  {t(`admin.audit.entityTypes.${type}`, { defaultValue: type })}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {field('entity_id', t('admin.audit.entityId'))}
        {field('action', t('admin.audit.action'), { placeholder: 'user.suspend' })}
        {field('from', t('admin.audit.from'), { type: 'date' })}
        {field('to', t('admin.audit.to'), { type: 'date' })}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" className="h-11">
          {t('admin.audit.apply')}
        </Button>
        <Button type="button" variant="outline" className="h-11" onClick={clear}>
          {t('admin.audit.clear')}
        </Button>
      </div>
    </form>
  );
}
