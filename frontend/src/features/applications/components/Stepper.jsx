import { Check } from 'lucide-react';
import { cn } from '@/lib/utils';
import { toLocaleDigits } from '@/lib/format';
import { useLang } from '@/hooks/useLang';

/** Numbered steps. `steps` are already-translated labels; `current` is the 0-based active one. */
export default function Stepper({ steps, current }) {
  const lang = useLang();
  return (
    <ol className="flex items-center gap-2">
      {steps.map((label, index) => {
        const done = index < current;
        const active = index === current;
        return (
          <li key={label} className="flex min-w-0 flex-1 items-center gap-2" aria-current={active ? 'step' : undefined}>
            <span
              className={cn(
                'flex size-8 shrink-0 items-center justify-center rounded-full border text-sm font-medium',
                done && 'border-primary bg-primary text-primary-foreground',
                active && 'border-primary text-primary',
              )}
            >
              {done ? <Check className="size-4" aria-hidden="true" /> : toLocaleDigits(index + 1, lang)}
            </span>
            <span className={cn('hidden truncate text-sm sm:block', active ? 'font-medium' : 'text-muted-foreground')}>
              {label}
            </span>
            <span className="sr-only sm:hidden">{label}</span>
          </li>
        );
      })}
    </ol>
  );
}
