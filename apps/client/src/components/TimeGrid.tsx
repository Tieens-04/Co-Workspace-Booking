import React, { useState, useEffect, useMemo, useRef } from 'react';
import { MapPin } from 'lucide-react';
import { cn } from '@/lib/utils';
import { RoomAvailabilitySlot } from '../types/room';
import {
  bookingHorizonMessage,
  DAY_MS,
  formatVnTime,
  MIN_LEAD_TIME_MS,
  checkRangeAvailability,
  isWithinOperatingHours,
  validateBookingSelection,
} from '../utils/bookingTime';
import { Notice } from './booking/Notice';

export interface TimeGridProps {
  slots: RoomAvailabilitySlot[];
  selectedStartTime?: string | null; // ISO UTC
  selectedEndTime?: string | null; // ISO UTC
  selectingStartTime?: string | null; // ISO UTC
  onSelectStart: (startIso: string) => void;
  onSelectRange: (startIso: string, endIso: string) => void;
  disabled?: boolean;
  now?: Date;
  /** CWB-75: slots starting after now + this many days are not bookable. */
  maxAdvanceDays?: number | null;
  /** CWB-98: admin reschedule bypasses 30m lead time (0 = allow any future slot). */
  minLeadTimeMs?: number;
}

type SlotState = 'available' | 'booked' | 'closed' | 'past' | 'selected';

const SLOT_STATE_CLASSES: Record<SlotState, string> = {
  available:
    'border-border bg-surface-elevated text-foreground hover:border-primary hover:bg-primary-soft/35 disabled:opacity-50',
  selected: 'border-[1.5px] border-primary bg-primary-soft text-primary-ink',
  booked: 'border-border bg-card bg-hatch text-booked-foreground line-through',
  closed:
    'border-status-warning-border bg-status-warning-bg text-status-warning line-through opacity-85',
  past: 'border-border bg-background/60 text-muted-foreground opacity-45',
};

const SWATCH_CLASSES: Record<SlotState, string> = {
  available: 'border-border bg-surface-elevated',
  selected: 'border-primary bg-primary-soft',
  booked: 'border-border bg-card bg-hatch',
  closed: 'border-status-warning-border bg-status-warning-bg',
  past: 'border-border bg-background/60 opacity-45',
};

const LEGEND_ITEMS: { state: SlotState; label: string }[] = [
  { state: 'available', label: 'Trống' },
  { state: 'booked', label: 'Đã đặt (không thể chọn)' },
  { state: 'closed', label: 'Đóng cửa / Nghỉ lễ' },
  { state: 'selected', label: 'Đang chọn / Đã chọn' },
  { state: 'past', label: 'Đã qua giờ' },
];

const isPastHorizon = (
  slotStartMs: number,
  refMs: number,
  maxAdvanceDays?: number | null,
): boolean => Boolean(maxAdvanceDays) && slotStartMs > refMs + maxAdvanceDays! * DAY_MS;

export const TimeGrid: React.FC<TimeGridProps> = ({
  slots: allSlots,
  selectedStartTime,
  selectedEndTime,
  selectingStartTime,
  onSelectStart,
  onSelectRange,
  disabled = false,
  now,
  maxAdvanceDays,
  minLeadTimeMs = MIN_LEAD_TIME_MS,
}) => {
  const isBeforeLeadTime = (slotStartMs: number, refMs: number) =>
    minLeadTimeMs > 0 ? slotStartMs - refMs < minLeadTimeMs : slotStartMs <= refMs;
  const slots = useMemo(
    () =>
      allSlots.filter((slot) =>
        isWithinOperatingHours(new Date(slot.startTime), new Date(slot.endTime)),
      ),
    [allSlots],
  );
  const [gridError, setGridError] = useState<string | null>(null);
  const [clockNow, setClockNow] = useState<Date>(() => now || new Date());
  const gridRef = useRef<HTMLDivElement>(null);
  const dayKey = slots[0]?.startTime ?? '';

  // When a day's slots load, scroll the grid (not the page) to the first slot that is not past,
  // so "today" opens at the bookable hours. Runs once per day, never against the user's scroll.
  useEffect(() => {
    const grid = gridRef.current;
    if (!grid || !dayKey) return;
    const firstOpen = grid.querySelector<HTMLElement>(
      '[data-slot-state]:not([data-slot-state="past"])',
    );
    if (!firstOpen) return;
    const offset =
      firstOpen.getBoundingClientRect().top - grid.getBoundingClientRect().top + grid.scrollTop;
    grid.scrollTop = Math.max(0, offset - 8);
  }, [dayKey]);

  // Update clockNow when now prop changes or when next slot expires lead time
  useEffect(() => {
    if (now) {
      setClockNow(now);
      return;
    }

    const currentMs = Date.now();
    let nextExpiryMs: number | null = null;
    for (const slot of slots) {
      const slotStartMs = new Date(slot.startTime).getTime();
      if (!isBeforeLeadTime(slotStartMs, currentMs)) {
        const expiryMs = slotStartMs - Math.max(0, minLeadTimeMs) + 50;
        if (nextExpiryMs === null || expiryMs < nextExpiryMs) {
          nextExpiryMs = expiryMs;
        }
      }
    }

    if (nextExpiryMs === null) return;
    const rawDelay = Math.max(50, nextExpiryMs - currentMs);
    // N1: Cap delay at 1 hour (3,600,000 ms) to prevent 32-bit integer overflow warning (2,147,483,647 ms)
    // and eliminate infinite 1ms render loops when viewing dates far in the future
    const MAX_TIMER_DELAY_MS = 60 * 60 * 1000;
    const delay = Math.min(rawDelay, MAX_TIMER_DELAY_MS);

    const timerId = setTimeout(() => {
      setClockNow(new Date());
    }, delay);

    return () => clearTimeout(timerId);
  }, [slots, clockNow, now, minLeadTimeMs]);

  const currentTime = now || clockNow;
  const currentMs = currentTime.getTime();

  // Convert selected start/end to timestamps for fast range checks
  const selStartMs = selectedStartTime ? new Date(selectedStartTime).getTime() : null;
  const selEndMs = selectedEndTime ? new Date(selectedEndTime).getTime() : null;
  const selectingStartMs = selectingStartTime ? new Date(selectingStartTime).getTime() : null;

  // Check if the loaded slots contain at least one contiguous available 1-hour range
  const hasValidOneHourRange = useMemo(() => {
    if (slots.length < 2) return false;
    for (let i = 0; i < slots.length - 1; i++) {
      const s1 = slots[i];
      const s2 = slots[i + 1];
      const s1StartMs = new Date(s1.startTime).getTime();
      // Start-based horizon: s1 must be within maxAdvanceDays, while s2 may extend past it.
      const isS1Valid =
        s1.status === 'AVAILABLE' &&
        !isBeforeLeadTime(s1StartMs, currentMs) &&
        !isPastHorizon(s1StartMs, currentMs, maxAdvanceDays);
      const isS2Valid = s2.status === 'AVAILABLE';
      if (isS1Valid && isS2Valid) {
        return true;
      }
    }
    return false;
  }, [slots, currentMs, minLeadTimeMs, maxAdvanceDays]);

  // Display-only counts for the summary line; selection rules stay in handleSlotClick.
  const slotCounts = useMemo(() => {
    let open = 0;
    let booked = 0;
    let closed = 0;
    let beyondHorizon = 0;
    for (const slot of slots) {
      if (slot.status === 'CLOSED') closed += 1;
      else if (slot.status === 'BOOKED') booked += 1;
      else {
        const slotStartMs = new Date(slot.startTime).getTime();
        if (!isBeforeLeadTime(slotStartMs, currentMs)) {
          if (isPastHorizon(slotStartMs, currentMs, maxAdvanceDays)) beyondHorizon += 1;
          else open += 1;
        }
      }
    }
    return { open, booked, closed, beyondHorizon };
  }, [slots, currentMs, minLeadTimeMs, maxAdvanceDays]);

  const handleSlotClick = (slot: RoomAvailabilitySlot) => {
    if (disabled) return;
    setGridError(null);

    if (slot.status === 'CLOSED') {
      setGridError(
        slot.reason ? `Khung giờ này đóng cửa: ${slot.reason}` : 'Khung giờ này đang đóng cửa.',
      );
      return;
    }

    const clickNow = now || new Date();
    const clickMs = clickNow.getTime();

    const slotStartMs = new Date(slot.startTime).getTime();
    const slotEndMs = new Date(slot.endTime).getTime();

    // Check if clicked slot is past or under lead time at moment of click
    if (isBeforeLeadTime(slotStartMs, clickMs)) {
      const minLeadMinutes = Math.ceil(minLeadTimeMs / 60_000);
      setGridError(
        minLeadTimeMs > 0
          ? `Khung giờ này đã quá thời gian đặt trước ít nhất ${minLeadMinutes} phút.`
          : 'Khung giờ này đã qua.',
      );
      return;
    }

    // If not currently selecting an end slot (or starting fresh)
    if (!selectingStartTime || !selectingStartMs) {
      if (isPastHorizon(slotStartMs, clickMs, maxAdvanceDays)) {
        setGridError(bookingHorizonMessage(maxAdvanceDays!));
        return;
      }
      onSelectStart(slot.startTime);
      return;
    }

    // If selecting an end slot, also verify selectingStartTime hasn't expired
    if (isBeforeLeadTime(selectingStartMs, clickMs)) {
      const minLeadMinutes = Math.ceil(minLeadTimeMs / 60_000);
      setGridError(
        minLeadTimeMs > 0
          ? `Khung giờ bắt đầu đã quá thời gian đặt trước ít nhất ${minLeadMinutes} phút. Vui lòng chọn lại.`
          : 'Khung giờ bắt đầu đã qua. Vui lòng chọn lại.',
      );
      onSelectStart('');
      return;
    }

    // If clicked slot is before the current selectingStart, reset start to this slot
    if (slotStartMs < selectingStartMs) {
      onSelectStart(slot.startTime);
      return;
    }

    // If clicked the same slot as selectingStart (duration only 30 mins)
    if (slotStartMs === selectingStartMs) {
      setGridError(
        'Thời lượng đặt phòng tối thiểu là 1 giờ. Vui lòng chọn ô kết thúc sau ô bắt đầu ít nhất 1 giờ.',
      );
      return;
    }

    // Clicked slot is after start -> candidate range is [selectingStart, slot.endTime)
    const durationMinutes = (slotEndMs - selectingStartMs) / (60 * 1000);

    if (durationMinutes < 60) {
      setGridError(
        'Thời lượng đặt phòng tối thiểu là 1 giờ. Vui lòng chọn ô kết thúc sau ô bắt đầu ít nhất 1 giờ.',
      );
      return;
    }

    if (durationMinutes > 480) {
      setGridError('Thời lượng đặt phòng tối đa là 8 giờ.');
      return;
    }

    const validation = validateBookingSelection(
      new Date(selectingStartMs),
      new Date(slotEndMs),
      clickNow,
      undefined,
      undefined,
      minLeadTimeMs,
    );
    if (!validation.isValid) {
      setGridError(validation.errors.startTime || validation.errors.endTime || null);
      return;
    }

    // Check if range goes through any BOOKED slots
    const rangeCheck = checkRangeAvailability(
      new Date(selectingStartMs),
      new Date(slotEndMs),
      slots,
    );

    if (!rangeCheck.isAvailable) {
      if (rangeCheck.reason === 'CLOSED_SLOT') {
        setGridError(
          `Khoảng thời gian đã chọn đi qua khung giờ đóng cửa (${rangeCheck.conflictingSlot?.reason || 'Đóng cửa'}). Vui lòng chọn khoảng giờ khác.`,
        );
        return;
      }
      setGridError(
        'Khoảng thời gian đã chọn đi qua khung giờ đã có người đặt. Vui lòng chọn khoảng giờ liên tục không có slot bận.',
      );
      return;
    }

    // Valid range selected!
    onSelectRange(selectingStartTime, slot.endTime);
  };

  return (
    <section className="grid gap-3" aria-label="Lịch trống theo khung giờ">
      <p className="text-xs text-muted-foreground">
        Giờ hoạt động: 07:00–22:00 (giờ Việt Nam), đặt trong cùng ngày.
      </p>
      {slots.length > 0 && (
        <p className="text-sm text-muted-foreground" data-testid="time-grid-summary">
          <strong className="font-semibold text-foreground tabular-nums">{slotCounts.open}</strong>{' '}
          khung 30 phút còn đặt được
          {slotCounts.booked > 0 && (
            <>
              {' · '}
              <span className="tabular-nums">{slotCounts.booked}</span> khung đã có người đặt
            </>
          )}
          {slotCounts.closed > 0 && (
            <>
              {' · '}
              <span className="tabular-nums">{slotCounts.closed}</span> khung đóng cửa
            </>
          )}
        </p>
      )}

      <div
        className="flex flex-wrap gap-x-4 gap-y-2 text-xs text-muted-foreground"
        role="group"
        aria-label="Chú thích trạng thái"
      >
        {LEGEND_ITEMS.map((item) => (
          <div key={item.state} className="inline-flex items-center gap-2">
            <span
              className={cn(
                'inline-block size-3 rounded-full border',
                SWATCH_CLASSES[item.state],
              )}
              aria-hidden="true"
            />
            <span>{item.label}</span>
          </div>
        ))}
      </div>

      {slots.length > 0 && !hasValidOneHourRange && (
        <Notice tone="warning" role="status" data-testid="time-grid-no-valid-range">
          {Boolean(maxAdvanceDays) && slotCounts.open === 0 && slotCounts.beyondHorizon > 0
            ? `${bookingHorizonMessage(maxAdvanceDays!)}. Vui lòng chọn ngày khác.`
            : 'Ngày này hiện không còn khoảng giờ trống tối thiểu 1 giờ. Vui lòng chọn ngày khác.'}
        </Notice>
      )}

      {selectingStartTime && (
        <Notice
          tone="info"
          icon={MapPin}
          role="status"
          data-testid="time-grid-selecting-hint"
          className="animate-rise"
        >
          Đang chọn từ{' '}
          <strong className="font-semibold tabular-nums">
            {formatVnTime(new Date(selectingStartTime))}
          </strong>
          . Vui lòng click chọn ô kết thúc (tối thiểu 1 giờ, tối đa 8 giờ).
        </Notice>
      )}

      {gridError && (
        <Notice tone="error" role="alert" data-testid="time-grid-error">
          {gridError}
        </Notice>
      )}

      <div
        ref={gridRef}
        className="grid max-h-[22rem] grid-cols-[repeat(auto-fill,minmax(5.25rem,1fr))] gap-2 overflow-y-auto rounded-[20px] border border-outline-tint bg-card p-3 [scrollbar-width:thin]"
        role="group"
        aria-label="Danh sách khung giờ 07:00 - 22:00"
      >
        {slots.map((slot, idx) => {
          const slotStartMs = new Date(slot.startTime).getTime();
          const slotEndMs = new Date(slot.endTime).getTime();

          const isClosed = slot.status === 'CLOSED';
          const isBooked = slot.status === 'BOOKED';
          // Past or under lead time
          const isPast = isBeforeLeadTime(slotStartMs, currentMs);
          // A slot past the horizon cannot start a booking, but may still end one started earlier.
          const isBeyondHorizon =
            !selectingStartMs && isPastHorizon(slotStartMs, currentMs, maxAdvanceDays);

          // Selecting start slot
          const isSelecting = selectingStartMs === slotStartMs;

          // Range selection check [selStartMs, selEndMs)
          const isInSelectedRange =
            selStartMs !== null &&
            selEndMs !== null &&
            slotStartMs >= selStartMs &&
            slotEndMs <= selEndMs;

          const startTimeStr = formatVnTime(new Date(slot.startTime));
          const endTimeStr = formatVnTime(new Date(slot.endTime));
          const slotLabel = `${startTimeStr} - ${endTimeStr}`;

          let statusText = 'Trống';
          let slotState: SlotState = 'available';

          if (isClosed) {
            statusText = slot.reason ? `Đóng cửa (${slot.reason})` : 'Đóng cửa';
            slotState = 'closed';
          } else if (isBooked) {
            statusText = 'Đã đặt';
            slotState = 'booked';
          } else if (isPast) {
            statusText = 'Đã qua giờ';
            slotState = 'past';
          } else if (isBeyondHorizon) {
            statusText = 'Ngoài thời hạn đặt trước';
            slotState = 'past';
          } else if (isSelecting || isInSelectedRange) {
            statusText = isSelecting ? 'Đang chọn bắt đầu' : 'Đã chọn';
            slotState = 'selected';
          }

          const isBtnDisabled = disabled || isClosed || isBooked || isPast || isBeyondHorizon;
          // AC1 / F2: BOOKED or CLOSED slot must never be aria-pressed
          const isBtnPressed = !isClosed && !isBooked && (isSelecting || isInSelectedRange);

          return (
            <button
              key={slot.startTime}
              type="button"
              className={cn(
                'cospace-chip-pop flex h-11 items-center justify-center rounded-full border font-mono text-[0.8125rem] font-normal tabular-nums transition-[background-color,border-color,color,transform] duration-200 ease-editorial outline-none select-none focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background active:scale-[0.97] disabled:cursor-not-allowed disabled:active:scale-100',
                SLOT_STATE_CLASSES[slotState],
              )}
              style={{ animationDelay: `${Math.min(idx, 12) * 20}ms` }}
              disabled={isBtnDisabled}
              aria-pressed={isBtnPressed}
              aria-label={`${slotLabel}: ${statusText}`}
              data-slot-state={slotState}
              data-testid={`time-slot-${startTimeStr}`}
              onClick={() => handleSlotClick(slot)}
            >
              {startTimeStr}
            </button>
          );
        })}
      </div>
    </section>
  );
};
