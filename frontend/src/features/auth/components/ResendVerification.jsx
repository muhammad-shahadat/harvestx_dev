import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { MailCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import LoadingButton from '@/components/common/LoadingButton';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { FormAlert } from '@/features/auth/components/AuthCard';
import TextField from '@/features/auth/components/TextField';
import { useResendVerification } from '@/features/auth/api';
import { emailOnlySchema } from '@/features/auth/schemas';
import { useCooldown } from '@/features/auth/useCooldown';
import { applyFieldErrors, getErrorMessage } from '@/lib/errors';

/** "Send the verification link again" form. The server gives the same answer for every email. */
export default function ResendVerification({ defaultEmail = '' }) {
  const { t } = useTranslation();
  const resend = useResendVerification();
  const [cooling, startCooldown] = useCooldown();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(emailOnlySchema),
    defaultValues: { email: defaultEmail },
    mode: 'onSubmit',
    reValidateMode: 'onChange',
  });

  const onSubmit = ({ email }) =>
    resend.mutate(email, {
      onError: (err) => {
        if (err.code === 'RATE_LIMITED') startCooldown();
        applyFieldErrors(err, setError, ['email']);
      },
    });

  if (resend.isSuccess) {
    return (
      <Alert>
        <MailCheck aria-hidden="true" />
        <AlertDescription>{t('auth.resendDone')}</AlertDescription>
      </Alert>
    );
  }

  const serverError = resend.error && !resend.error.errors?.length ? getErrorMessage(resend.error, t) : null;

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
      {(serverError || errors.root?.server) && <FormAlert>{serverError ?? errors.root.server.message}</FormAlert>}
      <TextField
        id="resend-email"
        label={t('auth.email')}
        type="email"
        autoComplete="email"
        inputMode="email"
        error={errors.email}
        {...register('email')}
      />
      <LoadingButton type="submit" variant="outline" className="h-11 w-full" pending={resend.isPending} disabled={cooling}>
        {t('auth.resendLink')}
      </LoadingButton>
    </form>
  );
}
