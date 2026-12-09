import React from 'react';
import { BookingSeriesPreviewResult } from '../../types/booking';
import { formatCurrency } from '../../utils/format';
import { formatVnDate, formatVnTime } from '../../utils/bookingTime';
import { ToneBadge } from '../common/StatusBadge';
import { Notice } from './Notice';

interface SeriesPreviewTableProps {
  preview: BookingSeriesPreviewResult;
  skipConflicts: boolean;
  onSkipConflictsChange: (checked: boolean) => void;
  disabled?: boolean;
}

function formatPreviewDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const [y, m, d] = formatVnDate(date).split('-');
  return `${d}/${m}/${y}`;
}

export const SeriesPreviewTable: React.FC<SeriesPreviewTableProps> = ({
  preview,
  skipConflicts,
  onSkipConflictsChange,
  disabled = false,
}) => {
  const { summary, occurrences } = preview;
  const hasConflicts = summary.conflictCount > 0;

  return (
    <div className="grid gap-3" data-testid="series-preview-panel">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>
          Tần suất:{' '}
          <strong className="font-semibold text-foreground">
            {preview.intervalWeeks === 2 ? '2 tuần / lần' : 'Hằng tuần'}
          </strong>{' '}
          · Yêu cầu <strong className="text-foreground">{summary.totalRequested}</strong> buổi
        </span>
        <span className="tabular-nums">
          Khả dụng: <strong className="text-foreground">{summary.availableCount}</strong>/
          {summary.totalRequested} buổi · Tạm tính:{' '}
          <strong className="text-foreground">
            {formatCurrency(summary.estimatedTotalAmount)}
          </strong>
        </span>
      </div>

      {preview.hasOutOfHorizon && (
        <Notice tone="error" role="alert" data-testid="series-out-of-horizon-notice">
          Một hoặc nhiều buổi vượt quá giới hạn đặt trước {preview.maxAdvanceDays} ngày. Vui lòng
          giảm số buổi hoặc chọn ngày bắt đầu sớm hơn.
        </Notice>
      )}

      {!preview.hasOutOfHorizon && hasConflicts && !summary.canCreateSkipConflicts && (
        <Notice tone="error" role="alert" data-testid="series-insufficient-notice">
          Chỉ còn {summary.availableCount} buổi khả dụng (cần tối thiểu 2 buổi để tạo lịch định kỳ).
          Vui lòng đổi khung giờ hoặc giảm số buổi.
        </Notice>
      )}

      <ul
        className="grid max-h-60 list-none gap-1.5 overflow-y-auto rounded-lg border bg-background p-2.5"
        data-testid="series-preview-list"
      >
        {occurrences.map((occ) => {
          const isAvailable = occ.status === 'AVAILABLE';
          const statusLabel =
            occ.status === 'AVAILABLE'
              ? 'Khả dụng'
              : occ.status === 'ROOM_CLOSED'
                ? 'Đóng cửa'
                : occ.status === 'OUT_OF_HORIZON'
                  ? `Quá hạn ${preview.maxAdvanceDays}d`
                  : 'Trùng lịch';
          const tone =
            occ.status === 'AVAILABLE'
              ? 'confirmed'
              : occ.status === 'ROOM_CLOSED'
                ? 'maintenance'
                : 'cancelled';

          return (
            <li
              key={occ.seriesIndex}
              data-testid={`series-preview-row-${occ.seriesIndex}`}
              className="flex flex-wrap items-center justify-between gap-2 rounded-md border px-2.5 py-2 text-xs"
            >
              <div className="grid min-w-0 gap-0.5">
                <span className="font-medium text-foreground tabular-nums">
                  Buổi {occ.seriesIndex} · {formatPreviewDate(occ.startTime)} ·{' '}
                  {formatVnTime(new Date(occ.startTime))} – {formatVnTime(new Date(occ.endTime))}
                </span>
                {occ.reason && (
                  <span className="text-muted-foreground wrap-anywhere">{occ.reason}</span>
                )}
              </div>
              <div className="flex items-center gap-2">
                {isAvailable && occ.estimatedAmount && (
                  <span className="font-semibold tabular-nums">
                    {formatCurrency(occ.estimatedAmount)}
                  </span>
                )}
                <ToneBadge tone={tone} data-testid={`series-preview-status-${occ.seriesIndex}`}>
                  {statusLabel}
                </ToneBadge>
              </div>
            </li>
          );
        })}
      </ul>

      {!preview.hasOutOfHorizon && hasConflicts && summary.canCreateSkipConflicts && (
        <Notice tone="warning" data-testid="series-skip-conflicts-notice">
          <div className="grid gap-2">
            <p className="text-xs">
              Có <strong>{summary.conflictCount}</strong> buổi bị trùng hoặc đóng cửa. Mặc định hệ
              thống chỉ tạo khi toàn bộ các buổi đều trống.
            </p>
            <label className="flex cursor-pointer items-start gap-2 text-xs font-medium text-foreground">
              <input
                type="checkbox"
                checked={skipConflicts}
                onChange={(e) => onSkipConflictsChange(e.target.checked)}
                disabled={disabled}
                data-testid="series-skip-conflicts-checkbox"
                className="mt-0.5 size-4 rounded border-input accent-primary"
              />
              <span>
                Bỏ qua {summary.conflictCount} buổi xung đột và tạo{' '}
                <strong>{summary.availableCount}</strong> buổi hợp lệ còn lại
              </span>
            </label>
          </div>
        </Notice>
      )}
    </div>
  );
};
