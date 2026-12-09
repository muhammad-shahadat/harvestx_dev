import { useEffect } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { applyFieldErrors } from '@/lib/errors';
import { useErrorMessage } from '@/features/admin/useErrorMessage';

/**
 * A react-hook-form form for a money dialog: validates on submit then on change, clears when the dialog closes, and puts
 * the server's 422 field errors on the same fields (any other error becomes the alert text `serverError`).
 * `submit(values)` returns a promise; the caller closes the dialog when it resolves.
 */
export function useMoneyForm({ open, schema, defaults, fields, submit }) {
  const errorMessage = useErrorMessage();
  const form = useForm({ resolver: zodResolver(schema), defaultValues: defaults, mode: 'onSubmit', reValidateMode: 'onChange' });

  useEffect(() => {
    if (!open) form.reset(defaults);
    // `defaults` is a fresh object each render for some dialogs; only the open flag matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      await submit(values);
    } catch (err) {
      if (!applyFieldErrors(err, form.setError, fields)) {
        form.setError('root.server', { type: 'server', message: errorMessage(err) });
      }
    }
  });

  return { form, onSubmit, serverError: form.formState.errors.root?.server?.message, pending: form.formState.isSubmitting };
}
