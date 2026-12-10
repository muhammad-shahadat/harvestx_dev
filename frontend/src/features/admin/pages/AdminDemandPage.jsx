import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import PageHeader from '@/components/common/PageHeader';
import ReasonDialog from '@/components/common/ReasonDialog';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { useRemoveDemand } from '@/features/admin/api';
import { demandRemovalSchema } from '@/features/admin/schemas';
import { useErrorMessage } from '@/features/admin/useErrorMessage';
import { useErrorText } from '@/features/auth/useErrorText';

/**
 * /admin/demand: take down a demand request or an offer. It opens from a report (`?kind=request&id=...`) or by id.
 * The id is checked for its shape here; the server says whether the record exists.
 */
export default function AdminDemandPage() {
  const { t } = useTranslation();
  const errorMessage = useErrorMessage();
  const errorText = useErrorText();
  const [params] = useSearchParams();
  const remove = useRemoveDemand();
  const [kind, setKind] = useState(params.get('kind') === 'offer' ? 'offer' : 'request');
  const [id, setId] = useState(params.get('id') ?? '');
  const [error, setError] = useState(null);
  const [asking, setAsking] = useState(false);

  function ask(event) {
    event.preventDefault();
    const result = demandRemovalSchema.safeParse({ kind, id });
    if (!result.success) {
      setError({ message: result.error.issues[0].message });
      return;
    }
    setError(null);
    setAsking(true);
  }

  function send(reason) {
    remove.mutate(
      { kind, id: id.trim(), reason },
      {
        onSuccess: () => {
          toast.success(t(`admin.demand.done.${kind}`));
          setAsking(false);
          setId('');
        },
        onError: (err) => {
          toast.error(errorMessage(err));
          setAsking(false);
        },
      },
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader title={t('admin.demand.title')} subtitle={t('admin.demand.subtitle')} />
      <Card className="max-w-2xl">
        <CardHeader>
          <CardTitle>{t('admin.demand.formTitle')}</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={ask} noValidate className="space-y-4">
            <RadioGroup value={kind} onValueChange={setKind} aria-label={t('admin.demand.kind')} className="gap-2">
              {['request', 'offer'].map((value) => (
                <div key={value} className="flex min-h-11 items-center gap-3 rounded-lg border px-3">
                  <RadioGroupItem value={value} id={`demand-kind-${value}`} />
                  <Label htmlFor={`demand-kind-${value}`} className="flex-1 py-3">
                    {t(`admin.demand.kinds.${value}`)}
                  </Label>
                </div>
              ))}
            </RadioGroup>
            <div className="space-y-2">
              <Label htmlFor="demand-id">{t('admin.demand.idLabel')}</Label>
              <Input
                id="demand-id"
                dir="ltr"
                className="h-11 font-mono"
                value={id}
                onChange={(e) => setId(e.target.value)}
                aria-invalid={Boolean(error)}
                aria-required="true"
              />
              {error ? <p className="text-sm text-destructive-text">{errorText(error)}</p> : <p className="text-sm text-muted-foreground">{t('admin.demand.idHint')}</p>}
            </div>
            <Button type="submit" variant="destructive" className="h-11" disabled={remove.isPending}>
              <Trash2 className="size-5" aria-hidden="true" />
              {t('admin.demand.remove')}
            </Button>
          </form>
        </CardContent>
      </Card>
      <ReasonDialog
        open={asking}
        onOpenChange={(open) => !open && setAsking(false)}
        title={t(`admin.demand.confirm.${kind}.title`)}
        description={t(`admin.demand.confirm.${kind}.text`)}
        confirmText={t('admin.demand.remove')}
        pending={remove.isPending}
        onConfirm={send}
      />
    </div>
  );
}
