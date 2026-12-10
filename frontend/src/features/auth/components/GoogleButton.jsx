import { GoogleLogin } from '@react-oauth/google';
import { useTranslation } from 'react-i18next';
import { useLang } from '@/hooks/useLang';
import { GOOGLE_ENABLED } from '@/features/auth/googleEnabled';


/** Google's own button. Hands the ID token to `onToken`. Not shown when no client id is set. */
export default function GoogleButton({ onToken, onFailure }) {
  const { t } = useTranslation();
  const lang = useLang();
  if (!GOOGLE_ENABLED) return null;
  return (
    <div className="flex justify-center" aria-label={t('auth.google')}>
      <GoogleLogin
        key={lang}
        locale={lang}
        text="continue_with"
        width="320"
        onSuccess={(response) => (response.credential ? onToken(response.credential) : onFailure())}
        onError={onFailure}
      />
    </div>
  );
}
