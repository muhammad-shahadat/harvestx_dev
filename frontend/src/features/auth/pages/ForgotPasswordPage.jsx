import { Link } from 'react-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { MailCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import LoadingButton from '@/components/common/LoadingButton';
import { Button } from '@/components/ui/button';
import AuthCard, { FormAlert } from '@/features/auth/components/AuthCard';
import TextField from '@/features/auth/components/TextField';
import { useForgotPassword } from '@/features/auth/api';
import { emailOnlySchema } from '@/features/auth/schemas';
import { useCooldown } from '@/features/auth/useCooldown';
import { applyFieldErrors, getErrorMessage } from '@/lib/errors';

/** `/forgot-password`: the same answer for every email. */
export default function ForgotPasswordPage() {
  const { t } = useTranslation();
  const forgot = useForgotPassword();
  const [cooling, startCooldown] = useCooldown();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(emailOnlySchema),
    defaultValues: { email: '' },
    mode: 'onSubmit',
    reValidateMode: 'onChange',
  });

  if (forgot.isSuccess) {
    return (
      <AuthCard title={t('auth.checkEmailTitle')}>
        <div className="flex flex-col items-center gap-4 text-center">
          <MailCheck className="size-12 text-success" aria-hidden="true" />
          <p>{t('auth.forgotDone')}</p>
          <Button asChild variant="outline" className="h-11">
            <Link to="/login">{t('auth.backToLogin')}</Link>
          </Button>
        </div>
      </AuthCard>
    );
  }

  const onSubmit = ({ email }) =>
    forgot.mutate(email, {
      onError: (err) => {
        if (err.code === 'RATE_LIMITED') startCooldown();
        applyFieldErrors(err, setError, ['email']);
      },
    });
  const formMessage = forgot.error && !forgot.error.errors?.length ? getErrorMessage(forgot.error, t) : null;

  return (
    <AuthCard title={t('auth.forgotTitle')} description={t('auth.forgotIntro')}>
      {(formMessage || errors.root?.server) && <FormAlert>{formMessage ?? errors.root.server.message}</FormAlert>}
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
        <TextField
          id="forgot-email"
          label={t('auth.email')}
          type="email"
          autoComplete="email"
          inputMode="email"
          error={errors.email}
          {...register('email')}
        />
        <LoadingButton type="submit" className="h-11 w-full" pending={forgot.isPending} disabled={cooling}>
          {t('auth.sendResetLink')}
        </LoadingButton>
      </form>
      <p className="text-center text-sm">
        <Link to="/login" className="font-medium text-primary underline-offset-4 hover:underline">
          {t('auth.backToLogin')}
        </Link>
      </p>
    </AuthCard>
  );
}
