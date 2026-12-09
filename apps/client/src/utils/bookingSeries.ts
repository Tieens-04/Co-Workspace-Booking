export interface SeriesRescheduleCandidate {
  id: string;
  status: string;
  paymentStatus: string;
  startTime: string;
  endTime: string;
  checkedInAt: string | null;
  seriesIndex?: number | null;
}

const CUSTOMER_RESCHEDULE_LEAD_MS = 60 * 60 * 1000;

/** Returns true when an individual booking session meets reschedule eligibility for the given mode. */
export function isBookingEligibleForSingleReschedule(
  booking: SeriesRescheduleCandidate,
  mode: 'customer' | 'admin',
  nowMs: number = Date.now(),
): boolean {
  if (booking.status !== 'CONFIRMED') return false;
  if (mode === 'admin') {
    const endMs = new Date(booking.endTime).getTime();
    return booking.checkedInAt === null && Number.isFinite(endMs) && endMs > nowMs;
  }
  if (booking.paymentStatus !== 'UNPAID') return false;
  const startMs = new Date(booking.startTime).getTime();
  return Number.isFinite(startMs) && startMs - nowMs >= CUSTOMER_RESCHEDULE_LEAD_MS;
}

/** Returns the earliest CONFIRMED session in the series eligible to anchor a series reschedule dialog. */
export function findFirstEligibleSeriesRescheduleAnchor<T extends SeriesRescheduleCandidate>(
  bookings: readonly T[],
  mode: 'customer' | 'admin',
  nowMs: number = Date.now(),
): T | null {
  const ordered = [...bookings].sort((a, b) => (a.seriesIndex ?? 0) - (b.seriesIndex ?? 0));
  return ordered.find((b) => isBookingEligibleForSingleReschedule(b, mode, nowMs)) ?? null;
}
