import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link } from 'react-router';
import { ChevronRight, LogOut } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import ErrorState from '@/components/common/ErrorState';
import KeyValueList from '@/components/common/KeyValueList';
import LoadingButton from '@/components/common/LoadingButton';
import PageHeader from '@/components/common/PageHeader';
import { PageSkeleton } from '@/components/common/Skeletons';
import StatusBadge from '@/components/common/StatusBadge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { visibleAccountLinks } from '@/features/account/accountLinks';
import { useUpdateMe } from '@/features/account/api';
import { profileSchema, toProfileBody } from '@/features/account/schemas';
import { logout, useMe } from '@/features/auth/api';
import TextField from '@/features/auth/components/TextField';
import { FormAlert } from '@/features/auth/components/AuthCard';
import { applyFieldErrors, getErrorMessage } from '@/lib/errors';
import { useUiStore } from '@/stores/uiStore';

const FIELDS = ['full_name', 'mobile_number', 'preferred_language'];

function ProfileForm({ me }) {
  const { t } = useTranslation();
  const setLanguage = useUiStore((s) => s.setLanguage);
  const update = useUpdateMe();
  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors, isDirty },
  } = useForm({
    resolver: zodResolver(profileSchema),
    defaultValues: {
      full_name: me.full_name ?? '',
      mobile_number: me.mobile_number ?? '',
      preferred_language: me.preferred_language === 'en' ? 'en' : 'bn',
    },
    mode: 'onSubmit',
    reValidateMode: 'onChange',
  });

  const onSubmit = (values) =>
    update.mutate(toProfileBody(values), {
      onSuccess: () => {
        setLanguage(values.preferred_language);
        toast.success(t('account.saved'));
      },
      onError: (err) => applyFieldErrors(err, setError, FIELDS),
    });

  const err = update.error;
  const formMessage = err && !err.errors?.length ? getErrorMessage(err, t) : null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('account.profile')}</CardTitle>
      </CardHeader>
      <CardContent>
        {(formMessage || errors.root?.server) && (
          <div className="mb-4">
            <FormAlert>{formMessage ?? errors.root.server.message}</FormAlert>
          </div>
        )}
        <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
          <TextField
            id="profile-name"
            label={t('auth.fullName')}
            autoComplete="name"
            error={errors.full_name}
            {...register('full_name')}
          />
          <TextField
            id="profile-mobile"
            label={t('auth.mobile')}
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            placeholder="01XXXXXXXXX"
            hint={t('account.mobileOptional')}
            error={errors.mobile_number}
            {...register('mobile_number')}
          />
          <Controller
            control={control}
            name="preferred_language"
            render={({ field }) => (
              <fieldset className="space-y-2">
                <legend className="text-sm font-medium">{t('account.language')}</legend>
                <RadioGroup value={field.value} onValueChange={field.onChange} className="flex gap-6">
                  {[
                    { value: 'bn', label: t('common.bangla') },
                    { value: 'en', label: t('common.english') },
                  ].map((option) => (
                    <div key={option.value} className="flex min-h-11 items-center gap-2">
                      <RadioGroupItem id={`lang-${option.value}`} value={option.value} />
                      <Label htmlFor={`lang-${option.value}`}>{option.label}</Label>
                    </div>
                  ))}
                </RadioGroup>
              </fieldset>
            )}
          />
          <LoadingButton type="submit" className="h-11" pending={update.isPending} disabled={!isDirty}>
            {t('account.saveProfile')}
          </LoadingButton>
        </form>
      </CardContent>
    </Card>
  );
}

/** /account: profile form, read-only role and status, and links. */
export default function AccountPage() {
  const { t } = useTranslation();
  const me = useMe();

  if (me.isPending) return <PageSkeleton />;
  if (me.isError) return <ErrorState error={me.error} onRetry={me.refetch} />;

  const links = visibleAccountLinks(me.data.role);
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader title={t('nav.account')} subtitle={me.data.email} />
      <ProfileForm me={me.data} />
      <Card>
        <CardContent>
          <KeyValueList
            items={[
              { label: t('account.role'), value: t(`account.roles.${me.data.role}`, { defaultValue: me.data.role }) },
              {
                label: t('account.status'),
                value: <StatusBadge kind="account" value={me.data.account_status} />,
              },
            ]}
          />
          {me.data.account_status === 'suspended' && (
            <Link to="/account/suspended" className="mt-2 inline-flex min-h-11 items-center text-primary underline">
              {t('account.suspendedMore')}
            </Link>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardContent className="p-2">
          <ul>
            {links.map(({ to, label, icon: Icon }) => (
              <li key={to}>
                <Link
                  to={to}
                  className="flex min-h-12 items-center gap-3 rounded-lg px-3 hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Icon className="size-5 text-muted-foreground" aria-hidden="true" />
                  <span className="flex-1">{t(label)}</span>
                  <ChevronRight className="size-5 text-muted-foreground rtl:rotate-180" aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
      <Button variant="outline" className="h-11 w-full sm:w-auto" onClick={() => logout()}>
        <LogOut className="size-5" aria-hidden="true" />
        {t('nav.logout')}
      </Button>
    </div>
  );
}
