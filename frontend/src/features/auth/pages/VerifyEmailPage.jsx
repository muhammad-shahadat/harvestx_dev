import { useEffect, useRef } from 'react';
import { Link, useSearchParams } from 'react-router';
import { CircleCheck, Loader2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import AuthCard, { FormAlert } from '@/features/auth/components/AuthCard';
import ResendVerification from '@/features/auth/components/ResendVerification';
import { useVerifyEmail } from '@/features/auth/api';
import { getErrorMessage } from '@/lib/errors';

/** `/verify-email?token=`: sends the token once on arrival. */
export default function VerifyEmailPage() {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const token = params.get('token');
  const verify = useVerifyEmail();
  const sent = useRef(false);

  useEffect(() => {
    if (!token || sent.current) return; // a token works once; StrictMode must not send it twice
    sent.current = true;
    verify.mutate(token);
  }, [token, verify]);

  if (verify.isSuccess) {
    return (
      <AuthCard title={t('auth.verifiedTitle')}>
        <div className="flex flex-col items-center gap-4 text-center">
          <CircleCheck className="size-12 text-success" aria-hidden="true" />
          <p>{t('auth.verifiedText')}</p>
          <Button asChild className="h-11 w-full">
            <Link to="/login">{t('auth.login')}</Link>
          </Button>
        </div>
      </AuthCard>
    );
  }

  if (!token || verify.isError) {
    const invalidLink = !token || verify.error?.code === 'INVALID_OR_EXPIRED_TOKEN';
    return (
      <AuthCard title={t('auth.verifyFailedTitle')} description={invalidLink ? t('auth.verifyExpired') : undefined}>
        {!invalidLink && <FormAlert>{getErrorMessage(verify.error, t)}</FormAlert>}
        <ResendVerification />
      </AuthCard>
    );
  }

  return (
    <AuthCard title={t('auth.verifyingTitle')}>
      <div className="flex items-center justify-center gap-3 py-4" role="status">
        <Loader2 className="size-6 animate-spin text-primary" aria-hidden="true" />
        <span>{t('auth.verifying')}</span>
      </div>
    </AuthCard>
  );
}
