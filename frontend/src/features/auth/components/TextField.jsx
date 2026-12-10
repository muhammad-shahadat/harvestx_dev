import { useState } from 'react';
import { Eye, EyeOff, CircleAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useErrorText } from '@/features/auth/useErrorText';

/** Label, input, hint and error for one field. `error` is the react-hook-form error object. */
export default function TextField({ id, label, error, hint, type = 'text', children, ref, ...props }) {
  const errorText = useErrorText()(error);
  const [shown, setShown] = useState(false);
  const { t } = useTranslation();
  const isPassword = type === 'password';

  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <div className="relative">
        <Input
          id={id}
          ref={ref}
          type={isPassword && shown ? 'text' : type}
          aria-invalid={error ? true : undefined}
          aria-describedby={errorText ? `${id}-error` : hint ? `${id}-hint` : undefined}
          className={isPassword ? 'h-11 pe-12' : 'h-11'}
          {...props}
        />
        {isPassword && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="absolute end-0 top-0 size-11"
            aria-label={shown ? t('auth.hidePassword') : t('auth.showPassword')}
            aria-pressed={shown}
            onClick={() => setShown((value) => !value)}
          >
            {shown ? <EyeOff className="size-5" aria-hidden="true" /> : <Eye className="size-5" aria-hidden="true" />}
          </Button>
        )}
      </div>
      {children}
      {errorText ? (
        <p id={`${id}-error`} className="flex items-start gap-1.5 text-sm text-destructive-text">
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          {errorText}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-sm text-muted-foreground">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
