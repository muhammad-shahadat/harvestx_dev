import { useSearchParams } from 'react-router';

/** `page` from the URL, and the page size the admin lists use. */
export function usePageParams(limit = 20) {
  const [params] = useSearchParams();
  return { page: Number(params.get('page')) || 1, limit };
}
