import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { Search, SlidersHorizontal } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import CropPicker from '@/components/common/CropPicker';
import LocationPicker from '@/components/common/LocationPicker';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { FILTER_KEYS } from '@/features/browse/browseParams';
import { useMediaQuery } from '@/hooks/useMediaQuery';

function Fields({ params, change }) {
  const { t } = useTranslation();
  return (
    <div className="space-y-4">
      <LocationPicker
        value={{ district_id: params.get('district_id') ?? '', upazila_id: params.get('upazila_id') ?? '' }}
        onChange={(v) => change({ district_id: v.district_id, upazila_id: v.upazila_id })}
      />
      <div className="space-y-2">
        <Label htmlFor="browse-crop">{t('browse.crop')}</Label>
        <CropPicker id="browse-crop" value={params.get('crop_id') ?? ''} onChange={(id) => change({ crop_id: id })} />
      </div>
    </div>
  );
}

/**
 * Search box (300 ms debounce) plus district, upazila and crop filters, all written to the URL.
 * From `md` the filters sit in the page; on mobile they open in a sheet.
 */
export default function BrowseFilters() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const isDesktop = useMediaQuery('(min-width: 768px)');
  const urlText = params.get('q') ?? '';
  const [text, setText] = useState(urlText);
  const debounced = useDebouncedValue(text, 300);
  const [sheetOpen, setSheetOpen] = useState(false);

  function change(changes) {
    const copy = new URLSearchParams(params);
    for (const [key, value] of Object.entries(changes)) {
      if (value) copy.set(key, String(value));
      else copy.delete(key);
    }
    copy.delete('page');
    setParams(copy, { replace: true });
  }

  useEffect(() => {
    if (debounced.trim() !== urlText) change({ q: debounced.trim() });
    // Only the debounced text should trigger a write.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debounced]);

  const activeCount = FILTER_KEYS.filter((key) => params.get(key)).length;

  return (
    <div className="space-y-4">
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Search
            className="pointer-events-none absolute start-3 top-1/2 size-5 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            type="search"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={t('browse.searchPlaceholder')}
            aria-label={t('browse.searchPlaceholder')}
            maxLength={100}
            className="h-11 ps-10"
          />
        </div>
        {!isDesktop && (
          <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
            <SheetTrigger asChild>
              <Button variant="outline" className="h-11 gap-2">
                <SlidersHorizontal className="size-5" aria-hidden="true" />
                {t('browse.filters')}
                {activeCount > 0 && <span className="tabular-nums">({activeCount})</span>}
              </Button>
            </SheetTrigger>
            <SheetContent side="bottom" className="max-h-[90vh] overflow-y-auto">
              <SheetHeader>
                <SheetTitle>{t('browse.filters')}</SheetTitle>
                <SheetDescription>{t('browse.filtersHelp')}</SheetDescription>
              </SheetHeader>
              <div className="px-4">
                <Fields params={params} change={change} />
              </div>
              <SheetFooter className="flex-row gap-2">
                <Button
                  variant="outline"
                  className="h-11 flex-1"
                  onClick={() => change({ district_id: '', upazila_id: '', crop_id: '' })}
                >
                  {t('browse.clear')}
                </Button>
                <Button className="h-11 flex-1" onClick={() => setSheetOpen(false)}>
                  {t('browse.apply')}
                </Button>
              </SheetFooter>
            </SheetContent>
          </Sheet>
        )}
      </div>
      {isDesktop && <Fields params={params} change={change} />}
    </div>
  );
}
