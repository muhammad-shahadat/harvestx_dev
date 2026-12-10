import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';

/** Button with a spinner, disabled while `pending`. */
export default function LoadingButton({ pending = false, disabled, children, ...props }) {
  return (
    <Button disabled={pending || disabled} aria-busy={pending || undefined} {...props}>
      {pending && <Loader2 className="size-5 animate-spin" aria-hidden="true" />}
      {children}
    </Button>
  );
}
