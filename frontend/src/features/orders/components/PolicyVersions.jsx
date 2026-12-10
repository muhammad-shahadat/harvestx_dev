import { Link } from 'react-router';
import { ExternalLink } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import DateTime from '@/components/common/DateTime';
import { Badge } from '@/components/ui/badge';
import { POLICY_KINDS } from '@/features/orders/orderPolicies';
import { useLang } from '@/hooks/useLang';
import { toLocaleDigits } from '@/lib/format';

/**
 * The policy texts an order is under: kind, version and the text itself (plain text, never HTML), with a link to the
 * policies page. `kinds` limits which kinds are listed (checkout shows the two a buyer agrees to). `policies` is the GET /orders/:id/policies payload: { <kind>: { version, body_bn, body_en, effective_from } | null }.
 */
export default function PolicyVersions({ policies, kinds = POLICY_KINDS }) {
  const { t } = useTranslation();
  const lang = useLang();
  return (
    <ul className="divide-y">
      {kinds.map((kind) => {
        const policy = policies?.[kind];
        return (
          <li key={kind} className="space-y-2 py-3 first:pt-0 last:pb-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{t(`policies.kind.${kind}`)}</span>
                {policy ? (
                  <Badge variant="neutral">
                    {t('policies.version', { version: toLocaleDigits(policy.version, lang) })}
                  </Badge>
                ) : (
                  <span className="text-sm text-muted-foreground">
                    {t('orders.policies.missing')}
                  </span>
                )}
              </div>
              {policy && (
                <Link
                  to="/policies"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-11 items-center gap-1 text-sm text-primary"
                >
                  {t('orders.policies.read')}
                  <ExternalLink className="size-4" aria-hidden="true" />
                </Link>
              )}
            </div>
            {policy && (
              <details className="text-sm">
                <summary className="min-h-11 cursor-pointer py-2 text-muted-foreground">
                  {t('orders.policies.show')} · <DateTime value={policy.effective_from} />
                </summary>
                <p className="whitespace-pre-line break-words">
                  {(lang === 'en' ? policy.body_en : policy.body_bn) || policy.body_bn}
                </p>
              </details>
            )}
          </li>
        );
      })}
    </ul>
  );
}
