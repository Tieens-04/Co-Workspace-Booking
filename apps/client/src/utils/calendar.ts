import type { BookingResult } from '../types/booking';
import { VIETNAM_OFFSET_MS, VIETNAM_TIMEZONE } from './bookingTime';

function formatGoogleVietnamDateTime(date: Date): string {
  const vn = new Date(date.getTime() + VIETNAM_OFFSET_MS);
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    `${vn.getUTCFullYear()}` +
    `${pad(vn.getUTCMonth() + 1)}` +
    `${pad(vn.getUTCDate())}` +
    `T${pad(vn.getUTCHours())}${pad(vn.getUTCMinutes())}${pad(vn.getUTCSeconds())}`
  );
}

/**
 * Builds a Google Calendar template URL in Asia/Ho_Chi_Minh wall-clock time without private booking notes.
 */
export function buildGoogleCalendarUrl(
  booking: Pick<BookingResult, 'bookingCode' | 'room' | 'startTime' | 'endTime'>,
  address?: string | null,
): string | null {
  const start = new Date(booking.startTime);
  const end = new Date(booking.endTime);
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || end <= start) {
    return null;
  }

  const startVn = formatGoogleVietnamDateTime(start);
  const endVn = formatGoogleVietnamDateTime(end);

  const trimmedAddress = address?.trim() ?? '';
  const detailsLines = [
    `Mã đặt phòng: ${booking.bookingCode}`,
    `Phòng: ${booking.room.name}`,
    ...(trimmedAddress ? [`Địa chỉ: ${trimmedAddress}`] : []),
  ];

  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: `[Co-Space] ${booking.room.name} (${booking.bookingCode})`,
    dates: `${startVn}/${endVn}`,
    ctz: VIETNAM_TIMEZONE,
    details: detailsLines.join('\n'),
  });

  if (trimmedAddress) {
    params.set('location', trimmedAddress);
  }

  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}
