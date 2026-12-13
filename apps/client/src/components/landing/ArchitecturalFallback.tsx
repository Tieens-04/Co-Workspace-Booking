import { cn } from '@/lib/utils';

interface ArchitecturalFallbackProps {
  className?: string;
  /** Kept for caller compatibility across light/surface sections. */
  tone?: 'paper' | 'ink';
}

/**
 * Stand-in for a missing room photo: an architectural grid drawn with matte tokens.
 * Fills its (fixed-ratio) parent, so loading, missing and failed images never shift layout.
 */
export function ArchitecturalFallback({ className, tone = 'paper' }: ArchitecturalFallbackProps) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        'absolute inset-0 flex items-end justify-between p-5',
        tone === 'ink' ? 'bg-surface-elevated' : 'bg-muted/70',
        '[background-image:linear-gradient(135deg,transparent_calc(50%-0.5px),var(--border)_calc(50%-0.5px),var(--border)_calc(50%+0.5px),transparent_calc(50%+0.5px)),repeating-linear-gradient(90deg,var(--border)_0_1px,transparent_1px_72px),repeating-linear-gradient(0deg,var(--border)_0_1px,transparent_1px_72px)]',
        className,
      )}
    >
      <span className="rounded-full border border-border bg-surface-elevated px-2.5 py-1 font-mono text-[11px] tracking-[0.14em] text-muted-foreground uppercase">
        Co-Space
      </span>
    </div>
  );
}
