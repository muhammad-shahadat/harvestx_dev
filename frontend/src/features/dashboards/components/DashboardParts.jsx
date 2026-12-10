import { Link } from 'react-router';
import { Bar, BarChart, XAxis, YAxis } from 'recharts';
import { useTranslation } from 'react-i18next';
import ChartCard from '@/components/common/ChartCard';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ChartTooltip, ChartTooltipContent } from '@/components/ui/chart';

export function RecentList({ title, seeAll, items, empty, children }) {
  const { t } = useTranslation();
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-3">
        <CardTitle className="text-lg">{title}</CardTitle>
        {seeAll && (
          <Button asChild variant="link" className="h-11">
            <Link to={seeAll}>{t('common.seeAll')}</Link>
          </Button>
        )}
      </CardHeader>
      <CardContent>
        {items.length === 0 ? (
          <p className="text-sm text-muted-foreground">{empty}</p>
        ) : (
          <ul className="divide-y">{children}</ul>
        )}
      </CardContent>
    </Card>
  );
}

export const rowClass = 'flex min-h-11 flex-wrap items-center justify-between gap-2 py-2';

/** Bar chart of `{ status, value }` rows with the status labels from `status.<kind>.<value>`. */
export function StatusChart({ title, kind, rows, valueKey, format, loading }) {
  const { t } = useTranslation();
  const label = (status) => t(`status.${kind}.${status}`, { defaultValue: status });
  const data = rows.map((row) => ({ ...row, name: label(row.status) }));
  return (
    <ChartCard
      title={title}
      isLoading={loading}
      isEmpty={rows.length === 0}
      config={{ [valueKey]: { label: title, color: 'var(--chart-1)' } }}
    >
      <BarChart data={data} layout="vertical" margin={{ left: 8 }}>
        <XAxis type="number" hide />
        <YAxis type="category" dataKey="name" width={96} tickLine={false} axisLine={false} />
        <ChartTooltip content={<ChartTooltipContent formatter={(value, name, item) => format(item.payload, value)} />} />
        <Bar dataKey={valueKey} fill={`var(--color-${valueKey})`} radius={4} />
      </BarChart>
    </ChartCard>
  );
}

