import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';

/**
 * GET /policies -> { items: [{ id, kind, version, body_bn, body_en, effective_from, created_at }] }:
 * the current version of each kind ('cancellation', 'adjustment', 'settlement'); empty until one is published.
 * The same texts for one version: GET /policies/:kind/:version (used by the order pages).
 */
export function usePolicies() {
  return useQuery({ queryKey: ['policies', 'current'], queryFn: async () => (await api.get('/policies')).items });
}
