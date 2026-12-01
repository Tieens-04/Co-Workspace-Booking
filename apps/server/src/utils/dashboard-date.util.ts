import { getDayBounds } from './room-availability.util.js';
import { DashboardKpiFilter, DashboardPeriodType } from '../types/admin-dashboard.type.js';

export const MAX_DASHBOARD_TREND_DAYS = 92;
const DAY_MS = 24 * 60 * 60 * 1000;

function formatUtcCalendarDate(date: Date): string {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function parseCalendarDateUtc(dateStr: string): Date {
  const [yearStr, monthStr, dayStr] = dateStr.split('-');
  return new Date(
    Date.UTC(parseInt(yearStr, 10), parseInt(monthStr, 10) - 1, parseInt(dayStr, 10)),
  );
}

/**
 * Returns today's date formatted as YYYY-MM-DD in Vietnam timezone (+07:00).
 */
export function getVietnamTodayString(now: Date = new Date()): string {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return formatter.format(now);
}

/**
 * Counts inclusive calendar days between startDateStr and endDateStr (YYYY-MM-DD).
 */
export function countInclusiveDays(startDateStr: string, endDateStr: string): number {
  const startUtc = parseCalendarDateUtc(startDateStr).getTime();
  const endUtc = parseCalendarDateUtc(endDateStr).getTime();
  return Math.floor((endUtc - startUtc) / DAY_MS) + 1;
}

/**
 * Returns every YYYY-MM-DD calendar date in [startDateStr, endDateStr] inclusive.
 */
export function listVietnamDates(startDateStr: string, endDateStr: string): string[] {
  const count = countInclusiveDays(startDateStr, endDateStr);
  if (count <= 0) return [];
  const startUtc = parseCalendarDateUtc(startDateStr).getTime();
  const dates: string[] = [];
  for (let i = 0; i < count; i++) {
    dates.push(formatUtcCalendarDate(new Date(startUtc + i * DAY_MS)));
  }
  return dates;
}

/**
 * Computes start (Monday 00:00:00+07:00) and end (next Monday 00:00:00+07:00)
 * of the week containing the specified dateStr in Vietnam timezone.
 */
export function getWeekBounds(dateStr: string): {
  weekStart: Date;
  weekEnd: Date;
  startDateStr: string;
  endDateStr: string;
} {
  const targetUtcDate = parseCalendarDateUtc(dateStr);
  const dayOfWeek = targetUtcDate.getUTCDay();
  const daysSinceMonday = dayOfWeek === 0 ? 6 : dayOfWeek - 1;

  const mondayUtc = new Date(targetUtcDate.getTime() - daysSinceMonday * DAY_MS);
  const sundayUtc = new Date(mondayUtc.getTime() + 6 * DAY_MS);

  const startDateStr = formatUtcCalendarDate(mondayUtc);
  const endDateStr = formatUtcCalendarDate(sundayUtc);
  const { dayStart: weekStart } = getDayBounds(startDateStr);
  const weekEnd = new Date(weekStart.getTime() + 7 * DAY_MS);

  return { weekStart, weekEnd, startDateStr, endDateStr };
}

/**
 * Computes start (1st 00:00:00+07:00) and exclusive end (1st of next month 00:00:00+07:00)
 * of the calendar month containing dateStr in Vietnam timezone.
 */
export function getMonthBounds(dateStr: string): {
  monthStart: Date;
  monthEnd: Date;
  startDateStr: string;
  endDateStr: string;
} {
  const [yearStr, monthStr] = dateStr.split('-');
  const year = parseInt(yearStr, 10);
  const month = parseInt(monthStr, 10);

  const firstUtc = new Date(Date.UTC(year, month - 1, 1));
  const lastUtc = new Date(Date.UTC(year, month, 0));

  const startDateStr = formatUtcCalendarDate(firstUtc);
  const endDateStr = formatUtcCalendarDate(lastUtc);
  const { dayStart: monthStart } = getDayBounds(startDateStr);
  const { dayEnd: monthEnd } = getDayBounds(endDateStr);

  return { monthStart, monthEnd, startDateStr, endDateStr };
}

export interface ResolvedDashboardRange {
  periodType: DashboardPeriodType;
  anchorDateStr: string;
  startDateStr: string;
  endDateStr: string;
  startDate: Date;
  endDate: Date;
}

export function resolveDashboardRange(
  filter: DashboardKpiFilter,
  now: Date,
): ResolvedDashboardRange {
  const todayStr = getVietnamTodayString(now);
  const periodType: DashboardPeriodType = filter.period ?? 'day';

  if (periodType === 'custom' && filter.startDate && filter.endDate) {
    const startDate = getDayBounds(filter.startDate).dayStart;
    const endDate = getDayBounds(filter.endDate).dayEnd;
    return {
      periodType,
      anchorDateStr: filter.date || filter.endDate,
      startDateStr: filter.startDate,
      endDateStr: filter.endDate,
      startDate,
      endDate,
    };
  }

  const anchorDateStr = filter.date || todayStr;

  if (periodType === 'week') {
    const { weekStart, weekEnd, startDateStr, endDateStr } = getWeekBounds(anchorDateStr);
    return {
      periodType,
      anchorDateStr,
      startDateStr,
      endDateStr,
      startDate: weekStart,
      endDate: weekEnd,
    };
  }

  if (periodType === 'month') {
    const { monthStart, monthEnd, startDateStr, endDateStr } = getMonthBounds(anchorDateStr);
    return {
      periodType,
      anchorDateStr,
      startDateStr,
      endDateStr,
      startDate: monthStart,
      endDate: monthEnd,
    };
  }

  const { dayStart, dayEnd } = getDayBounds(anchorDateStr);
  return {
    periodType: 'day',
    anchorDateStr,
    startDateStr: anchorDateStr,
    endDateStr: anchorDateStr,
    startDate: dayStart,
    endDate: dayEnd,
  };
}
