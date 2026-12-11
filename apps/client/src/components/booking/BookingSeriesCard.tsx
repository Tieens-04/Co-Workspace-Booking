import React from 'react';
import { Link } from 'react-router-dom';
import { CalendarRange, Download, Loader2, Repeat } from 'lucide-react';
import { BookingSeriesDetail } from '../../types/booking';
import { AdminBookingSeriesDetail } from '../../types/admin-booking';
import { formatCurrency } from '../../utils/format';
import { formatVnDate, formatVnTime } from '../../utils/bookingTime';
import { findFirstEligibleSeriesRescheduleAnchor } from '../../utils/bookingSeries';
import { StatusBadge, ToneBadge } from '../common/StatusBadge';
import { Button } from '@/components/ui/button';

type SeriesDetailTarget = BookingSeriesDetail | AdminBookingSeriesDetail;

interface BookingSeriesCardProps {
  mode: 'customer' | 'admin';
  series: SeriesDetailTarget;
  currentBookingId?: string;
  isDownloadingIcs?: boolean;
  isCancelling?: boolean;
  onDownloadIcs: () => void;
  onRescheduleSeries?: () => void;
  onCancelSeries?: () => void;
}

function formatSessionDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const [y, m, d] = formatVnDate(date).split('-');
  return `${d}/${m}/${y}`;
}

export const BookingSeriesCard: React.FC<BookingSeriesCardProps> = ({
  mode,
  series,
  currentBookingId,
  isDownloadingIcs = false,
  isCancelling = false,
  onDownloadIcs,
  onRescheduleSeries,
  onCancelSeries,
}) => {
  const cadenceLabel = series.intervalWeeks === 2 ? 'Mỗi 2 tuần' : 'Hằng tuần';
  const hasConfirmed = series.summary.confirmedCount > 0;
  const hasReschedulableSession =
    findFirstEligibleSeriesRescheduleAnchor(series.bookings, mode) !== null;

  return (
    <section
      className="bento-card grid gap-4 p-5 text-card-foreground sm:p-6"
      aria-labelledby="booking-series-card-heading"
      data-testid="booking-series-card"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
        <div className="grid gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2
              id="booking-series-card-heading"
              className="flex items-center gap-2 text-h3 font-normal"
            >
              <Repeat aria-hidden="true" className="size-4 text-primary" />
              Chuỗi Lịch Định Kỳ
            </h2>
            <ToneBadge tone="confirmed" data-testid="series-cadence-badge">
              {cadenceLabel}
            </ToneBadge>
          </div>
          <p className="text-xs text-muted-foreground tabular-nums">
            Đã tạo {series.summary.totalCreated}/{series.requestedOccurrences} buổi · Đang xác nhận:{' '}
            <strong className="text-foreground">{series.summary.confirmedCount}</strong> · Đã thanh
            toán: <strong className="text-foreground">{series.summary.paidCount}</strong> · Tổng còn
            hiệu lực:{' '}
            <strong className="text-foreground">
              {formatCurrency(series.summary.totalAmount)}
            </strong>
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={!hasConfirmed || isDownloadingIcs}
          onClick={onDownloadIcs}
          data-testid="download-series-ics-btn"
        >
          {isDownloadingIcs ? (
            <Loader2 aria-hidden="true" className="size-4 animate-spin" />
          ) : (
            <Download aria-hidden="true" className="size-4" />
          )}
          Tải lịch chuỗi (.ics)
        </Button>
      </div>

      <ul className="grid list-none gap-2" data-testid="series-sessions-list">
        {series.bookings.map((session, idx) => {
          const isCurrent = session.id === currentBookingId;
          const index = session.seriesIndex ?? idx + 1;
          return (
            <li
              key={session.id}
              data-testid={`series-session-row-${session.id}`}
              className={`flex flex-wrap items-center justify-between gap-2 rounded-[16px] border px-3.5 py-3 text-sm ${
                isCurrent
                  ? 'border-primary/50 bg-primary/5'
                  : 'border-border bg-surface-elevated'
              }`}
            >
              <div className="grid min-w-0 gap-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono font-medium tabular-nums">
                    Buổi {index} · {session.bookingCode}
                  </span>
                  {isCurrent && (
                    <ToneBadge tone="neutral" data-testid="series-current-session-badge">
                      Đang xem
                    </ToneBadge>
                  )}
                </div>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {session.room.name} · {formatSessionDate(session.startTime)} ·{' '}
                  {formatVnTime(new Date(session.startTime))} –{' '}
                  {formatVnTime(new Date(session.endTime))}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-xs font-medium tabular-nums">
                  {formatCurrency(session.totalAmount)}
                </span>
                <StatusBadge kind="booking" status={session.status} />
                <StatusBadge kind="payment" status={session.paymentStatus} />
                {mode === 'customer' && !isCurrent && (
                  <Button asChild variant="ghost" size="xs">
                    <Link
                      to={`/bookings/${session.id}`}
                      data-testid={`series-session-link-${session.id}`}
                    >
                      Chi tiết
                    </Link>
                  </Button>
                )}
              </div>
            </li>
          );
        })}
      </ul>

      {hasConfirmed && (onRescheduleSeries || onCancelSeries) && (
        <div className="flex flex-wrap items-center gap-3 border-t pt-3">
          {onRescheduleSeries && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isCancelling || !hasReschedulableSession}
              onClick={onRescheduleSeries}
              data-testid="reschedule-series-btn"
            >
              <CalendarRange aria-hidden="true" className="size-4" />
              Đổi lịch chuỗi
            </Button>
          )}
          {onCancelSeries && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="border-destructive/50 text-destructive hover:border-destructive"
              disabled={isCancelling}
              onClick={onCancelSeries}
              data-testid="cancel-series-btn"
            >
              {isCancelling && <Loader2 aria-hidden="true" className="size-4 animate-spin" />}
              Hủy các buổi còn lại
            </Button>
          )}
        </div>
      )}
    </section>
  );
};
