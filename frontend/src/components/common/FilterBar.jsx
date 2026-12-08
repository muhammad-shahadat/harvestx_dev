import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { Search } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';

const ALL = '__all__';

/**
 * Search box (debounced 300 ms, param `search`) plus selects, all kept in the URL.
 * `selects`: [{ param, label, options: [{ value, label }] }]. Changing a filter resets `page`.
 */
export default function FilterBar({ selects = [], searchParam = 'search', searchPlaceholder, hideSearch = false }) {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const urlSearch = params.get(searchParam) ?? '';
  const [text, setText] = useState(urlSearch);
  const debounced = useDebouncedValue(text, 300);

  function update(changes) {
    const copy = new URLSearchParams(params);
    for (const [key, value] of Object.entries(changes)) {
      if (value) copy.set(key, value);
      else copy.delete(key);
    }
    copy.delete('page');
    setParams(copy, { replace: true });
  }

  useEffect(() => {
    if (debounced !== urlSearch) update({ [searchParam]: debounced.trim() });
    // Only the debounced text should trigger a write.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debounced]);

  return (
    <div className="flex flex-col gap-3 sm:flex-row">
      {!hideSearch && (
        <div className="relative flex-1">
          <Search
            className="pointer-events-none absolute start-3 top-1/2 size-5 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            type="search"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={searchPlaceholder ?? t('common.search')}
            aria-label={searchPlaceholder ?? t('common.search')}
            className="h-11 ps-10"
          />
        </div>
      )}
      {selects.map((select) => (
        <Select
          key={select.param}
          value={params.get(select.param) ?? ALL}
          onValueChange={(value) => update({ [select.param]: value === ALL ? '' : value })}
        >
          <SelectTrigger className="h-11 w-full sm:w-48" aria-label={select.label}>
            <SelectValue placeholder={select.label} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>{select.label}</SelectItem>
            {select.options.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ))}
    </div>
  );
}
