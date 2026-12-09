import { RoomAvailabilitySlot } from '../types/room';

export const VIETNAM_TIMEZONE = 'Asia/Ho_Chi_Minh';
export const VIETNAM_OFFSET_HOURS = 7;
export const VIETNAM_OFFSET_MS = VIETNAM_OFFSET_HOURS * 60 * 60 * 1000;
export const SLOT_DURATION_MINUTES = 30;
export const SLOT_DURATION_MS = SLOT_DURATION_MINUTES * 60 * 1000;
export const MIN_DURATION_MINUTES = 60;
export const MAX_DURATION_MINUTES = 480;
export const MIN_LEAD_TIME_MS = 30 * 60 * 1000;
export const DAY_MS = 24 * 60 * 60 * 1000;
export const DEFAULT_MAX_ADVANCE_DAYS = 60;

/** Latest allowed start for a server horizon of `maxAdvanceDays` (CWB-75), mirroring the backend. */
export function getBookingHorizonEnd(maxAdvanceDays: number, now: Date = new Date()): Date {
  return new Date(now.getTime() + maxAdvanceDays * DAY_MS);
}

export function bookingHorizonMessage(maxAdvanceDays: number): string {
  return `Chỉ được đặt phòng trước tối đa ${maxAdvanceDays} ngày`;
}

export interface BookingTimeErrors {
  startTime?: string;
  endTime?: string;
  note?: string;
  general?: string;
}

export interface BookingValidationResult {
  isValid: boolean;
  errors: BookingTimeErrors;
  durationMinutes?: number;
}

export const OPENING_TIME = '07:00';
export const CLOSING_TIME = '22:00';

/** Includes opening and closing boundaries on one Vietnam calendar day. */
export function isWithinOperatingHours(startUtc: Date, endUtc: Date): boolean {
  return (
    Number.isFinite(startUtc.getTime()) &&
    Number.isFinite(endUtc.getTime()) &&
    endUtc > startUtc &&
    formatVnDate(startUtc) === formatVnDate(endUtc) &&
    formatVnTime(startUtc) >= OPENING_TIME &&
    formatVnTime(endUtc) <= CLOSING_TIME
  );
}

/**
 * Generates the 30 contiguous 30-minute operating-hour slots (07:00-22:00 Asia/Ho_Chi_Minh)
 * for a given YYYY-MM-DD date string, falling back safely to today in Vietnam if invalid.
 */
export function buildOperatingHourSlots(
  dateStr: string,
): Array<{ startTime: string; endTime: string }> {
  const dayStart =
    parseVnDateTimeLocalToUtc(`${dateStr}T00:00`) ??
    parseVnDateTimeLocalToUtc(`${getVietnamTodayString()}T00:00`);
  if (!dayStart) return [];

  const slots: Array<{ startTime: string; endTime: string }> = [];
  const slotsPerDay = DAY_MS / SLOT_DURATION_MS;
  for (let i = 0; i < slotsPerDay; i++) {
    const slotStart = new Date(dayStart.getTime() + i * SLOT_DURATION_MS);
    const slotEnd = new Date(slotStart.getTime() + SLOT_DURATION_MS);
    if (isWithinOperatingHours(slotStart, slotEnd)) {
      slots.push({
        startTime: slotStart.toISOString(),
        endTime: slotEnd.toISOString(),
      });
    }
  }
  return slots;
}

/**
 * Returns a string YYYY-MM-DD for the current date in Vietnam (+07:00).
 */
export function getVietnamTodayString(refDate = new Date()): string {
  const vnDate = new Date(refDate.getTime() + VIETNAM_OFFSET_MS);
  const y = vnDate.getUTCFullYear();
  const m = String(vnDate.getUTCMonth() + 1).padStart(2, '0');
  const d = String(vnDate.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Formats a UTC Date to Vietnam wall-clock date string YYYY-MM-DD.
 */
export function formatVnDate(utcDate: Date): string {
  const vnDate = new Date(utcDate.getTime() + VIETNAM_OFFSET_MS);
  const y = vnDate.getUTCFullYear();
  const m = String(vnDate.getUTCMonth() + 1).padStart(2, '0');
  const d = String(vnDate.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Formats a UTC Date to Vietnam wall-clock time string HH:mm.
 */
export function formatVnTime(utcDate: Date): string {
  const vnDate = new Date(utcDate.getTime() + VIETNAM_OFFSET_MS);
  const hh = String(vnDate.getUTCHours()).padStart(2, '0');
  const mm = String(vnDate.getUTCMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

/**
 * Formats a UTC Date to Vietnam wall-clock datetime-local string YYYY-MM-DDTHH:mm.
 */
export function formatVnDateTimeLocal(utcDate: Date): string {
  const vnDate = new Date(utcDate.getTime() + VIETNAM_OFFSET_MS);
  const y = vnDate.getUTCFullYear();
  const m = String(vnDate.getUTCMonth() + 1).padStart(2, '0');
  const d = String(vnDate.getUTCDate()).padStart(2, '0');
  const hh = String(vnDate.getUTCHours()).padStart(2, '0');
  const mm = String(vnDate.getUTCMinutes()).padStart(2, '0');
  return `${y}-${m}-${d}T${hh}:${mm}`;
}

/**
 * Parses a Vietnam wall-clock datetime-local string (YYYY-MM-DDTHH:mm, optionally with :ss or :ss.SSS)
 * to a UTC Date object. Returns null if invalid or impossible date (e.g. Feb 31).
 */
export function parseVnDateTimeLocalToUtc(val: string): Date | null {
  if (!val || typeof val !== 'string') return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?$/.exec(
    val.trim(),
  );
  if (!match) return null;
  const [, yStr, mStr, dStr, hStr, minStr, rawSec, rawMs] = match;
  const secStr = rawSec ?? '00';
  const msStr = (rawMs ?? '').padEnd(3, '0');
  const y = parseInt(yStr, 10);
  const m = parseInt(mStr, 10);
  const d = parseInt(dStr, 10);
  const h = parseInt(hStr, 10);
  const min = parseInt(minStr, 10);
  const sec = parseInt(secStr, 10);
  const ms = parseInt(msStr, 10);

  if (m < 1 || m > 12 || d < 1 || d > 31 || h < 0 || h > 23 || min < 0 || min > 59 || sec > 59) {
    return null;
  }

  // Explicit ISO with +07:00 offset ensures timezone independence across browsers/environments
  const isoString = `${yStr}-${mStr}-${dStr}T${hStr}:${minStr}:${secStr}.${msStr}+07:00`;
  const parsed = new Date(isoString);
  if (Number.isNaN(parsed.getTime())) return null;

  // Verify that date did not roll over (e.g. Feb 31 -> Mar 3)
  const vnCheck = new Date(parsed.getTime() + VIETNAM_OFFSET_MS);
  if (
    vnCheck.getUTCFullYear() !== y ||
    vnCheck.getUTCMonth() + 1 !== m ||
    vnCheck.getUTCDate() !== d ||
    vnCheck.getUTCHours() !== h ||
    vnCheck.getUTCMinutes() !== min ||
    vnCheck.getUTCSeconds() !== sec ||
    vnCheck.getUTCMilliseconds() !== ms
  ) {
    return null;
  }

  return parsed;
}

/**
 * Checks whether a YYYY-MM-DD string represents an actual Vietnam calendar date
 * (rejects non-existent dates such as 2027-02-31 or 2026-02-29).
 */
export function isValidVnCalendarDate(dateStr: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  return parseVnDateTimeLocalToUtc(`${dateStr}T00:00`) !== null;
}

/**
 * Returns Vietnam calendar dates covered by the interval [startUtc, endUtc).
 * For a range up to 8 hours, this is either 1 date or 2 dates.
 * If endUtc touches midnight (00:00:00 of next day), it does NOT include the next day
 * because [start, end) is half-open (end-exclusive).
 */
export function getCoveredVnDates(startUtc: Date, endUtc: Date): string[] {
  if (endUtc.getTime() <= startUtc.getTime()) {
    return [formatVnDate(startUtc)];
  }
  const startDateStr = formatVnDate(startUtc);
  const endMinusOne = new Date(endUtc.getTime() - 1);
  const endDateStr = formatVnDate(endMinusOne);
  if (startDateStr === endDateStr) {
    return [startDateStr];
  }
  return [startDateStr, endDateStr];
}

/**
 * Parses pricePerHour string (e.g. "250000.00" or "250000") to integer cents.
 */
export function parsePriceToCents(priceStr: string): number | null {
  if (!priceStr || typeof priceStr !== 'string') return null;
  const trimmed = priceStr.trim();
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) return null;
  const [intPart, fracPart = ''] = trimmed.split('.');
  const cents = parseInt(intPart, 10) * 100 + parseInt(fracPart.padEnd(2, '0'), 10);
  if (!Number.isSafeInteger(cents) || cents < 0) return null;
  return cents;
}

/** Formats non-negative integer cents as a fixed 2-decimal string (e.g. 5003 -> "50.03"). */
export function formatCentsToDecimal(cents: number): string {
  const dollars = Math.floor(cents / 100);
  const rem = cents % 100;
  return `${dollars}.${String(rem).padStart(2, '0')}`;
}

/**
 * Computes subtotal decimal-safe using integer cents and ROUND_HALF_UP once on total.
 * Returns formatted decimal string e.g. "375000.00" or "150.02".
 */
export function calculateEstimatedTotal(
  pricePerHour: string,
  durationMinutes: number,
): string | null {
  if (
    durationMinutes < MIN_DURATION_MINUTES ||
    durationMinutes > MAX_DURATION_MINUTES ||
    durationMinutes % 30 !== 0
  ) {
    return null;
  }
  const priceCents = parsePriceToCents(pricePerHour);
  if (priceCents === null) return null;
  const slotCount = durationMinutes / 30;
  const subtotalCents = Math.floor((priceCents * slotCount + 1) / 2);
  return formatCentsToDecimal(subtotalCents);
}

/** Checks whether a Date falls on a 30-minute boundary with zero seconds and milliseconds. */
export function isSlotAligned(date: Date): boolean {
  if (Number.isNaN(date.getTime())) {
    return false;
  }
  return (
    date.getUTCMinutes() % 30 === 0 && date.getUTCSeconds() === 0 && date.getUTCMilliseconds() === 0
  );
}

/**
 * Validates booking selection against all business time rules.
 */
export function validateBookingSelection(
  startUtc: Date | null,
  endUtc: Date | null,
  now: Date = new Date(),
  note?: string,
  maxAdvanceDays?: number | null,
  minLeadTimeMs: number = MIN_LEAD_TIME_MS,
): BookingValidationResult {
  const errors: BookingTimeErrors = {};

  if (!startUtc) {
    errors.startTime = 'Vui lòng chọn thời gian bắt đầu';
  }
  if (!endUtc) {
    errors.endTime = 'Vui lòng chọn thời gian kết thúc';
  }

  if (startUtc && endUtc) {
    if (!isSlotAligned(startUtc)) {
      errors.startTime = 'Thời gian bắt đầu phải theo mốc 30 phút (ví dụ: 09:00, 09:30)';
    }
    if (!isSlotAligned(endUtc)) {
      errors.endTime = 'Thời gian kết thúc phải theo mốc 30 phút (ví dụ: 10:00, 10:30)';
    }

    if (!errors.startTime && !errors.endTime) {
      if (endUtc <= startUtc) {
        errors.endTime = 'Thời gian kết thúc phải sau thời gian bắt đầu';
      } else {
        const durationMins = (endUtc.getTime() - startUtc.getTime()) / (60 * 1000);
        if (durationMins < MIN_DURATION_MINUTES) {
          errors.endTime = 'Thời lượng đặt phòng tối thiểu là 1 giờ';
        } else if (durationMins > MAX_DURATION_MINUTES) {
          errors.endTime = 'Thời lượng đặt phòng tối đa là 8 giờ';
        }
      }

      if (!errors.endTime && !isWithinOperatingHours(startUtc, endUtc)) {
        errors.endTime = 'Chỉ được đặt phòng từ 07:00 đến 22:00 trong cùng ngày (giờ Việt Nam)';
      }

      if (startUtc <= now) {
        errors.startTime = 'Thời gian bắt đầu không được ở trong quá khứ';
      } else if (minLeadTimeMs > 0 && startUtc.getTime() - now.getTime() < minLeadTimeMs) {
        const minLeadMinutes = Math.ceil(minLeadTimeMs / 60_000);
        errors.startTime = `Phải đặt phòng trước thời gian bắt đầu ít nhất ${minLeadMinutes} phút`;
      } else if (maxAdvanceDays && startUtc > getBookingHorizonEnd(maxAdvanceDays, now)) {
        errors.startTime = bookingHorizonMessage(maxAdvanceDays);
      }
    }
  }

  if (note && note.trim().length > 500) {
    errors.note = 'Ghi chú không được vượt quá 500 ký tự';
  }

  const isValid = Object.keys(errors).length === 0;
  const durationMinutes =
    startUtc && endUtc && endUtc > startUtc
      ? (endUtc.getTime() - startUtc.getTime()) / (60 * 1000)
      : undefined;

  return {
    isValid,
    errors,
    durationMinutes,
  };
}

/**
 * Checks if interval [startUtc, endUtc) is fully covered by contiguous AVAILABLE slots.
 */
export function checkRangeAvailability(
  startUtc: Date,
  endUtc: Date,
  slots: RoomAvailabilitySlot[],
): {
  isAvailable: boolean;
  reason?: 'BOOKED_SLOT' | 'CLOSED_SLOT' | 'MISSING_SLOT';
  conflictingSlot?: RoomAvailabilitySlot;
} {
  if (endUtc.getTime() <= startUtc.getTime()) {
    return { isAvailable: false };
  }

  const slotMap = new Map<number, RoomAvailabilitySlot>();
  for (const slot of slots) {
    const time = new Date(slot.startTime).getTime();
    slotMap.set(time, slot);
  }

  const startMs = startUtc.getTime();
  const endMs = endUtc.getTime();

  for (let currentMs = startMs; currentMs < endMs; currentMs += SLOT_DURATION_MS) {
    const slot = slotMap.get(currentMs);
    if (!slot) {
      return { isAvailable: false, reason: 'MISSING_SLOT' };
    }
    if (slot.status === 'CLOSED') {
      return { isAvailable: false, reason: 'CLOSED_SLOT', conflictingSlot: slot };
    }
    if (slot.status === 'BOOKED') {
      return { isAvailable: false, reason: 'BOOKED_SLOT', conflictingSlot: slot };
    }
  }

  return { isAvailable: true };
}
