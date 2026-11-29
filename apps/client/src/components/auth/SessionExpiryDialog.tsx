import { useRef } from 'react';
import { CircleAlert, Clock, Loader2 } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

export interface SessionExpiryDialogProps {
  open: boolean;
  remainingSeconds: number;
  canExtend: boolean;
  isExtending: boolean;
  error: string | null;
  onExtend: () => void;
  onDismiss: () => void;
  onRelogin: () => void;
}

function formatCountdown(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const minutes = Math.floor(clamped / 60);
  const seconds = clamped % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

/**
 * Keyboard-accessible warning shown ~5 minutes before JWT expiry. Restores focus to the active
 * form control when dismissed; omits logout when extendable and offers re-login once max-capped.
 */
export function SessionExpiryDialog({
  open,
  remainingSeconds,
  canExtend,
  isExtending,
  error,
  onExtend,
  onDismiss,
  onRelogin,
}: SessionExpiryDialogProps) {
  const primaryButtonRef = useRef<HTMLButtonElement | null>(null);
  const countdown = formatCountdown(remainingSeconds);
  const blockWhileExtending = (event: Event) => {
    if (isExtending) event.preventDefault();
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !isExtending) onDismiss();
      }}
    >
      <DialogContent
        data-testid="session-expiry-dialog"
        showCloseButton={false}
        className="sm:max-w-[440px]"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          if (primaryButtonRef.current && !primaryButtonRef.current.disabled) {
            primaryButtonRef.current.focus();
          }
        }}
        onEscapeKeyDown={blockWhileExtending}
        onInteractOutside={blockWhileExtending}
      >
        <DialogHeader className="text-left sm:text-left">
          <div className="mb-1 inline-flex size-10 items-center justify-center rounded-lg bg-muted text-primary">
            <Clock aria-hidden="true" className="size-5" />
          </div>
          <DialogTitle>
            {canExtend ? 'Phiên đăng nhập sắp hết hạn' : 'Phiên làm việc sắp đạt giới hạn tối đa'}
          </DialogTitle>
          <DialogDescription>
            {canExtend ? (
              <>
                Phiên làm việc của bạn sẽ hết hạn sau{' '}
                <strong
                  className="font-semibold text-foreground tabular-nums"
                  data-testid="session-expiry-countdown"
                >
                  {countdown}
                </strong>
                . Chọn &ldquo;Tiếp tục phiên&rdquo; để gia hạn và giữ nguyên thao tác đang thực
                hiện.
              </>
            ) : (
              <>
                Phiên đăng nhập của bạn đã gần chạm thời gian tối đa và sẽ kết thúc sau{' '}
                <strong
                  className="font-semibold text-foreground tabular-nums"
                  data-testid="session-expiry-countdown"
                >
                  {countdown}
                </strong>
                . Vui lòng hoàn tất thao tác đang dở hoặc đăng nhập lại để bắt đầu phiên mới.
              </>
            )}
          </DialogDescription>
        </DialogHeader>

        {error && (
          <Alert variant="destructive" data-testid="session-extend-error">
            <CircleAlert aria-hidden="true" />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        <DialogFooter>
          {canExtend ? (
            <>
              <Button
                type="button"
                variant="outline"
                onClick={onDismiss}
                disabled={isExtending}
                data-testid="session-dismiss-btn"
              >
                Để sau
              </Button>
              <Button
                ref={primaryButtonRef}
                type="button"
                onClick={onExtend}
                disabled={isExtending}
                data-testid="session-extend-btn"
              >
                {isExtending && <Loader2 aria-hidden="true" className="animate-spin" />}
                {isExtending ? 'Đang gia hạn...' : 'Tiếp tục phiên'}
              </Button>
            </>
          ) : (
            <>
              <Button
                type="button"
                variant="outline"
                onClick={onRelogin}
                data-testid="session-relogin-btn"
              >
                Đăng nhập lại ngay
              </Button>
              <Button
                ref={primaryButtonRef}
                type="button"
                onClick={onDismiss}
                data-testid="session-max-ack-btn"
              >
                Đã hiểu
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
