import type * as React from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';

interface NativeSelectProps extends React.ComponentProps<'select'> {
  wrapperClassName?: string;
}

/**
 * Styled native <select>. Kept native (not Radix Select) so keyboard, mobile pickers
 * and `userEvent.selectOptions` keep working.
 */
export function NativeSelect({
  className,
  wrapperClassName,
  children,
  ...props
}: NativeSelectProps) {
  return (
    <div className={cn('relative min-w-0', wrapperClassName)}>
      <select
        className={cn(
          'h-11 w-full min-w-0 max-w-full truncate appearance-none rounded-[12px] border border-input bg-surface-elevated pr-9 pl-3.5 text-[0.9375rem] text-foreground transition-colors duration-150 outline-none hover:border-foreground focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary/30 focus-visible:ring-offset-1 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive',
          className,
        )}
        {...props}
      >
        {children}
      </select>
      <ChevronDown
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground"
      />
    </div>
  );
}

/** Styled native checkbox. */
export function Checkbox({ className, ...props }: Omit<React.ComponentProps<'input'>, 'type'>) {
  return (
    <input
      type="checkbox"
      className={cn(
        'size-4 shrink-0 cursor-pointer rounded-sm accent-primary disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
      {...props}
    />
  );
}
