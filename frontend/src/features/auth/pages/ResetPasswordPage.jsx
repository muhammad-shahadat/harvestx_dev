import { Link, useSearchParams } from 'react-router';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { CircleCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import LoadingButton from '@/components/common/LoadingButton';
import { Button } from '@/components/ui/button';
import AuthCard, { FormAlert } from '@/features/auth/components/AuthCard';
import PasswordStrength from '@/features/auth/components/PasswordStrength';
import TextField from '@/features/auth/components/TextField';
import { useResetPassword } from '@/features/auth/api';
import { resetPasswordSchema } from '@/features/auth/schemas';
import { useCooldown } from '@/features/auth/useCooldown';
import { applyFieldErrors, getErrorMessage } from '@/lib/errors';

/** `/reset-password?token=`: choose a new password. All sessions were ended by the server. */
export default function ResetPasswordPage() {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const token = params.get('token');
  const reset = useResetPassword();
  const [cooling, startCooldown] = useCooldown();
  const {
    register,
    handleSubmit,
    setError,
    control,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(resetPasswordSchema),
    defaultValues: { password: '', confirm_password: '' },
    mode: 'onSubmit',
    reValidateMode: 'onChange',
  });

  const password = useWatch({ control, name: 'password' });

  if (reset.isSuccess) {
    return (
      <AuthCard title={t('auth.resetDoneTitle')}>
        <div className="flex flex-col items-center gap-4 text-center">
          <CircleCheck className="size-12 text-success" aria-hidden="true" />
          <p>{t('auth.resetDoneText')}</p>
          <Button asChild className="h-11 w-full">
            <Link to="/login">{t('auth.login')}</Link>
          </Button>
        </div>
      </AuthCard>
    );
  }

  if (!token) {
    return (
      <AuthCard title={t('auth.resetInvalidTitle')} description={t('auth.resetInvalid')}>
        <Button asChild className="h-11 w-full">
          <Link to="/forgot-password">{t('auth.sendResetLink')}</Link>
        </Button>
      </AuthCard>
    );
  }

  const onSubmit = ({ password }) =>
    reset.mutate(
      { token, password },
      {
        onError: (err) => {
          if (err.code === 'RATE_LIMITED') startCooldown();
          applyFieldErrors(err, setError, ['password']);
        },
      },
    );

  const err = reset.error;
  const expired = err?.code === 'INVALID_OR_EXPIRED_TOKEN';
  const formMessage = err && !err.errors?.length && !expired ? getErrorMessage(err, t) : null;

  return (
    <AuthCard title={t('auth.resetTitle')} description={t('auth.resetIntro')}>
      {expired && (
        <FormAlert>
          {t('auth.resetInvalid')}{' '}
          <Link to="/forgot-password" className="font-medium underline">
            {t('auth.sendResetLink')}
          </Link>
        </FormAlert>
      )}
      {(formMessage || errors.root?.server) && <FormAlert>{formMessage ?? errors.root.server.message}</FormAlert>}
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
        <TextField
          id="reset-password"
          label={t('auth.newPassword')}
          type="password"
          autoComplete="new-password"
          error={errors.password}
          {...register('password')}
        >
          <PasswordStrength value={password} />
        </TextField>
        <TextField
          id="reset-confirm"
          label={t('auth.confirmPassword')}
          type="password"
          autoComplete="new-password"
          error={errors.confirm_password}
          {...register('confirm_password')}
        />
        <LoadingButton type="submit" className="h-11 w-full" pending={reset.isPending} disabled={cooling}>
          {t('auth.resetSubmit')}
        </LoadingButton>
      </form>
    </AuthCard>
  );
}
