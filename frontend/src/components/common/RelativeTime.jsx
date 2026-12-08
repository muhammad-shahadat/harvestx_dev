import { formatDateTime, formatRelative } from '@/lib/format';
import { useLang } from '@/hooks/useLang';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

/** "৩ ঘণ্টা আগে", with the full Dhaka time in a tooltip. */
export default function RelativeTime({ value, className }) {
  const lang = useLang();
  if (!value) return null;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <time dateTime={value} className={className}>
          {formatRelative(value, lang)}
        </time>
      </TooltipTrigger>
      <TooltipContent>{formatDateTime(value, lang)}</TooltipContent>
    </Tooltip>
  );
}
