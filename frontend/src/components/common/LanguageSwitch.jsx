import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { useUiStore } from '@/stores/uiStore';
import { useAuthStore } from '@/stores/authStore';
import { useUpdateMe } from '@/features/account/api';
import { getErrorMessage } from '@/lib/errors';

const LANGUAGES = [
  { code: 'bn', label: 'বাংলা' },
  { code: 'en', label: 'English' },
];

/** বাংলা / English toggle. Saves to uiStore; when signed in, also saves `preferred_language` on the server. */
export default function LanguageSwitch() {
  const { t } = useTranslation();
  const language = useUiStore((s) => s.language);
  const setLanguage = useUiStore((s) => s.setLanguage);
  const status = useAuthStore((s) => s.status);
  const { mutate } = useUpdateMe();

  function choose(code) {
    if (code === language) return;
    setLanguage(code);
    if (status === 'authenticated') {
      mutate(
        { preferred_language: code },
        { onError: (err) => toast.error(getErrorMessage(err, t)) },
      );
    }
  }

  return (
    <div role="group" aria-label={t('common.language')} className="flex rounded-lg border p-0.5">
      {LANGUAGES.map(({ code, label }) => (
        <Button
          key={code}
          type="button"
          size="sm"
          variant={language === code ? 'default' : 'ghost'}
          aria-pressed={language === code}
          className="h-10 min-w-11 px-3"
          onClick={() => choose(code)}
        >
          {label}
        </Button>
      ))}
    </div>
  );
}
