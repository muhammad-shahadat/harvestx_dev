import { useSearchParams } from 'react-router';
import { ClipboardList } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import EmptyState from '@/components/common/EmptyState';
import ErrorState from '@/components/common/ErrorState';
import FilterBar from '@/components/common/FilterBar';
import PageHeader from '@/components/common/PageHeader';
import Pagination from '@/components/common/Pagination';
import { CardGridSkeleton } from '@/components/common/Skeletons';
import { useCrops, useDistricts } from '@/features/browse/masterData';
import { useDemandBoard } from '@/features/demand/api';
import DemandRequestCard from '@/features/demand/components/DemandRequestCard';
import { useLang } from '@/hooks/useLang';
import { pickName } from '@/lib/format';

/** /farmer/demand-board: open requests from buyers, filtered by district and crop (kept in the URL). */
export default function DemandBoardPage() {
  const { t } = useTranslation();
  const lang = useLang();
  const [params] = useSearchParams();
  const page = Math.max(1, Number.parseInt(params.get('page') ?? '1', 10) || 1);
  const districtId = params.get('district_id') ?? '';
  const cropId = params.get('crop_id') ?? '';
  const districts = useDistricts();
  const crops = useCrops();
  const board = useDemandBoard({ page, districtId, cropId });
  const filtered = Boolean(districtId || cropId);

  const options = (items) => (items ?? []).map((item) => ({ value: String(item.id), label: pickName(item, lang) }));

  let body;
  if (board.isPending) body = <CardGridSkeleton count={4} />;
  else if (board.isError) body = <ErrorState error={board.error} onRetry={board.refetch} />;
  else if (board.data.items.length === 0)
    body = (
      <EmptyState
        icon={ClipboardList}
        title={filtered ? t('demand.board.emptyFiltered') : t('demand.board.empty')}
        description={filtered ? t('demand.board.emptyFilteredHelp') : t('demand.board.emptyHelp')}
      />
    );
  else
    body = (
      <>
        <ul className="grid gap-4 lg:grid-cols-2">
          {board.data.items.map((request) => (
            <DemandRequestCard key={request.id} request={request} to={`/farmer/demand-board/${request.id}`} showBuyer />
          ))}
        </ul>
        <Pagination pagination={board.data.pagination} />
      </>
    );

  return (
    <div className="space-y-6">
      <PageHeader title={t('demand.board.title')} subtitle={t('demand.board.subtitle')} />
      <FilterBar
        hideSearch
        selects={[
          { param: 'district_id', label: t('demand.board.allDistricts'), options: options(districts.data) },
          { param: 'crop_id', label: t('demand.board.allCrops'), options: options(crops.data) },
        ]}
      />
      {body}
    </div>
  );
}
