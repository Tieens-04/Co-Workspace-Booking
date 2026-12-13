import { Skeleton } from '@/components/ui/skeleton';

const SKELETON_COUNT = 6;

/** Placeholder grid shown during the first room fetch; mirrors RoomBentoCard proportions. */
export function RoomGridSkeleton() {
  return (
    <div
      className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3"
      aria-busy="true"
      aria-label="Đang nạp danh sách phòng"
    >
      {Array.from({ length: SKELETON_COUNT }, (_, index) => (
        <div
          key={index}
          data-testid="room-card-skeleton"
          className="bento-card grid content-start gap-4 p-5"
        >
          <Skeleton className="aspect-[4/3] w-full rounded-[16px]" />
          <div className="grid gap-3">
            <Skeleton className="h-6 w-2/3" />
            <div className="flex gap-2">
              <Skeleton className="h-6 w-20 rounded-full" />
              <Skeleton className="h-6 w-24 rounded-full" />
            </div>
            <div className="mt-1 flex items-center justify-between border-t border-border/70 pt-3">
              <Skeleton className="h-5 w-28" />
              <Skeleton className="h-9 w-24 rounded-full" />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
