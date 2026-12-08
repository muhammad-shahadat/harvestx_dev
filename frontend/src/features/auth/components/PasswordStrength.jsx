import { useTranslation } from 'react-i18next';
import { passwordStrength } from '@/features/auth/schemas';

const STRENGTH_BAR = ['bg-muted', 'bg-destructive', 'bg-info', 'bg-success'];

/** Colour-and-text hint under a new-password field. */
export default function PasswordStrength({ value }) {
  const { t } = useTranslation();
  const level = passwordStrength(value);
  if (level === 0) return <p className="text-sm text-muted-foreground">{t('auth.passwordHint')}</p>;
  return (
    <div className="space-y-1" aria-live="polite">
      <div className="flex gap-1" aria-hidden="true">
        {[1, 2, 3].map((step) => (
          <span key={step} className={`h-1.5 flex-1 rounded-full ${step <= level ? STRENGTH_BAR[level] : 'bg-muted'}`} />
        ))}
      </div>
      <p className="text-sm text-muted-foreground">{t(`auth.strength.${level}`)}</p>
    </div>
  );
}
