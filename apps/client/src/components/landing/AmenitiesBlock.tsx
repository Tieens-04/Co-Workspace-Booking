import { useEffect, useState } from 'react';
import { Reveal } from '@/components/editorial/Reveal';
import { SplitReveal } from '@/components/editorial/SplitReveal';
import { ScrollReveal } from '@/components/motion/ScrollReveal';
import { AmenityIcon } from '../rooms/AmenityIcon';
import { roomApi } from '../../services/room.api';
import type { Amenity } from '../../types/room';

/** Matte Bento list of the real amenity catalogue. Renders nothing on failure or when empty. */
export function AmenitiesBlock() {
  const [amenities, setAmenities] = useState<Amenity[]>([]);

  useEffect(() => {
    const controller = new AbortController();
    roomApi
      .getAmenities(controller.signal)
      .then((response) => {
        if (!controller.signal.aborted) setAmenities(response.data ?? []);
      })
      .catch(() => {
        if (!controller.signal.aborted) setAmenities([]);
      });
    return () => controller.abort();
  }, []);

  if (amenities.length === 0) return null;

  return (
    <section aria-labelledby="landing-amenities-title" className="py-16 md:py-24">
      <div className="container-page">
        <div className="grid gap-10 border-t border-border pt-12 lg:grid-cols-12 lg:gap-12">
          <header className="grid content-start gap-4 lg:sticky lg:top-28 lg:col-span-4 lg:self-start">
            <p className="eyebrow">Tiện ích</p>
            <SplitReveal
              as="h2"
              id="landing-amenities-title"
              by="words"
              duration={0.48}
              className="text-display-lg font-normal"
            >
              Tiện ích trong từng không gian.
            </SplitReveal>
            <Reveal y={14} duration={0.44} delay={0.1}>
              <p className="max-w-[36ch] text-[0.9375rem] leading-relaxed text-muted-foreground">
                Mỗi phòng có bộ tiện ích riêng. Bạn có thể lọc theo tiện ích khi tìm không gian và
                xem đầy đủ ở trang chi tiết phòng.
              </p>
            </Reveal>
          </header>
          <ul className="grid gap-4 sm:grid-cols-2 lg:col-span-8 lg:col-start-5">
            {amenities.map((amenity, index) => (
              <li key={amenity.id} className="min-w-0">
                <ScrollReveal
                  variant="card"
                  delayMs={index * 40}
                  className="bento-card group flex h-full items-start gap-4 p-5"
                >
                  <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-[12px] border border-border bg-surface-elevated text-foreground transition-colors duration-200 group-hover:border-primary/40 group-hover:text-primary">
                    <AmenityIcon icon={amenity.icon} className="size-5" />
                  </span>
                  <div className="grid min-w-0 gap-1">
                    <h3 className="text-h3 font-normal">{amenity.name}</h3>
                    {amenity.description && (
                      <p className="text-sm leading-relaxed text-muted-foreground">
                        {amenity.description}
                      </p>
                    )}
                  </div>
                </ScrollReveal>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
