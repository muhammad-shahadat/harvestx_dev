import { useIsFetching } from '@tanstack/react-query';

/** Thin bar at the very top while background fetches run. Never covers existing data. */
export default function TopProgressBar() {
  const fetching = useIsFetching() > 0;
  if (!fetching) return null;
  return (
    <div
      role="progressbar"
      aria-label="loading"
      className="fixed inset-x-0 top-0 z-[60] h-1 overflow-hidden bg-primary/20"
    >
      <div className="h-full w-1/3 animate-pulse rounded-r-full bg-primary" />
    </div>
  );
}
