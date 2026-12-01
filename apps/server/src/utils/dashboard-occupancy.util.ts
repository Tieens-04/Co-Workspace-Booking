import { BookingStatus, RoomStatus } from '@prisma/client';
import { DashboardPeakHoursDto } from '../types/admin-dashboard.type.js';
import { getDayBounds } from './room-availability.util.js';

export interface InventoryRoom {
  id: string;
  createdAt: Date;
  statusHistory: Array<{ status: RoomStatus; effectiveAt: Date }>;
}

export interface OccupancyBooking {
  roomId: string;
  status: BookingStatus;
  startTime: Date;
  endTime: Date;
}

interface RoomIntervalMap {
  intervalsByRoom: Map<string, Array<{ start: number; end: number }>>;
  availableMsByRoom: Map<string, number>;
  totalAvailableMs: number;
}

const VIETNAM_OFFSET_MS = 7 * 60 * 60 * 1000;
const SLOT_MS = 30 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const PEAK_START_MINUTE = 7 * 60;
const PEAK_SLOT_COUNT = 30; // 07:00 .. 22:00 VN

const PEAK_HOUR_SLOTS = Array.from({ length: PEAK_SLOT_COUNT }, (_, idx) => {
  const totalMinutes = PEAK_START_MINUTE + idx * 30;
  const hh = String(Math.floor(totalMinutes / 60)).padStart(2, '0');
  const mm = String(totalMinutes % 60).padStart(2, '0');
  return `${hh}:${mm}`;
});

function buildAvailableIntervals(
  rooms: InventoryRoom[],
  startMs: number,
  endMs: number,
): RoomIntervalMap {
  const intervalsByRoom = new Map<string, Array<{ start: number; end: number }>>();
  const availableMsByRoom = new Map<string, number>();
  let totalAvailableMs = 0;

  for (const room of rooms) {
    const intervals: Array<{ start: number; end: number }> = [];
    let roomAvailableMs = 0;
    for (let i = 0; i < room.statusHistory.length; i++) {
      const event = room.statusHistory[i];
      if (event.status !== RoomStatus.AVAILABLE) continue;
      const start = Math.max(startMs, room.createdAt.getTime(), event.effectiveAt.getTime());
      const end = Math.min(endMs, room.statusHistory[i + 1]?.effectiveAt.getTime() ?? endMs);
      if (end > start) {
        intervals.push({ start, end });
        const duration = end - start;
        roomAvailableMs += duration;
        totalAvailableMs += duration;
      }
    }
    intervalsByRoom.set(room.id, intervals);
    availableMsByRoom.set(room.id, roomAvailableMs);
  }

  return { intervalsByRoom, availableMsByRoom, totalAvailableMs };
}

function isOccupyingBooking(status: BookingStatus): boolean {
  return status === BookingStatus.CONFIRMED || status === BookingStatus.COMPLETED;
}

/** Both sides use the same half-open AVAILABLE intervals, clipped to room creation and period. */
export function calculateDashboardOccupancy(
  rooms: InventoryRoom[],
  bookings: OccupancyBooking[],
  startDate: Date,
  endDate: Date,
): { bookedMinutes: number; totalPeriodRoomMinutes: number } {
  const { intervalsByRoom, totalAvailableMs } = buildAvailableIntervals(
    rooms,
    startDate.getTime(),
    endDate.getTime(),
  );

  let bookedMs = 0;
  for (const booking of bookings) {
    if (!isOccupyingBooking(booking.status)) continue;
    for (const interval of intervalsByRoom.get(booking.roomId) ?? []) {
      const start = Math.max(interval.start, booking.startTime.getTime());
      const end = Math.min(interval.end, booking.endTime.getTime());
      if (end > start) bookedMs += end - start;
    }
  }

  // Keep fractional minutes: status transitions need not land on minute boundaries.
  return { bookedMinutes: bookedMs / 60000, totalPeriodRoomMinutes: totalAvailableMs / 60000 };
}

export function toOccupancyRate(bookedMinutes: number, totalRoomMinutes: number): number {
  return totalRoomMinutes > 0 ? Number(((bookedMinutes / totalRoomMinutes) * 100).toFixed(1)) : 0;
}

function accumulateAcrossDays(
  target: Float64Array,
  segStart: number,
  segEnd: number,
  firstDayStartMs: number,
  dayCount: number,
): void {
  if (dayCount <= 0 || segEnd <= segStart) return;
  const startIdx = Math.max(0, Math.floor((segStart - firstDayStartMs) / DAY_MS));
  const endIdx = Math.min(dayCount - 1, Math.floor((segEnd - 1 - firstDayStartMs) / DAY_MS));
  for (let idx = startIdx; idx <= endIdx; idx++) {
    const dayStart = firstDayStartMs + idx * DAY_MS;
    const overlapStart = Math.max(segStart, dayStart);
    const overlapEnd = Math.min(segEnd, dayStart + DAY_MS);
    if (overlapEnd > overlapStart) {
      target[idx] += overlapEnd - overlapStart;
    }
  }
}

export interface OccupancyMinutes {
  bookedMinutes: number;
  totalRoomMinutes: number;
}

export interface TrendsOccupancyResult {
  overall: OccupancyMinutes;
  byDay: Map<string, OccupancyMinutes>;
  byRoom: Map<string, OccupancyMinutes>;
}

/**
 * Computes overall, per-day, and per-room occupancy in a single pass over intervals and bookings.
 */
export function calculateTrendsOccupancy(
  rooms: InventoryRoom[],
  bookings: OccupancyBooking[],
  startDate: Date,
  endDate: Date,
  dates: readonly string[],
): TrendsOccupancyResult {
  const { intervalsByRoom, availableMsByRoom, totalAvailableMs } = buildAvailableIntervals(
    rooms,
    startDate.getTime(),
    endDate.getTime(),
  );

  const dayCount = dates.length;
  const firstDayStartMs = dayCount > 0 ? getDayBounds(dates[0]).dayStart.getTime() : 0;
  const dailyAvailableMs = new Float64Array(dayCount);
  const dailyBookedMs = new Float64Array(dayCount);

  if (dayCount > 0) {
    for (const intervals of intervalsByRoom.values()) {
      for (const interval of intervals) {
        accumulateAcrossDays(
          dailyAvailableMs,
          interval.start,
          interval.end,
          firstDayStartMs,
          dayCount,
        );
      }
    }
  }

  const bookedMsByRoom = new Map<string, number>();
  let totalBookedMs = 0;

  for (const booking of bookings) {
    if (!isOccupyingBooking(booking.status)) continue;
    const intervals = intervalsByRoom.get(booking.roomId);
    if (!intervals || intervals.length === 0) continue;

    const bookingStart = booking.startTime.getTime();
    const bookingEnd = booking.endTime.getTime();
    let roomBookedMs = bookedMsByRoom.get(booking.roomId) ?? 0;

    for (const interval of intervals) {
      const start = Math.max(interval.start, bookingStart);
      const end = Math.min(interval.end, bookingEnd);
      if (end > start) {
        const duration = end - start;
        roomBookedMs += duration;
        totalBookedMs += duration;
        accumulateAcrossDays(dailyBookedMs, start, end, firstDayStartMs, dayCount);
      }
    }

    bookedMsByRoom.set(booking.roomId, roomBookedMs);
  }

  const byDay = new Map<string, OccupancyMinutes>();
  for (let i = 0; i < dayCount; i++) {
    byDay.set(dates[i], {
      bookedMinutes: dailyBookedMs[i] / 60000,
      totalRoomMinutes: dailyAvailableMs[i] / 60000,
    });
  }

  const byRoom = new Map<string, OccupancyMinutes>();
  for (const room of rooms) {
    byRoom.set(room.id, {
      bookedMinutes: (bookedMsByRoom.get(room.id) ?? 0) / 60000,
      totalRoomMinutes: (availableMsByRoom.get(room.id) ?? 0) / 60000,
    });
  }

  return {
    overall: {
      bookedMinutes: totalBookedMs / 60000,
      totalRoomMinutes: totalAvailableMs / 60000,
    },
    byDay,
    byRoom,
  };
}

/**
 * Counts CONFIRMED + COMPLETED bookings occupying each 30-minute VN slot (07:00-22:00)
 * across ISO weekdays (1=Monday .. 7=Sunday) within [startDate, endDate).
 */
export function buildPeakHoursMatrix(
  bookings: OccupancyBooking[],
  startDate: Date,
  endDate: Date,
): DashboardPeakHoursDto {
  const days = [1, 2, 3, 4, 5, 6, 7];
  const matrix = Array.from({ length: 7 }, () => Array<number>(PEAK_SLOT_COUNT).fill(0));
  const periodStartMs = startDate.getTime();
  const periodEndMs = endDate.getTime();
  let maxCount = 0;

  for (const booking of bookings) {
    if (!isOccupyingBooking(booking.status)) continue;
    const clippedStart = Math.max(periodStartMs, booking.startTime.getTime());
    const clippedEnd = Math.min(periodEndMs, booking.endTime.getTime());
    if (clippedEnd <= clippedStart) continue;

    // Shift into +07:00 virtual UTC so floor/mod align with Vietnam calendar day & 30m slots.
    const vnStart = clippedStart + VIETNAM_OFFSET_MS;
    const vnEnd = clippedEnd + VIETNAM_OFFSET_MS;
    const firstSlotIdx = Math.floor(vnStart / SLOT_MS);
    const lastSlotIdx = Math.floor((vnEnd - 1) / SLOT_MS);

    for (let absSlot = firstSlotIdx; absSlot <= lastSlotIdx; absSlot++) {
      const slotStartVnMs = absSlot * SLOT_MS;
      const slotDayMs = Math.floor(slotStartVnMs / DAY_MS) * DAY_MS;
      const minuteOfDay = Math.floor((slotStartVnMs - slotDayMs) / 60000);
      const slotIndex = Math.floor((minuteOfDay - PEAK_START_MINUTE) / 30);
      if (slotIndex < 0 || slotIndex >= PEAK_SLOT_COUNT) continue;

      const utcDay = new Date(slotDayMs).getUTCDay(); // 0=Sun..6=Sat
      const isoDay = utcDay === 0 ? 7 : utcDay;
      const nextValue = matrix[isoDay - 1][slotIndex] + 1;
      matrix[isoDay - 1][slotIndex] = nextValue;
      if (nextValue > maxCount) maxCount = nextValue;
    }
  }

  return {
    days,
    slots: [...PEAK_HOUR_SLOTS],
    matrix,
    maxCount,
  };
}
