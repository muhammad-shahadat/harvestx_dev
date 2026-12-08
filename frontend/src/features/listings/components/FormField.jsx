import { Label } from '@/components/ui/label';
import { useErrorText } from '@/features/auth/useErrorText';

/** A label, a control, and below it the field error or a hint. */
export default function Field({ id, label, error, hint, children }) {
  const errorText = useErrorText()(error);
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {errorText ? <p className="text-sm text-destructive-text">{errorText}</p> : hint ? <p className="text-sm text-muted-foreground">{hint}</p> : null}
    </div>
  );
}
