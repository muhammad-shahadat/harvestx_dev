import { Bar, BarChart, CartesianGrid, Line, LineChart, XAxis, YAxis } from 'recharts';
import { useTranslation } from 'react-i18next';
import ChartCard from '@/components/common/ChartCard';
import { ChartTooltip, ChartTooltipContent } from '@/components/ui/chart';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useLang } from '@/hooks/useLang';
import { pickName, toLocaleDigits } from '@/lib/format';
import { REPORT_DATE_FIELD, countByDay, districtCropBars, previewOf } from '@/features/admin/reportRules';

/** The first 200 rows as a plain table, with how many rows there are in all. Values are shown as the server sent them. */
export function ReportTable({ items }) {
  const { t } = useTranslation();
  const lang = useLang();
  const { rows, total, capped } = previewOf(items);
  if (rows.length === 0) return null;
  const columns = Object.keys(rows[0]);
  return (
    <div className="space-y-2">
      <p className="text-sm text-muted-foreground" role="status" data-testid="report-count">
        {capped
          ? t('adminPayouts.reports.showingFirst', { shown: toLocaleDigits(String(rows.length), lang), total: toLocaleDigits(String(total), lang) })
          : t('adminPayouts.reports.showingAll', { total: toLocaleDigits(String(total), lang) })}
      </p>
      <div className="overflow-x-auto rounded-xl border bg-card">
        <Table>
          <TableHeader className="bg-muted">
            <TableRow>
              {columns.map((column) => (
                <TableHead key={column} className="whitespace-nowrap">
                  {column}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row, index) => (
              <TableRow key={index}>
                {columns.map((column) => (
                  <TableCell key={column} className="whitespace-nowrap">
                    {row[column] === null || row[column] === undefined ? '' : String(row[column])}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}

/** Bars of orders by district and crop (the grouped report), or a line of rows per day (the other four). Grouped here from the rows; drawn only. */
export function ReportChart({ name, items }) {
  const { t } = useTranslation();
  const lang = useLang();
  if (name === 'orders-by-district-crop') {
    const data = districtCropBars(items, (obj) => pickName(obj, lang)).map((row) => ({ ...row, label: `${row.district} · ${row.crop}` }));
    return (
      <ChartCard title={t('adminPayouts.reports.byDistrictCrop')} config={{ orders: { label: t('adminPayouts.reports.orders'), color: 'var(--chart-1)' } }} isEmpty={data.length === 0}>
        <BarChart data={data} layout="vertical" margin={{ left: 8 }}>
          <XAxis type="number" allowDecimals={false} />
          <YAxis type="category" dataKey="label" width={120} tickLine={false} axisLine={false} />
          <ChartTooltip content={<ChartTooltipContent />} />
          <Bar dataKey="orders" fill="var(--color-orders)" radius={4} />
        </BarChart>
      </ChartCard>
    );
  }
  const data = countByDay(items, REPORT_DATE_FIELD[name]);
  return (
    <ChartCard title={t('adminPayouts.reports.byDate')} config={{ count: { label: t('adminPayouts.reports.rows'), color: 'var(--chart-1)' } }} isEmpty={data.length === 0}>
      <LineChart data={data} margin={{ left: 8, right: 8 }}>
        <CartesianGrid vertical={false} />
        <XAxis dataKey="day" tickLine={false} axisLine={false} minTickGap={24} />
        <YAxis allowDecimals={false} width={32} />
        <ChartTooltip content={<ChartTooltipContent />} />
        <Line dataKey="count" type="monotone" stroke="var(--color-count)" strokeWidth={2} dot={false} />
      </LineChart>
    </ChartCard>
  );
}
