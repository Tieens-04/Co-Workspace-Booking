import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, RotateCcw, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { StatusBadge } from '@/components/common/StatusBadge';
import { SplitReveal } from '@/components/editorial/SplitReveal';
import { ScrollReveal } from '@/components/motion/ScrollReveal';
import { cn } from '@/lib/utils';
import type { RoomListItem } from '../../types/room';
import { formatVnd } from '../../utils/format';
import { ArchitecturalFallback } from './ArchitecturalFallback';
import type { LandingStatus } from './useLandingRooms';

const FEATURED_COUNT = 3;

interface FeaturedSpacesProps {
  rooms: RoomListItem[];
  status: LandingStatus;
  onRetry: () => void;
}

/** Matte Bento room band: up to three real rooms in a responsive three-column grid. */
export function FeaturedSpaces({ rooms, status, onRetry }: FeaturedSpacesProps) {
  const featured = rooms.slice(0, FEATURED_COUNT);

  return (
    <section aria-labelledby="landing-featured-title" className="py-16 md:py-24">
      <div className="container-page grid gap-10 md:gap-12">
        <header className="grid gap-6 border-t border-border pt-10 lg:grid-cols-12 lg:items-end lg:gap-10">
          <div className="grid gap-3 lg:col-span-8">
            <p className="eyebrow">Không gian tiêu biểu</p>
            <SplitReveal
              as="h2"
              id="landing-featured-title"
              by="words"
              duration={0.48}
              className="text-display-xl font-normal"
            >
              Chọn nơi hợp với nhịp làm việc.
            </SplitReveal>
          </div>
          <div className="lg:col-span-4 lg:justify-self-end">
            <Button asChild variant="outline" size="sm">
              <Link to="/rooms">
                Xem tất cả không gian
                <ArrowRight aria-hidden="true" className="size-4" />
              </Link>
            </Button>
          </div>
        </header>

        {status === 'loading' && <FeaturedSkeleton />}

        {status === 'error' && (
          <div
            role="alert"
            className="bento-card flex flex-col items-start gap-4 p-6 sm:flex-row sm:items-center sm:justify-between"
          >
            <p className="text-muted-foreground">
              Không tải được danh sách không gian. Vui lòng thử lại.
            </p>
            <Button type="button" variant="outline" onClick={onRetry}>
              <RotateCcw aria-hidden="true" />
              Thử lại
            </Button>
          </div>
        )}

        {status === 'success' && featured.length === 0 && (
          <p className="bento-card p-6 text-muted-foreground">
            Chưa có không gian nào để giới thiệu.{' '}
            <Link to="/rooms" className="font-medium text-foreground underline underline-offset-4">
              Mở trang không gian
            </Link>
          </p>
        )}

        {status === 'success' && featured.length > 0 && (
          <ul className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
            {featured.map((room, index) => (
              <li key={room.id} className="min-w-0">
                <ScrollReveal variant="card" delayMs={index * 60} className="h-full">
                  <FeaturedCard room={room} />
                </ScrollReveal>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function FeaturedCard({ room }: { room: RoomListItem }) {
  const [failed, setFailed] = useState(false);
  const isMaintenance = room.status === 'MAINTENANCE';
  const showImage = Boolean(room.coverImage) && !failed;

  return (
    <article
      data-status={room.status}
      className="bento-card group relative flex h-full flex-col gap-4 p-5 transition-[border-color,box-shadow,transform] duration-200 ease-editorial focus-within:border-ring hover:-translate-y-0.5 hover:border-outline-bright motion-reduce:transform-none"
    >
      <div className="relative aspect-[4/3] overflow-hidden rounded-[16px] border border-border bg-background">
        {showImage ? (
          <img
            src={room.coverImage ?? undefined}
            alt={`Không gian ${room.name}`}
            loading="lazy"
            decoding="async"
            onError={() => setFailed(true)}
            className={cn(
              'size-full object-cover transition-transform duration-500 ease-editorial group-focus-within:scale-[1.03] group-hover:scale-[1.03]',
              isMaintenance && 'opacity-70 grayscale',
            )}
          />
        ) : (
          <ArchitecturalFallback tone="paper" />
        )}
        {isMaintenance && (
          <StatusBadge kind="room" status={room.status} className="absolute top-3 left-3" />
        )}
      </div>

      <div className="flex flex-1 flex-col justify-between gap-4">
        <div className="grid min-w-0 gap-2">
          {/* Free-text names up to 191 chars (CWB-72): wrap anywhere, clamp to 3 lines. */}
          <h3 title={room.name} className="line-clamp-3 text-h3 font-normal wrap-anywhere">
            {room.name}
          </h3>
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface-elevated px-2.5 py-1 font-mono text-[11.5px] text-foreground tabular-nums">
              <Users aria-hidden="true" className="size-3.5" strokeWidth={1.75} />
              {`${room.capacity} người`}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-3">
          <span className="font-mono text-base font-medium text-foreground tabular-nums">
            {formatVnd(room.pricePerHour)}
          </span>
          <Link
            to={`/rooms/${room.id}`}
            state={{ from: '/' }}
            aria-label={`Xem chi tiết ${room.name}`}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-border bg-surface-elevated px-3.5 text-xs font-medium text-foreground transition-colors duration-150 after:absolute after:inset-0 after:rounded-[24px] after:content-[''] group-hover:border-outline-bright"
          >
            Xem chi tiết
            <ArrowRight
              aria-hidden="true"
              className="size-3.5 transition-transform duration-200 ease-editorial group-focus-within:translate-x-0.5 group-hover:translate-x-0.5"
            />
          </Link>
        </div>
      </div>
    </article>
  );
}

function FeaturedSkeleton() {
  return (
    <div role="status" className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
      <span className="sr-only">Đang tải không gian…</span>
      {[0, 1, 2].map((key) => (
        <div key={key} aria-hidden="true" className="bento-card grid gap-4 p-5">
          <div className="aspect-[4/3] rounded-[16px] bg-muted" />
          <div className="h-6 w-2/3 rounded-sm bg-muted" />
          <div className="h-4 w-1/3 rounded-sm bg-muted" />
        </div>
      ))}
    </div>
  );
}
