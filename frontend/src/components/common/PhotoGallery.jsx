import { useState } from 'react';
import { ImageOff } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Carousel, CarouselContent, CarouselItem, CarouselNext, CarouselPrevious } from '@/components/ui/carousel';
import { cn } from '@/lib/utils';

function Photo({ photo, alt, eager, className }) {
  return (
    <img
      src={photo.url}
      alt={alt}
      loading={eager ? 'eager' : 'lazy'}
      className={cn('aspect-[4/3] w-full rounded-lg object-cover', className)}
    />
  );
}

/**
 * Listing photos: a swipe carousel on mobile, the main image plus thumbnails from `md`.
 * `photos`: [{ id, url }] in display order. `alt` describes the crop.
 */
export default function PhotoGallery({ photos = [], alt = '' }) {
  const { t } = useTranslation();
  const [index, setIndex] = useState(0);

  if (photos.length === 0) {
    return (
      <div className="flex aspect-[4/3] w-full flex-col items-center justify-center gap-2 rounded-lg bg-muted text-muted-foreground">
        <ImageOff className="size-10" aria-hidden="true" />
        <p className="text-sm">{t('browse.noPhoto')}</p>
      </div>
    );
  }

  const current = photos[Math.min(index, photos.length - 1)];
  return (
    <div>
      <div className="md:hidden">
        <Carousel opts={{ loop: false }}>
          <CarouselContent>
            {photos.map((photo, i) => (
              <CarouselItem key={photo.id}>
                <Photo photo={photo} alt={alt} eager={i === 0} />
              </CarouselItem>
            ))}
          </CarouselContent>
          {photos.length > 1 && (
            <>
              <CarouselPrevious className="start-2" />
              <CarouselNext className="end-2" />
            </>
          )}
        </Carousel>
      </div>
      <div className="hidden space-y-3 md:block">
        <Photo photo={current} alt={alt} eager />
        {photos.length > 1 && (
          <ul className="grid grid-cols-5 gap-2">
            {photos.map((photo, i) => (
              <li key={photo.id}>
                <button
                  type="button"
                  onClick={() => setIndex(i)}
                  aria-label={t('browse.showPhoto', { n: i + 1 })}
                  aria-current={photo.id === current.id}
                  className={cn(
                    'block w-full overflow-hidden rounded-md border-2 focus-visible:ring-2 focus-visible:ring-ring',
                    photo.id === current.id ? 'border-primary' : 'border-transparent',
                  )}
                >
                  <img src={photo.url} alt="" loading="lazy" className="aspect-[4/3] w-full object-cover" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
