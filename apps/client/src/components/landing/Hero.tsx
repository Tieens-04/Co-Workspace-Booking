import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ArrowUpRight, Clock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Reveal } from '@/components/editorial/Reveal';
import { SplitReveal } from '@/components/editorial/SplitReveal';
import { LivePulseDot, ScrollReveal } from '@/components/motion/ScrollReveal';
import { cn } from '@/lib/utils';
import type { RoomListItem } from '../../types/room';
import { formatVnd } from '../../utils/format';
import { ArchitecturalFallback } from './ArchitecturalFallback';
import type { LandingStatus } from './useLandingRooms';

interface HeroProps {
  /** First real room that has a cover photo, if any. */
  room: RoomListItem | undefined;
  status: LandingStatus;
}

const PREVIEW_SLOTS = [
  { time: '09:00', state: 'selected' },
  { time: '09:30', state: 'selected' },
  { time: '10:00', state: 'free' },
  { time: '10:30', state: 'booked' },
  { time: '11:00', state: 'free' },
  { time: '11:30', state: 'free' },
] as const;

/**
 * Light hero: oversized editorial headline, lead + Liquid Glass CTA & slot preview panel in
 * the first viewport, then an unclipped real room photo rendered immediately for optimal LCP.
 */
export function Hero({ room, status }: HeroProps) {
  return (
    <section
      aria-labelledby="landing-hero-title"
      className="relative overflow-hidden pt-8 pb-16 md:pt-14 md:pb-24"
    >
      <div className="container-page">
        <div className="grid gap-8 lg:grid-cols-12 lg:items-end lg:gap-10">
          <div className="lg:col-span-7">
            <Reveal immediate y={10} duration={0.4}>
              <p className="mb-5 inline-flex items-center gap-2 rounded-full border border-border bg-surface-elevated px-3.5 py-1.5 font-mono text-[11px] tracking-[0.1em] text-muted-foreground uppercase md:mb-7">
                <LivePulseDot />
                Co-Space Working · Khung giờ 30 phút
              </p>
            </Reveal>
            <SplitReveal
              as="h1"
              id="landing-hero-title"
              by="words"
              trigger="mount"
              delay={0.08}
              duration={0.48}
              className="text-hero font-normal"
            >
              Không gian cho <br className="hidden sm:block" />ý tưởng lớn.
            </SplitReveal>
            <Reveal immediate y={12} duration={0.48} delay={0.18}>
              <p className="mt-5 max-w-[40ch] text-base leading-relaxed text-muted-foreground md:mt-6 md:text-lg">
                Tìm nơi làm việc phù hợp. Chọn thời gian. Đặt chỗ dễ dàng.
              </p>
            </Reveal>
            <div className="mt-7 flex flex-wrap items-center gap-3">
              <Button asChild variant="glass" size="lg" className="group">
                <Link to="/rooms">
                  Khám phá không gian
                  <ArrowRight
                    aria-hidden="true"
                    className="transition-transform duration-300 ease-editorial group-hover:translate-x-1"
                  />
                </Link>
              </Button>
              <Button asChild variant="outline" size="lg">
                <a href="#landing-steps-title">Cách đặt chỗ</a>
              </Button>
            </div>
          </div>

          <ScrollReveal variant="hero" immediate delayMs={90} className="lg:col-span-5">
            <div className="glass-panel rounded-[24px] p-5 sm:p-6">
              <div className="flex items-center justify-between gap-3 border-b border-border/70 pb-3.5">
                <span className="inline-flex items-center gap-2 font-mono text-[11px] tracking-[0.12em] text-muted-foreground uppercase">
                  <LivePulseDot />
                  Lịch đặt 30 phút
                </span>
                <span className="font-mono text-xs font-medium text-foreground tabular-nums">
                  {room ? formatVnd(room.pricePerHour) : 'Minh bạch theo giờ'}
                </span>
              </div>

              <div className="mt-4 flex items-center justify-between gap-2 text-sm">
                <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                  <Clock aria-hidden="true" className="size-3.5" />
                  Khung mẫu hôm nay
                </span>
                <span className="rounded-full border border-border bg-surface-elevated px-2.5 py-0.5 font-mono text-[11px] text-foreground tabular-nums">
                  09:00 – 10:00
                </span>
              </div>

              <div
                aria-hidden="true"
                className="mt-3.5 grid grid-cols-3 gap-2 sm:grid-cols-6 lg:grid-cols-3"
              >
                {PREVIEW_SLOTS.map((slot, index) => (
                  <span
                    key={slot.time}
                    style={{ animationDelay: `${160 + index * 20}ms` }}
                    className={cn(
                      'cospace-chip-pop inline-flex h-10 items-center justify-center rounded-full border font-mono text-xs tabular-nums',
                      slot.state === 'selected' &&
                        'border-transparent bg-primary text-primary-foreground shadow-sm',
                      slot.state === 'free' &&
                        'border-border bg-surface-elevated text-foreground',
                      slot.state === 'booked' &&
                        'border-dashed border-border bg-muted/60 text-muted-foreground line-through opacity-55',
                    )}
                  >
                    {slot.time}
                  </span>
                ))}
              </div>

              <div className="mt-4 flex items-center justify-between gap-3 border-t border-border/70 pt-3.5 text-xs text-muted-foreground">
                <span>Từ 1 đến 8 giờ · Không phí ẩn</span>
                <Link
                  to={room ? `/rooms/${room.id}` : '/rooms'}
                  state={room ? { from: '/' } : undefined}
                  className="inline-flex items-center gap-1 font-medium text-foreground underline decoration-border underline-offset-4 transition-colors hover:decoration-foreground"
                >
                  {room ? room.name : 'Chọn phòng'}
                  <ArrowUpRight aria-hidden="true" className="size-3.5" />
                </Link>
              </div>
            </div>
          </ScrollReveal>
        </div>

        <div className="mt-10 md:mt-14">
          <figure className="grid gap-3">
            {/* Key by room so a failed image state never leaks to another photo. */}
            <HeroPhoto key={room?.id ?? 'none'} room={status === 'success' ? room : undefined} />
            {status === 'success' && room && (
              <figcaption className="flex items-baseline justify-between gap-4 border-t border-border pt-3 text-sm">
                <span className="eyebrow">Trong ảnh</span>
                <Link
                  to={`/rooms/${room.id}`}
                  state={{ from: '/' }}
                  className="inline-flex min-h-11 items-center gap-1 font-medium underline decoration-input underline-offset-4 transition-colors duration-150 hover:decoration-foreground"
                >
                  {room.name}
                  <ArrowUpRight aria-hidden="true" className="size-4" />
                </Link>
              </figcaption>
            )}
          </figure>
        </div>
      </div>
    </section>
  );
}

function HeroPhoto({ room }: { room: RoomListItem | undefined }) {
  const [failed, setFailed] = useState(false);
  const frame =
    'aspect-[4/3] overflow-hidden rounded-[24px] border border-border bg-card sm:aspect-[16/9] lg:aspect-[21/9]';

  if (!room?.coverImage || failed) {
    return (
      <div className={`relative ${frame}`}>
        <ArchitecturalFallback />
      </div>
    );
  }

  return (
    <div className={frame}>
      <img
        src={room.coverImage}
        alt={`Không gian ${room.name}`}
        loading="eager"
        fetchPriority="high"
        decoding="async"
        onError={() => setFailed(true)}
        className="size-full object-cover"
      />
    </div>
  );
}
