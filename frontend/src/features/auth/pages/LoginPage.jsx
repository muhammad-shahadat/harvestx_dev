import { useState } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslation } from 'react-i18next';
import LoadingButton from '@/components/common/LoadingButton';
import AuthCard, { FormAlert } from '@/features/auth/components/AuthCard';
import GoogleButton from '@/features/auth/components/GoogleButton';
import { GOOGLE_ENABLED } from '@/features/auth/googleEnabled';
import ResendVerification from '@/features/auth/components/ResendVerification';
import TextField from '@/features/auth/components/TextField';
import { useGoogleLogin, useLogin } from '@/features/auth/api';
import { loginSchema, safeNext } from '@/features/auth/schemas';
import { useCooldown } from '@/features/auth/useCooldown';
import { useLang } from '@/hooks/useLang';
import { ApiError, applyFieldErrors, getErrorMessage } from '@/lib/errors';
import { homePathForRole } from '@/lib/roleHome';
import { useAuthStore } from '@/stores/authStore';

/** `/login`: email and password, or Google. Signed-in users are sent on to `next` or their home. */
export default function LoginPage() {
  const { t } = useTranslation();
  const lang = useLang();
  const [params] = useSearchParams();
  const next = safeNext(params.get('next'));
  const status = useAuthStore((s) => s.status);
  const user = useAuthStore((s) => s.user);
  const login = useLogin();
  const google = useGoogleLogin();
  const [cooling, startCooldown] = useCooldown();
  const [typedEmail, setTypedEmail] = useState('');
  const [failure, setFailure] = useState(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' },
    mode: 'onSubmit',
    reValidateMode: 'onChange',
  });

  if (status === 'authenticated' && user) return <Navigate to={next ?? homePathForRole(user.role)} replace />;

  const onError = (err) => {
    if (err.code === 'RATE_LIMITED') startCooldown();
    if (err.code === 'VALIDATION_FAILED' && applyFieldErrors(err, setError, ['email', 'password'])) {
      setFailure(null);
      return;
    }
    setFailure(err);
  };

  const onSubmit = (values) => {
    setFailure(null);
    setTypedEmail(values.email);
    login.mutate(values, { onError });
  };

  const onGoogleToken = (idToken) => {
    setFailure(null);
    google.mutate({ idToken, language: lang }, { onError });
  };

  const message = failure ? getErrorMessage(failure, t) : null;

  return (
    <AuthCard title={t('auth.loginTitle')} description={t('auth.loginIntro')}>
      {message && <FormAlert>{message}</FormAlert>}
      {errors.root?.server && <FormAlert>{errors.root.server.message}</FormAlert>}
      {failure?.code === 'EMAIL_NOT_VERIFIED' && (
        <div className="space-y-2 rounded-lg border bg-muted p-4">
          <p className="text-sm">{t('auth.verifyFirst')}</p>
          <ResendVerification defaultEmail={typedEmail} />
        </div>
      )}
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
        <TextField
          id="login-email"
          label={t('auth.email')}
          type="email"
          autoComplete="email"
          inputMode="email"
          error={errors.email}
          {...register('email')}
        />
        <TextField
          id="login-password"
          label={t('auth.password')}
          type="password"
          autoComplete="current-password"
          error={errors.password}
          {...register('password')}
        />
        <div className="text-end">
          <Link to="/forgot-password" className="text-sm font-medium text-primary underline-offset-4 hover:underline">
            {t('auth.forgotLink')}
          </Link>
        </div>
        <LoadingButton type="submit" className="h-11 w-full" pending={login.isPending} disabled={cooling || google.isPending}>
          {t('auth.login')}
        </LoadingButton>
      </form>
      {GOOGLE_ENABLED && (
        <>
          <div className="flex items-center gap-3 text-sm text-muted-foreground" aria-hidden="true">
            <span className="h-px flex-1 bg-border" />
            {t('auth.or')}
            <span className="h-px flex-1 bg-border" />
          </div>
          <GoogleButton onToken={onGoogleToken} onFailure={() => setFailure(new ApiError({ status: 401, code: 'INVALID_GOOGLE_TOKEN' }))} />
        </>
      )}
      <p className="text-center text-sm text-muted-foreground">
        {t('auth.noAccount')}{' '}
        <Link to="/register" className="font-medium text-primary underline-offset-4 hover:underline">
          {t('auth.registerLink')}
        </Link>
      </p>
    </AuthCard>
  );
}
