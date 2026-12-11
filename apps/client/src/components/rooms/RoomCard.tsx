import { memo } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Users } from 'lucide-react';
import { StatusBadge } from '@/components/common/StatusBadge';
import { cn } from '@/lib/utils';
import type { RoomListItem } from '../../types/room';
import { formatVnd } from '../../utils/format';
import { AmenityIcon } from './AmenityIcon';
import { ROOM_PLACEHOLDER_IMAGE } from './roomPlaceholder';

const VISIBLE_AMENITIES = 3;

interface RoomCardProps {
  room: RoomListItem;
  /** Where the detail page's back link should return to (current list URL). */
  from: string;
  imageFailed: boolean;
  onImageError: (roomId: string) => void;
}

/**
 * Matte Bento room card: 4:3 framed photo, light-weight room title, mono capacity + amenity
 * capsules, tabular VND rate, and a full-card accessible link to `/rooms/:id`.
 */
export const RoomCard = memo(function RoomCard({
  room,
  from,
  imageFailed,
  onImageError,
}: RoomCardProps) {
  const isMaintenance = room.status === 'MAINTENANCE';
  const imgSrc = imageFailed ? ROOM_PLACEHOLDER_IMAGE : room.coverImage || ROOM_PLACEHOLDER_IMAGE;
  const visibleAmenities = room.amenities.slice(0, VISIBLE_AMENITIES);
  const hiddenAmenityCount = room.amenities.length - visibleAmenities.length;

  return (
    <article
      data-status={room.status}
      className="bento-card list-virtual-row group relative flex h-full flex-col gap-4 p-5 transition-[border-color,box-shadow,transform] duration-200 ease-editorial focus-within:border-ring hover:-translate-y-0.5 hover:border-outline-bright motion-reduce:transform-none"
    >
      <div className="relative aspect-[4/3] overflow-hidden rounded-[16px] border border-border bg-background">
        <img
          src={imgSrc}
          alt={room.name}
          onError={() => onImageError(room.id)}
          loading="lazy"
          decoding="async"
          className={cn(
            'size-full object-cover transition-transform duration-[400ms] ease-editorial motion-safe:group-focus-within:scale-[1.03] motion-safe:group-hover:scale-[1.03]',
            isMaintenance && 'opacity-70 grayscale',
          )}
        />
        {isMaintenance && (
          <StatusBadge kind="room" status={room.status} className="absolute top-3 left-3" />
        )}
      </div>

      <div className="flex flex-1 flex-col justify-between gap-4">
        <div className="grid gap-3">
          {/* Free-text names up to 191 chars (CWB-72): wrap anywhere, clamp to 3 lines. */}
          <h3 title={room.name} className="line-clamp-3 text-h3 font-normal wrap-anywhere">
            {room.name}
          </h3>

          <ul
            className="flex flex-wrap content-start gap-1.5 text-xs text-muted-foreground"
            aria-label="Tiện ích phòng"
          >
            <li className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface-elevated px-2.5 py-1 font-mono text-[11.5px] text-foreground tabular-nums">
              <Users aria-hidden="true" className="size-3.5" strokeWidth={1.75} />
              {`${room.capacity} người`}
            </li>
            {visibleAmenities.map((amenity) => (
              <li
                key={amenity.id}
                className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface-elevated px-2.5 py-1 font-mono text-[11.5px] text-muted-foreground"
              >
                <AmenityIcon icon={amenity.icon} className="size-3.5" />
                {amenity.name}
              </li>
            ))}
            {hiddenAmenityCount > 0 && (
              <li className="inline-flex items-center rounded-full border border-border bg-surface-elevated px-2.5 py-1 font-mono text-[11.5px] tabular-nums">
                +{hiddenAmenityCount}
              </li>
            )}
          </ul>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-t border-border/70 pt-3">
          <span className="font-mono text-base font-medium text-foreground tabular-nums">
            {formatVnd(room.pricePerHour)}
          </span>
          <Link
            to={`/rooms/${room.id}`}
            state={{ from }}
            aria-label={`Xem chi tiết ${room.name}`}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-border bg-surface-elevated px-3.5 text-xs font-medium text-foreground no-underline transition-colors duration-150 after:absolute after:inset-0 after:rounded-[24px] after:content-[''] group-hover:border-outline-bright"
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
});
