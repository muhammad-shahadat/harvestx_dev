import { QueryClient } from '@tanstack/react-query';

/** No retry on 4xx; at most 2 retries on network errors and 5xx. */
export function shouldRetry(failureCount, error) {
  const status = error?.status;
  if (typeof status !== 'number') return false;
  if (status !== 0 && status < 500) return false;
  return failureCount < 2;
}

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: shouldRetry, staleTime: 30_000, refetchOnWindowFocus: true },
    mutations: { retry: false },
  },
});
