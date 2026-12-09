import { VIETNAM_OFFSET_MS } from './booking-time.util.js';

const SERIES_INTERVAL_WEEKS = [1, 2] as const;
export type SeriesIntervalWeeks = (typeof SERIES_INTERVAL_WEEKS)[number];

export const SERIES_MIN_OCCURRENCES = 2;
export const SERIES_MAX_OCCURRENCES = 8;

export const SERIES_CONFLICT_MODES = ['ALL_OR_NOTHING', 'SKIP_CONFLICTS'] as const;
export type SeriesConflictMode = (typeof SERIES_CONFLICT_MODES)[number];

const SERIES_OCCURRENCE_STATUSES = [
  'AVAILABLE',
  'BOOKING_CONFLICT',
  'ROOM_CLOSED',
  'OUT_OF_HORIZON',
] as const;
export type SeriesOccurrenceStatus = (typeof SERIES_OCCURRENCE_STATUSES)[number];

export interface GeneratedSeriesOccurrence {
  seriesIndex: number;
  startDate: Date;
  endDate: Date;
}

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

export function generateSeriesOccurrences(
  anchorStart: Date,
  anchorEnd: Date,
  intervalWeeks: number,
  occurrences: number,
): GeneratedSeriesOccurrence[] {
  const stepMs = intervalWeeks * WEEK_MS;
  const startMs = anchorStart.getTime();
  const endMs = anchorEnd.getTime();
  const items: GeneratedSeriesOccurrence[] = [];
  for (let i = 0; i < occurrences; i += 1) {
    items.push({
      seriesIndex: i + 1,
      startDate: new Date(startMs + i * stepMs),
      endDate: new Date(endMs + i * stepMs),
    });
  }
  return items;
}

function parseTimeOfDay(value: string): { hours: number; minutes: number } {
  const [hStr, mStr] = value.split(':');
  return { hours: Number(hStr), minutes: Number(mStr) };
}

/** Shifts a booking's Vietnam calendar date by `dayOffset` and applies HH:mm Vietnam wall-clock bounds. */
export function shiftBookingOccurrence(
  existingStart: Date,
  dayOffset: number,
  startTimeOfDay: string,
  endTimeOfDay: string,
): { startDate: Date; endDate: Date } {
  const vnDate = new Date(existingStart.getTime() + VIETNAM_OFFSET_MS);
  const year = vnDate.getUTCFullYear();
  const month = vnDate.getUTCMonth();
  const day = vnDate.getUTCDate() + dayOffset;
  const start = parseTimeOfDay(startTimeOfDay);
  const end = parseTimeOfDay(endTimeOfDay);
  return {
    startDate: new Date(
      Date.UTC(year, month, day, start.hours, start.minutes, 0, 0) - VIETNAM_OFFSET_MS,
    ),
    endDate: new Date(Date.UTC(year, month, day, end.hours, end.minutes, 0, 0) - VIETNAM_OFFSET_MS),
  };
}
