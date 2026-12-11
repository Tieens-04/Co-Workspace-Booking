import { cn } from '@/lib/utils';
import { StatusBadge } from '@/components/common/StatusBadge';
import { TerminalCursor } from '@/components/motion/ScrollReveal';
import { CopyCodeButton } from './CopyCodeButton';

interface TerminalReceiptCardProps {
  bookingCode: string;
  bookingStatus: string;
  paymentStatus: string;
  subtitle?: string;
  codeTestId?: string;
  codeInnerTestId?: string;
  statusTestId?: string;
  paymentTestId?: string;
  className?: string;
}

/**
 * Pure black terminal receipt anchor (Figma TerminalReceiptCard `5:68`)
 * displaying CS-YYYYMMDD-XXXX code, HOLD cursor, copy control, and semantic badges.
 */
export function TerminalReceiptCard({
  bookingCode,
  bookingStatus,
  paymentStatus,
  subtitle,
  codeTestId,
  codeInnerTestId,
  statusTestId,
  paymentTestId,
  className,
}: TerminalReceiptCardProps) {
  return (
    <section
      aria-label="Mã đặt phòng"
      className={cn(
        'terminal-card grid gap-4 p-5 sm:p-6 animate-[cospace-terminal-row-in_360ms_var(--ease-editorial)_both]',
        className,
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-mono text-[0.71875rem] tracking-[0.04em] text-glass-bloom uppercase">
          MÃ ĐẶT PHÒNG · RECEIPT
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge kind="booking" status={bookingStatus} data-testid={statusTestId} />
          <StatusBadge kind="payment" status={paymentStatus} data-testid={paymentTestId} />
        </div>
      </div>

      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="grid min-w-0 gap-1.5">
          <div className="flex items-center gap-2">
            <p
              className="font-mono text-[1.5rem] leading-[1.2] font-normal tracking-[0.08em] break-all text-white tabular-nums sm:text-[1.75rem]"
              data-testid={codeTestId}
              data-booking-code={bookingCode}
            >
              <strong className="font-normal" data-testid={codeInnerTestId}>
                {bookingCode}
              </strong>
            </p>
            <TerminalCursor className="bg-glass-bloom" />
          </div>
          {subtitle && (
            <p className="font-mono text-[0.71875rem] tracking-[0.04em] text-white/70 uppercase tabular-nums">
              {subtitle}
            </p>
          )}
        </div>

        <CopyCodeButton
          code={bookingCode}
          tone="terminal"
          className="justify-self-start sm:shrink-0"
        />
      </div>
    </section>
  );
}
