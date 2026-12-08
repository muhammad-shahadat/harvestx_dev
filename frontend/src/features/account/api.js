import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { ME_KEY } from '@/features/auth/api';

/**
 * PATCH /users/me. Body: any of `full_name`, `mobile_number` (null removes it), `preferred_language` ('bn' | 'en');
 * at least one is required. Returns the updated profile.
 */
export function useUpdateMe() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body) => api.patch('/users/me', body),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ME_KEY }),
  });
}
