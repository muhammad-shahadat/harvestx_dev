import { useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import DateTime from '@/components/common/DateTime';
import ErrorState from '@/components/common/ErrorState';
import PageHeader from '@/components/common/PageHeader';
import { PageSkeleton } from '@/components/common/Skeletons';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import PolicyFormDialog from '@/features/admin/components/PolicyFormDialog';
import PolicyReadDialog from '@/features/admin/components/PolicyReadDialog';
import { usePolicies } from '@/features/policies/api';
import { useLang } from '@/hooks/useLang';
import { toLocaleDigits } from '@/lib/format';

const POLICY_KINDS = ['cancellation', 'adjustment', 'settlement'];

/** /admin/policies: the three policy kinds. A new version does not change what orders already placed were shown. */
export default function AdminPoliciesPage() {
  const { t } = useTranslation();
  const lang = useLang();
  const policies = usePolicies();
  const [editing, setEditing] = useState(null); // kind
  const [reading, setReading] = useState(null); // kind
  const currentOf = (kind) => policies.data?.find((policy) => policy.kind === kind);

  return (
    <div className="space-y-6">
      <PageHeader title={t('catalogue.policies.title')} subtitle={t('catalogue.policies.subtitle')} />
      {policies.isPending ? (
        <PageSkeleton />
      ) : policies.error ? (
        <ErrorState error={policies.error} onRetry={policies.refetch} />
      ) : (
        <div className="grid gap-4 lg:grid-cols-3">
          {POLICY_KINDS.map((kind) => {
            const current = currentOf(kind);
            return (
              <Card key={kind}>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <ShieldCheck className="size-5 text-primary" aria-hidden="true" />
                    {t(`catalogue.policies.kinds.${kind}`)}
                  </CardTitle>
                  <CardDescription>
                    {current ? (
                      <>
                        {t('catalogue.policies.version', { n: toLocaleDigits(current.version, lang) })} · <DateTime value={current.effective_from} />
                      </>
                    ) : (
                      t('catalogue.policies.notPublished')
                    )}
                  </CardDescription>
                </CardHeader>
                <CardContent className="flex flex-wrap gap-2">
                  {current && (
                    <Button variant="outline" className="h-11" onClick={() => setReading(kind)}>
                      {t('catalogue.policies.read')}
                    </Button>
                  )}
                  <Button className="h-11" onClick={() => setEditing(kind)}>
                    {t('catalogue.policies.newVersion')}
                  </Button>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
      {editing && <PolicyFormDialog kind={editing} current={currentOf(editing)} onClose={() => setEditing(null)} />}
      {reading && currentOf(reading) && <PolicyReadDialog kind={reading} latest={currentOf(reading).version} onClose={() => setReading(null)} />}
    </div>
  );
}
