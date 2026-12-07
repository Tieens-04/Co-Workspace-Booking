import { describe, it, expect } from 'vitest';
import { buildGoogleCalendarUrl } from '../utils/calendar';

describe('buildGoogleCalendarUrl', () => {
  const baseBooking = {
    bookingCode: 'CS-20261025-ABCD',
    room: { id: 'room-1', name: 'Phòng Hội Thảo Alpha' },
    startTime: '2026-10-25T02:00:00.000Z', // 09:00 Vietnam (+07:00)
    endTime: '2026-10-25T04:30:00.000Z', // 11:30 Vietnam (+07:00)
    note: 'Ghi chú nội bộ không đưa lên lịch',
  };

  it('builds Google Calendar URL with Asia/Ho_Chi_Minh timezone, room, code, and address while excluding note', () => {
    const rawUrl = buildGoogleCalendarUrl(baseBooking, 'Tầng 5, 123 Nguyễn Trãi, Hà Nội');
    expect(rawUrl).not.toBeNull();

    const parsed = new URL(rawUrl!);
    expect(`${parsed.origin}${parsed.pathname}`).toBe(
      'https://calendar.google.com/calendar/render',
    );
    expect(parsed.searchParams.get('action')).toBe('TEMPLATE');
    expect(parsed.searchParams.get('text')).toBe(
      '[Co-Space] Phòng Hội Thảo Alpha (CS-20261025-ABCD)',
    );
    expect(parsed.searchParams.get('dates')).toBe('20261025T090000/20261025T113000');
    expect(parsed.searchParams.get('ctz')).toBe('Asia/Ho_Chi_Minh');
    expect(parsed.searchParams.get('location')).toBe('Tầng 5, 123 Nguyễn Trãi, Hà Nội');

    const details = parsed.searchParams.get('details') ?? '';
    expect(details).toContain('Mã đặt phòng: CS-20261025-ABCD');
    expect(details).toContain('Phòng: Phòng Hội Thảo Alpha');
    expect(details).toContain('Địa chỉ: Tầng 5, 123 Nguyễn Trãi, Hà Nội');
    expect(details).not.toContain('Ghi chú nội bộ không đưa lên lịch');
  });

  it('omits location when address is blank', () => {
    const rawUrl = buildGoogleCalendarUrl(baseBooking, '   ');
    expect(rawUrl).not.toBeNull();
    const parsed = new URL(rawUrl!);
    expect(parsed.searchParams.has('location')).toBe(false);
    expect(parsed.searchParams.get('details')).toBe(
      'Mã đặt phòng: CS-20261025-ABCD\nPhòng: Phòng Hội Thảo Alpha',
    );
  });

  it('returns null for invalid or non-positive date ranges', () => {
    expect(buildGoogleCalendarUrl({ ...baseBooking, startTime: 'invalid' })).toBeNull();
    expect(buildGoogleCalendarUrl({ ...baseBooking, endTime: baseBooking.startTime })).toBeNull();
  });
});
