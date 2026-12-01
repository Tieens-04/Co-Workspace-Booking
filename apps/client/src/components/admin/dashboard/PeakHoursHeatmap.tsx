import React, { useEffect, useRef, useState } from 'react';
import { DashboardPeakHours } from '@/types/admin-dashboard';
import { cn } from '@/lib/utils';

interface PeakHoursHeatmapProps {
  peakHours: DashboardPeakHours;
}

const DAY_LABELS: Record<number, string> = {
  1: 'Thứ 2',
  2: 'Thứ 3',
  3: 'Thứ 4',
  4: 'Thứ 5',
  5: 'Thứ 6',
  6: 'Thứ 7',
  7: 'CN',
};

const getIntensityClass = (count: number, maxCount: number): string => {
  if (count <= 0 || maxCount <= 0) return 'bg-muted/50 text-transparent';
  const ratio = count / maxCount;
  if (ratio <= 0.25) return 'bg-primary/20 text-foreground';
  if (ratio <= 0.5) return 'bg-primary/45 text-foreground';
  if (ratio <= 0.75) return 'bg-primary/70 text-primary-foreground';
  return 'bg-primary text-primary-foreground';
};

export const PeakHoursHeatmap: React.FC<PeakHoursHeatmapProps> = ({ peakHours }) => {
  const [selectedPos, setSelectedPos] = useState<{ dayIdx: number; slotIdx: number } | null>(null);
  const [focusedPos, setFocusedPos] = useState<{ dayIdx: number; slotIdx: number }>({
    dayIdx: 0,
    slotIdx: 0,
  });
  const cellRefs = useRef<Array<Array<HTMLButtonElement | null>>>([]);

  useEffect(() => {
    setSelectedPos(null);
  }, [peakHours]);

  const dayCount = peakHours.days.length;
  const slotCount = peakHours.slots.length;
  const activeFocusDayIdx = dayCount > 0 ? Math.min(focusedPos.dayIdx, dayCount - 1) : 0;
  const activeFocusSlotIdx = slotCount > 0 ? Math.min(focusedPos.slotIdx, slotCount - 1) : 0;

  const selectedDetail = (() => {
    if (!selectedPos) return null;
    const day = peakHours.days[selectedPos.dayIdx];
    const slot = peakHours.slots[selectedPos.slotIdx];
    if (day === undefined || slot === undefined) return null;
    return {
      dayLabel: DAY_LABELS[day] ?? `T${day + 1}`,
      slot,
      count: peakHours.matrix[selectedPos.dayIdx]?.[selectedPos.slotIdx] ?? 0,
    };
  })();

  const handleCellKeyDown = (
    e: React.KeyboardEvent<HTMLButtonElement>,
    dayIdx: number,
    slotIdx: number,
  ) => {
    if (dayCount === 0 || slotCount === 0) return;
    let nextDay = dayIdx;
    let nextSlot = slotIdx;

    switch (e.key) {
      case 'ArrowRight':
        nextSlot = Math.min(slotCount - 1, slotIdx + 1);
        break;
      case 'ArrowLeft':
        nextSlot = Math.max(0, slotIdx - 1);
        break;
      case 'ArrowDown':
        nextDay = Math.min(dayCount - 1, dayIdx + 1);
        break;
      case 'ArrowUp':
        nextDay = Math.max(0, dayIdx - 1);
        break;
      case 'Home':
        nextSlot = 0;
        break;
      case 'End':
        nextSlot = slotCount - 1;
        break;
      default:
        return;
    }

    e.preventDefault();
    if (nextDay === dayIdx && nextSlot === slotIdx) return;
    setFocusedPos({ dayIdx: nextDay, slotIdx: nextSlot });
    setSelectedPos({ dayIdx: nextDay, slotIdx: nextSlot });
    cellRefs.current[nextDay]?.[nextSlot]?.focus();
  };

  return (
    <article
      className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3 rounded-xl border bg-card p-4"
      data-testid="peak-hours-heatmap"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold">Heatmap giờ cao điểm (07:00 – 22:00 giờ VN)</h3>
          <p
            className="text-xs text-muted-foreground"
            aria-live="polite"
            data-testid="peak-hours-detail"
          >
            {selectedDetail
              ? `${selectedDetail.dayLabel} · Khung ${selectedDetail.slot}: ${selectedDetail.count} lượt đặt (CONFIRMED / COMPLETED)`
              : 'Đếm số lượt đặt CONFIRMED và COMPLETED theo thứ và khung 30 phút.'}
          </p>
        </div>

        <div className="flex items-center gap-1.5 text-xs text-muted-foreground" aria-hidden="true">
          <span>Ít</span>
          <span className="size-3 rounded-xs bg-muted/50 border" />
          <span className="size-3 rounded-xs bg-primary/20" />
          <span className="size-3 rounded-xs bg-primary/45" />
          <span className="size-3 rounded-xs bg-primary/70" />
          <span className="size-3 rounded-xs bg-primary" />
          <span>Nhiều</span>
        </div>
      </div>

      <div className="min-w-0 overflow-x-auto pb-1">
        <div
          role="grid"
          aria-label="Ma trận giờ cao điểm theo thứ và khung 30 phút"
          className="grid min-w-[660px] gap-1"
        >
          <div
            role="row"
            className="grid grid-cols-[52px_repeat(30,minmax(0,1fr))] items-center gap-0.5 text-[10px] text-muted-foreground tabular-nums"
          >
            <span role="columnheader" aria-label="Thứ" />
            {peakHours.slots.map((slot, idx) => (
              <span
                key={`hdr-${slot}`}
                role="columnheader"
                aria-label={slot}
                className="text-center"
              >
                {idx % 2 === 0 ? slot.slice(0, 2) : ''}
              </span>
            ))}
          </div>

          {peakHours.days.map((day, dayIdx) => {
            const dayLabel = DAY_LABELS[day] ?? `T${day + 1}`;
            const row = peakHours.matrix[dayIdx] ?? [];
            return (
              <div
                key={`row-${day}`}
                role="row"
                className="grid grid-cols-[52px_repeat(30,minmax(0,1fr))] items-center gap-0.5"
              >
                <span role="rowheader" className="text-xs font-medium text-muted-foreground">
                  {dayLabel}
                </span>
                {peakHours.slots.map((slot, slotIdx) => {
                  const count = row[slotIdx] ?? 0;
                  const isFocusable =
                    dayIdx === activeFocusDayIdx && slotIdx === activeFocusSlotIdx;
                  return (
                    <div key={`cell-${day}-${slot}`} role="gridcell">
                      <button
                        ref={(el) => {
                          if (!cellRefs.current[dayIdx]) cellRefs.current[dayIdx] = [];
                          cellRefs.current[dayIdx][slotIdx] = el;
                        }}
                        type="button"
                        tabIndex={isFocusable ? 0 : -1}
                        aria-label={`${dayLabel} ${slot}: ${count} lượt đặt`}
                        onMouseEnter={() => setSelectedPos({ dayIdx, slotIdx })}
                        onFocus={() => {
                          setFocusedPos({ dayIdx, slotIdx });
                          setSelectedPos({ dayIdx, slotIdx });
                        }}
                        onClick={() => {
                          setFocusedPos({ dayIdx, slotIdx });
                          setSelectedPos({ dayIdx, slotIdx });
                        }}
                        onKeyDown={(e) => handleCellKeyDown(e, dayIdx, slotIdx)}
                        className={cn(
                          'h-5 w-full rounded-[3px] text-[10px] font-medium tabular-nums transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                          getIntensityClass(count, peakHours.maxCount),
                        )}
                      >
                        {count > 0 ? count : ''}
                      </button>
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>

      <div className="sr-only">
        <table data-testid="peak-hours-sr-table">
          <caption>Bảng tóm tắt giờ cao điểm theo thứ và khung giờ</caption>
          <thead>
            <tr>
              <th scope="col">Thứ</th>
              {peakHours.slots.map((slot) => (
                <th key={`sr-hdr-${slot}`} scope="col">
                  {slot}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {peakHours.days.map((day, dayIdx) => (
              <tr key={`sr-row-${day}`}>
                <th scope="row">{DAY_LABELS[day] ?? `T${day + 1}`}</th>
                {peakHours.slots.map((slot, slotIdx) => (
                  <td key={`sr-cell-${day}-${slot}`}>{peakHours.matrix[dayIdx]?.[slotIdx] ?? 0}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </article>
  );
};
