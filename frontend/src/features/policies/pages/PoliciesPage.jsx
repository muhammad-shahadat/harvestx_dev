import { ScrollText } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import DateTime from '@/components/common/DateTime';
import EmptyState from '@/components/common/EmptyState';
import ErrorState from '@/components/common/ErrorState';
import PageHeader from '@/components/common/PageHeader';
import { PageSkeleton } from '@/components/common/Skeletons';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { usePolicies } from '@/features/policies/api';
import { useLang } from '@/hooks/useLang';
import { toLocaleDigits } from '@/lib/format';

const KINDS = ['cancellation', 'adjustment', 'settlement'];

/** /policies: the three current texts in the current language, with version and date. */
export default function PoliciesPage() {
  const { t } = useTranslation();
  const lang = useLang();
  const policies = usePolicies();

  if (policies.isPending) return <PageSkeleton />;
  if (policies.isError) return <ErrorState error={policies.error} onRetry={policies.refetch} />;

  const byKind = Object.fromEntries(policies.data.map((p) => [p.kind, p]));
  const shown = KINDS.filter((kind) => byKind[kind]);

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader title={t('policies.title')} subtitle={t('policies.intro')} backTo="/account" />
      {shown.length === 0 && (
        <EmptyState icon={ScrollText} title={t('policies.emptyTitle')} description={t('policies.emptyText')} />
      )}
      {shown.map((kind) => {
        const policy = byKind[kind];
        return (
          <Card key={kind}>
            <CardHeader>
              <CardTitle className="flex flex-wrap items-center gap-2">
                <h2 className="text-xl font-semibold">{t(`policies.kind.${kind}`)}</h2>
                <Badge variant="neutral">{t('policies.version', { version: toLocaleDigits(policy.version, lang) })}</Badge>
              </CardTitle>
              <p className="text-sm text-muted-foreground">
                {t('policies.effectiveFrom')}: <DateTime value={policy.effective_from} />
              </p>
            </CardHeader>
            <CardContent>
              {/* Plain text with line breaks; never HTML. */}
              <p className="whitespace-pre-line break-words">{(lang === 'en' ? policy.body_en : policy.body_bn) || policy.body_bn}</p>
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
