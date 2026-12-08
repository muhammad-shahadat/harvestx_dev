import { Controller, useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link, Navigate } from 'react-router';
import { MailCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import LoadingButton from '@/components/common/LoadingButton';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import AuthCard, { FormAlert } from '@/features/auth/components/AuthCard';
import PasswordStrength from '@/features/auth/components/PasswordStrength';
import TextField from '@/features/auth/components/TextField';
import { useErrorText } from '@/features/auth/useErrorText';
import { useRegister } from '@/features/auth/api';
import { registerSchema } from '@/features/auth/schemas';
import { useCooldown } from '@/features/auth/useCooldown';
import { useLang } from '@/hooks/useLang';
import { applyFieldErrors, getErrorMessage } from '@/lib/errors';
import { homePathForRole } from '@/lib/roleHome';
import { useAuthStore } from '@/stores/authStore';

const FIELDS = ['full_name', 'email', 'mobile_number', 'password', 'preferred_language'];

/** `/register`: create an account. The success screen always says "check your email". */
export default function RegisterPage() {
  const { t } = useTranslation();
  const errorText = useErrorText();
  const lang = useLang();
  const status = useAuthStore((s) => s.status);
  const user = useAuthStore((s) => s.user);
  const registerAccount = useRegister();
  const [cooling, startCooldown] = useCooldown();
  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(registerSchema),
    defaultValues: { full_name: '', email: '', mobile_number: '', password: '', confirm_password: '', terms: false },
    mode: 'onSubmit',
    reValidateMode: 'onChange',
  });

  const password = useWatch({ control, name: 'password' });

  if (status === 'authenticated' && user) return <Navigate to={homePathForRole(user.role)} replace />;

  if (registerAccount.isSuccess) {
    return (
      <AuthCard title={t('auth.checkEmailTitle')}>
        <div className="flex flex-col items-center gap-4 text-center">
          <MailCheck className="size-12 text-success" aria-hidden="true" />
          <p>{t('auth.checkEmailText')}</p>
          <Button asChild variant="outline" className="h-11">
            <Link to="/login">{t('auth.backToLogin')}</Link>
          </Button>
        </div>
      </AuthCard>
    );
  }

  const onSubmit = ({ full_name, email, mobile_number, password }) =>
    registerAccount.mutate(
      { full_name, email, mobile_number, password, preferred_language: lang },
      {
        onError: (err) => {
          if (err.code === 'RATE_LIMITED') startCooldown();
          applyFieldErrors(err, setError, FIELDS);
        },
      },
    );

  const err = registerAccount.error;
  const formMessage = err && !err.errors?.length ? getErrorMessage(err, t) : null;

  return (
    <AuthCard title={t('auth.registerTitle')} description={t('auth.registerIntro')}>
      {(formMessage || errors.root?.server) && <FormAlert>{formMessage ?? errors.root.server.message}</FormAlert>}
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
        <TextField
          id="reg-name"
          label={t('auth.fullName')}
          autoComplete="name"
          error={errors.full_name}
          {...register('full_name')}
        />
        <TextField
          id="reg-email"
          label={t('auth.email')}
          type="email"
          autoComplete="email"
          inputMode="email"
          error={errors.email}
          {...register('email')}
        />
        <TextField
          id="reg-mobile"
          label={t('auth.mobile')}
          type="tel"
          autoComplete="tel"
          inputMode="tel"
          placeholder="01XXXXXXXXX"
          hint={t('auth.mobileHint')}
          error={errors.mobile_number}
          {...register('mobile_number')}
        />
        <TextField
          id="reg-password"
          label={t('auth.password')}
          type="password"
          autoComplete="new-password"
          error={errors.password}
          {...register('password')}
        >
          <PasswordStrength value={password} />
        </TextField>
        <TextField
          id="reg-confirm"
          label={t('auth.confirmPassword')}
          type="password"
          autoComplete="new-password"
          error={errors.confirm_password}
          {...register('confirm_password')}
        />
        <Controller
          control={control}
          name="terms"
          render={({ field }) => (
            <div className="space-y-2">
              <div className="flex items-start gap-3">
                <Checkbox
                  id="reg-terms"
                  className="mt-1 size-5"
                  checked={field.value}
                  onCheckedChange={(checked) => field.onChange(checked === true)}
                  onBlur={field.onBlur}
                  aria-invalid={errors.terms ? true : undefined}
                />
                <label htmlFor="reg-terms" className="text-sm leading-6">
                  {t('auth.terms')}
                </label>
              </div>
              {errors.terms && <p className="text-sm text-destructive-text">{errorText(errors.terms)}</p>}
            </div>
          )}
        />
        <LoadingButton type="submit" className="h-11 w-full" pending={registerAccount.isPending} disabled={cooling}>
          {t('auth.createAccount')}
        </LoadingButton>
      </form>
      <p className="text-center text-sm text-muted-foreground">
        {t('auth.haveAccount')}{' '}
        <Link to="/login" className="font-medium text-primary underline-offset-4 hover:underline">
          {t('auth.login')}
        </Link>
      </p>
    </AuthCard>
  );
}
