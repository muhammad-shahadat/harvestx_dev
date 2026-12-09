import { useState } from 'react';
import { Download, FileSpreadsheet } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import EmptyState from '@/components/common/EmptyState';
import ErrorState from '@/components/common/ErrorState';
import LoadingButton from '@/components/common/LoadingButton';
import PageHeader from '@/components/common/PageHeader';
import { TableSkeleton } from '@/components/common/Skeletons';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ReportChart, ReportTable } from '@/features/admin/components/payouts/ReportPreview';
import { REPORT_NAMES, downloadReportCsv, useReportRows } from '@/features/admin/payoutApi';
import { defaultRange, rangeProblem } from '@/features/admin/reportRules';
import { useErrorMessage } from '@/features/admin/useErrorMessage';
import { dhakaToday } from '@/lib/format';
import { isApiError } from '@/lib/errors';
import { saveBlob } from '@/lib/openBlob';

/**
 * /admin/reports-export: pick a report and a Dhaka date range (at most 366 days), show it, or download the CSV. The answer is
 * every row at once (up to 50 000), so the table shows the first 200 and says how many there are; the charts group all the
 * rows here. Nothing is asked until a button is pressed. A range that holds too many rows asks for a shorter one.
 */
export default function AdminReportsExportPage() {
  const { t } = useTranslation();
  const errorMessage = useErrorMessage();
  const [name, setName] = useState(REPORT_NAMES[0]);
  const [range, setRange] = useState(() => defaultRange());
  const [asked, setAsked] = useState(null); // { name, from, to } of the report on screen
  const [problem, setProblem] = useState('');
  const [downloading, setDownloading] = useState(false);
  const rows = useReportRows(asked?.name, asked?.from, asked?.to, Boolean(asked));

  function check() {
    const key = rangeProblem(range.from, range.to);
    setProblem(key);
    return !key;
  }

  function show() {
    if (check()) setAsked({ name, from: range.from, to: range.to });
  }

  async function download() {
    if (!check()) return;
    setDownloading(true);
    try {
      const blob = await downloadReportCsv(name, range.from, range.to);
      saveBlob(blob, `${name}_${range.from}_${range.to}.csv`);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setDownloading(false);
    }
  }

  const tooLarge = rows.isError && isApiError(rows.error) && rows.error.code === 'REPORT_TOO_LARGE';
  let body = null;
  if (asked) {
    if (rows.isFetching && !rows.data) body = <TableSkeleton columns={4} />;
    else if (tooLarge) {
      body = (
        <Alert variant="destructive" role="alert">
          <AlertDescription>{t('adminPayouts.reports.tooLarge')}</AlertDescription>
        </Alert>
      );
    } else if (rows.isError) body = <ErrorState error={rows.error} onRetry={rows.refetch} />;
    else if (rows.data && rows.data.items.length === 0) {
      body = <EmptyState icon={FileSpreadsheet} title={t('adminPayouts.reports.emptyTitle')} description={t('adminPayouts.reports.emptyText')} />;
    } else if (rows.data) {
      body = (
        <>
          <ReportChart name={asked.name} items={rows.data.items} />
          <ReportTable items={rows.data.items} />
        </>
      );
    }
  }

  const today = dhakaToday();
  return (
    <div className="space-y-6">
      <PageHeader title={t('adminPayouts.reports.title')} subtitle={t('adminPayouts.reports.subtitle')} />
      <Card>
        <CardContent className="space-y-4 py-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-2">
              <Label htmlFor="report-name">{t('adminPayouts.reports.report')}</Label>
              <Select value={name} onValueChange={setName}>
                <SelectTrigger id="report-name" className="h-11 w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {REPORT_NAMES.map((value) => (
                    <SelectItem key={value} value={value}>
                      {t(`adminPayouts.reports.names.${value}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="report-from">{t('adminPayouts.reports.from')}</Label>
              <Input id="report-from" type="date" className="h-11" max={today} value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="report-to">{t('adminPayouts.reports.to')}</Label>
              <Input id="report-to" type="date" className="h-11" max={today} value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} />
            </div>
          </div>
          <p className="text-sm text-muted-foreground">{t('adminPayouts.reports.rangeHelp')}</p>
          {problem && (
            <Alert variant="destructive" role="alert">
              <AlertDescription>{t(problem)}</AlertDescription>
            </Alert>
          )}
          <div className="flex flex-wrap gap-2">
            <LoadingButton className="h-11" onClick={show} pending={rows.isFetching}>
              {t('adminPayouts.reports.show')}
            </LoadingButton>
            <LoadingButton className="h-11" variant="outline" onClick={download} pending={downloading}>
              <Download className="size-5" aria-hidden="true" />
              {t('adminPayouts.reports.download')}
            </LoadingButton>
          </div>
        </CardContent>
      </Card>
      {body}
    </div>
  );
}
