import { FlexRender, tableFeatures, useTable } from '@tanstack/react-table';
import { useTranslation } from 'react-i18next';
import { Card, CardContent } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import EmptyState from '@/components/common/EmptyState';
import ErrorState from '@/components/common/ErrorState';
import { TableSkeleton } from '@/components/common/Skeletons';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { cn } from '@/lib/utils';

const features = tableFeatures({});

/**
 * Table on `md` and wider, one card per row below it. Paging is done by the server: put <Pagination> under it.
 * Columns are TanStack column defs. `meta.align: 'right'` right-aligns numbers; `meta.hideInCard: true` leaves a
 * column out of the card (give the first column a string header: it is the card label for that value).
 */
export default function DataTable({
  columns,
  data,
  getRowId,
  isLoading = false,
  error,
  onRetry,
  onRowClick,
  filters,
  empty,
  className,
}) {
  const { t } = useTranslation();
  const isDesktop = useMediaQuery('(min-width: 768px)');
  const table = useTable({ features, columns, data: data ?? [], getRowId });

  const body = (() => {
    if (isLoading) return <TableSkeleton columns={Math.min(columns.length, 4)} />;
    if (error) return <ErrorState error={error} onRetry={onRetry} />;
    if (!data?.length) return empty ?? <EmptyState />;
    return isDesktop ? (
      <div className="rounded-xl border bg-card shadow-sm">
        <Table>
          <TableHeader className="bg-muted">
            {table.getHeaderGroups().map((group) => (
              <TableRow key={group.id}>
                {group.headers.map((header) => (
                  <TableHead
                    key={header.id}
                    className={cn(header.column.columnDef.meta?.align === 'right' && 'text-right')}
                  >
                    {header.isPlaceholder ? null : <FlexRender header={header} />}
                  </TableHead>
                ))}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {table.getRowModel().rows.map((row) => (
              <TableRow
                key={row.id}
                className={cn(onRowClick && 'cursor-pointer')}
                onClick={onRowClick ? () => onRowClick(row.original) : undefined}
              >
                {row.getAllCells().map((cell) => (
                  <TableCell
                    key={cell.id}
                    className={cn(
                      cell.column.columnDef.meta?.align === 'right' && 'text-right tabular-nums',
                    )}
                  >
                    <FlexRender cell={cell} />
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    ) : (
      <ul className="space-y-3" aria-label={t('common.list')}>
        {table.getRowModel().rows.map((row) => (
          <li key={row.id}>
            <Card
              className={cn(onRowClick && 'cursor-pointer')}
              onClick={onRowClick ? () => onRowClick(row.original) : undefined}
            >
              <CardContent className="space-y-2 py-4">
                {row
                  .getAllCells()
                  .filter((cell) => !cell.column.columnDef.meta?.hideInCard)
                  .map((cell) => {
                    const label = cell.column.columnDef.header;
                    return (
                      <div key={cell.id} className="flex items-start justify-between gap-3">
                        <span className="text-sm text-muted-foreground">
                          {typeof label === 'string' ? label : ''}
                        </span>
                        <span className="min-w-0 text-right">
                          <FlexRender cell={cell} />
                        </span>
                      </div>
                    );
                  })}
              </CardContent>
            </Card>
          </li>
        ))}
      </ul>
    );
  })();

  return (
    <div className={cn('space-y-4', className)}>
      {filters}
      {body}
    </div>
  );
}
