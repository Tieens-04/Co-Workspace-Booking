import { Link } from 'react-router-dom';
import { cn } from '@/lib/utils';

interface BrandMarkProps {
  to?: string;
  className?: string;
  onNavigate?: () => void;
  /** Hide the "Working" eyebrow where horizontal space is tight. */
  compact?: boolean;
}

/** Pure-black capsule brand mark pill (Figma Brand Mark Pill) with optional "Working" mono tag. */
export function BrandMark({ to = '/', className, onNavigate, compact = false }: BrandMarkProps) {
  return (
    <Link
      to={to}
      onClick={onNavigate}
      aria-label="Trang chủ Co-Space"
      className={cn(
        'inline-flex min-h-11 items-center gap-2.5 rounded-full whitespace-nowrap text-foreground no-underline transition-opacity duration-150 hover:opacity-90',
        className,
      )}
    >
      <span className="inline-flex items-center rounded-full bg-terminal px-4 py-2 font-mono text-[0.71875rem] leading-none font-medium tracking-[0.04em] text-white uppercase">
        Co-Space
      </span>
      {!compact && (
        <span className="hidden font-mono text-[0.65625rem] font-normal tracking-[0.08em] text-muted-foreground uppercase sm:inline">
          Working
        </span>
      )}
    </Link>
  );
}
