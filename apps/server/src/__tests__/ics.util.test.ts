import { describe, it, expect } from 'vitest';
import {
  buildBookingIcs,
  buildBookingSeriesIcs,
  escapeIcsParamValue,
  escapeIcsText,
  foldIcsLine,
  formatIcsUtcDateTime,
  formatIcsVietnamDateTime,
  sanitizeIcsFilename,
} from '../utils/ics.util.js';

function unfoldIcsLines(ics: string): string[] {
  return ics.replace(/\r\n /g, '').split('\r\n');
}

describe('ics.util (RFC 5545 / RFC 5546)', () => {
  describe('escapeIcsText', () => {
    it('escapes backslashes, semicolons, commas, and line breaks while normalizing CRLF', () => {
      const input = 'Phòng A\\B; Tầng 2, Hà Nội\r\nDòng 2\rDòng 3\nHết';
      expect(escapeIcsText(input)).toBe('Phòng A\\\\B\\; Tầng 2\\, Hà Nội\\nDòng 2\\nDòng 3\\nHết');
    });

    it('neutralizes CRLF property injection and strips control characters except newline', () => {
      const injected = 'Phòng VIP\r\nATTENDEE:mailto:evil@example.com\x00\x07\x1F\x7F';
      expect(escapeIcsText(injected)).toBe('Phòng VIP\\nATTENDEE:mailto:evil@example.com');
    });
  });

  describe('escapeIcsParamValue', () => {
    it('strips CR/LF/control chars and neutralizes double quotes inside CN parameters', () => {
      const injected = 'Khách "VIP"\r\nX-EVIL:1\x00';
      expect(escapeIcsParamValue(injected)).toBe('"Khách \'VIP\'X-EVIL:1"');
    });
  });

  describe('foldIcsLine', () => {
    it('folds lines exceeding 75 UTF-8 octets without splitting multi-byte Vietnamese code points', () => {
      const line = `SUMMARY:${'Phòng họp Quốc tế Đống Đa '.repeat(5)}hết`;
      const folded = foldIcsLine(line);
      const segments = folded.split('\r\n');
      expect(segments.length).toBeGreaterThan(1);
      for (let i = 0; i < segments.length; i++) {
        expect(Buffer.byteLength(segments[i], 'utf8')).toBeLessThanOrEqual(75);
        if (i > 0) {
          expect(segments[i].startsWith(' ')).toBe(true);
        }
      }
      expect(folded.replace(/\r\n /g, '')).toBe(line);
    });
  });

  describe('date formatters', () => {
    it('formats Vietnam wall-clock time (+07:00) and UTC time accurately', () => {
      const date = new Date('2026-10-25T02:30:00.000Z');
      expect(formatIcsVietnamDateTime(date)).toBe('20261025T093000');
      expect(formatIcsUtcDateTime(date)).toBe('20261025T023000Z');
    });

    it('throws on invalid dates', () => {
      expect(() => formatIcsVietnamDateTime('not-a-date')).toThrow('Invalid ICS date');
      expect(() => formatIcsUtcDateTime(new Date(Number.NaN))).toThrow('Invalid ICS date');
    });
  });

  describe('sanitizeIcsFilename', () => {
    it('returns safe .ics filename', () => {
      expect(sanitizeIcsFilename('CS-20261025-ABCD')).toBe('CS-20261025-ABCD.ics');
      expect(sanitizeIcsFilename('../evil\r\nname')).toBe('___evil__name.ics');
    });
  });

  describe('buildBookingIcs', () => {
    const baseInput = {
      bookingId: '11111111-1111-4111-8111-111111111111',
      bookingCode: 'CS-20261025-ABCD',
      roomName: 'Phòng Hội Thảo, Tầng 3; Alpha',
      startTime: new Date('2026-10-25T02:00:00.000Z'),
      endTime: new Date('2026-10-25T04:30:00.000Z'),
      address: 'Tầng 5, 123 Nguyễn Trãi, Thanh Xuân, Hà Nội',
      dtStamp: new Date('2026-10-24T12:00:00.000Z'),
    };

    it('builds PUBLISH VCALENDAR with Asia/Ho_Chi_Minh VTIMEZONE, stable UID, and escaped fields', () => {
      const ics = buildBookingIcs({
        ...baseInput,
        method: 'PUBLISH',
        sequence: 0,
      });

      expect(ics.endsWith('\r\n')).toBe(true);
      const rawLines = ics.split('\r\n').slice(0, -1);
      for (const raw of rawLines) {
        expect(Buffer.byteLength(raw, 'utf8')).toBeLessThanOrEqual(75);
      }

      const lines = unfoldIcsLines(ics);
      expect(lines).toContain('BEGIN:VCALENDAR');
      expect(lines).toContain('METHOD:PUBLISH');
      expect(lines).toContain('BEGIN:VTIMEZONE');
      expect(lines).toContain('TZID:Asia/Ho_Chi_Minh');
      expect(lines).toContain('TZOFFSETFROM:+0700');
      expect(lines).toContain('TZOFFSETTO:+0700');
      expect(lines).toContain('UID:booking-11111111-1111-4111-8111-111111111111@co-space.local');
      expect(lines).toContain('DTSTAMP:20261024T120000Z');
      expect(lines).toContain('DTSTART;TZID=Asia/Ho_Chi_Minh:20261025T090000');
      expect(lines).toContain('DTEND;TZID=Asia/Ho_Chi_Minh:20261025T113000');
      expect(lines).toContain('SEQUENCE:0');
      expect(lines).toContain('STATUS:CONFIRMED');
      expect(lines).toContain(
        'SUMMARY:[Co-Space] Phòng Hội Thảo\\, Tầng 3\\; Alpha (CS-20261025-ABCD)',
      );
      expect(lines).toContain('LOCATION:Tầng 5\\, 123 Nguyễn Trãi\\, Thanh Xuân\\, Hà Nội');
      expect(lines).toContain(
        'DESCRIPTION:Mã đặt phòng: CS-20261025-ABCD\\nPhòng: Phòng Hội Thảo\\, Tầng 3\\; Alpha\\nĐịa chỉ: Tầng 5\\, 123 Nguyễn Trãi\\, Thanh Xuân\\, Hà Nội',
      );
      expect(lines.some((l) => l.startsWith('ORGANIZER'))).toBe(false);
      expect(lines.some((l) => l.startsWith('ATTENDEE'))).toBe(false);
    });

    it('builds REQUEST with ORGANIZER and ATTENDEE (RSVP=FALSE) and incremented SEQUENCE', () => {
      const ics = buildBookingIcs({
        ...baseInput,
        method: 'REQUEST',
        sequence: 2,
        organizerEmail: 'support@co-space.local',
        organizerName: 'Co-Space Working',
        attendeeEmail: 'khach@example.com',
        attendeeName: 'Nguyễn "An"\r\nX-Injected: yes',
      });

      const lines = unfoldIcsLines(ics);
      expect(lines).toContain('METHOD:REQUEST');
      expect(lines).toContain('SEQUENCE:2');
      expect(lines).toContain('STATUS:CONFIRMED');
      expect(lines).toContain('ORGANIZER;CN="Co-Space Working":mailto:support@co-space.local');
      expect(lines).toContain(
        'ATTENDEE;CN="Nguyễn \'An\'X-Injected: yes";RSVP=FALSE:mailto:khach@example.com',
      );
    });

    it('builds CANCEL with STATUS:CANCELLED and matching UID', () => {
      const ics = buildBookingIcs({
        ...baseInput,
        method: 'CANCEL',
        sequence: 3,
        organizerEmail: 'support@co-space.local',
        attendeeEmail: 'khach@example.com',
        attendeeName: 'Khách',
      });

      const lines = unfoldIcsLines(ics);
      expect(lines).toContain('METHOD:CANCEL');
      expect(lines).toContain('SEQUENCE:3');
      expect(lines).toContain('STATUS:CANCELLED');
      expect(lines).toContain('UID:booking-11111111-1111-4111-8111-111111111111@co-space.local');
    });

    it('omits LOCATION and address line when address is empty and rejects invalid range', () => {
      const ics = buildBookingIcs({
        ...baseInput,
        address: '   ',
        method: 'PUBLISH',
        sequence: 0,
      });
      const lines = unfoldIcsLines(ics);
      expect(lines.some((l) => l.startsWith('LOCATION:'))).toBe(false);
      expect(lines).toContain(
        'DESCRIPTION:Mã đặt phòng: CS-20261025-ABCD\\nPhòng: Phòng Hội Thảo\\, Tầng 3\\; Alpha',
      );

      expect(() =>
        buildBookingIcs({
          ...baseInput,
          endTime: baseInput.startTime,
          method: 'PUBLISH',
          sequence: 0,
        }),
      ).toThrow('Invalid ICS time range');
    });
  });

  describe('buildBookingSeriesIcs', () => {
    const seriesBase = {
      seriesId: '22222222-2222-4222-8222-222222222222',
      roomId: 'room-a',
      roomName: 'Phòng Định Kỳ Alpha',
      intervalWeeks: 1,
      requestedOccurrences: 4,
      anchorStartTime: new Date('2026-12-15T02:00:00.000Z'), // 09:00 VN
      anchorEndTime: new Date('2026-12-15T04:00:00.000Z'), // 11:00 VN
      address: 'Tầng 3, 123 Nguyễn Huệ',
      dtStamp: new Date('2026-12-14T00:00:00.000Z'),
    };

    it('emits RRULE, EXDATE for skipped/cancelled occurrences, and RECURRENCE-ID override for moved session', () => {
      const ics = buildBookingSeriesIcs({
        ...seriesBase,
        method: 'REQUEST',
        sequence: 1,
        organizerEmail: 'support@co-space.local',
        attendeeEmail: 'khach@example.com',
        attendeeName: 'Khách Hàng',
        sessions: [
          {
            bookingId: 'b1',
            bookingCode: 'CS-20261215-AA11',
            seriesIndex: 1,
            roomId: 'room-a',
            roomName: 'Phòng Định Kỳ Alpha',
            startTime: new Date('2026-12-15T02:00:00.000Z'),
            endTime: new Date('2026-12-15T04:00:00.000Z'),
            status: 'CONFIRMED',
          },
          // seriesIndex 2 omitted (skipped conflict) -> EXDATE 20261222T090000
          {
            bookingId: 'b3',
            bookingCode: 'CS-20261229-CC33',
            seriesIndex: 3,
            roomId: 'room-b',
            roomName: 'Phòng Beta',
            startTime: new Date('2026-12-29T03:00:00.000Z'), // moved to 10:00-12:00 VN
            endTime: new Date('2026-12-29T05:00:00.000Z'),
            status: 'CONFIRMED',
          },
          {
            bookingId: 'b4',
            bookingCode: 'CS-20270105-DD44',
            seriesIndex: 4,
            roomId: 'room-a',
            roomName: 'Phòng Định Kỳ Alpha',
            startTime: new Date('2027-01-05T02:00:00.000Z'),
            endTime: new Date('2027-01-05T04:00:00.000Z'),
            status: 'CANCELLED', // cancelled -> EXDATE 20270105T090000
          },
        ],
      });

      const rawLines = ics.split('\r\n').slice(0, -1);
      for (const raw of rawLines) {
        expect(Buffer.byteLength(raw, 'utf8')).toBeLessThanOrEqual(75);
      }

      const lines = unfoldIcsLines(ics);
      expect(lines).toContain('METHOD:REQUEST');
      expect(lines).toContain(
        'UID:booking-series-22222222-2222-4222-8222-222222222222@co-space.local',
      );
      expect(lines).toContain('RRULE:FREQ=WEEKLY;INTERVAL=1;COUNT=4');
      expect(lines).toContain('EXDATE;TZID=Asia/Ho_Chi_Minh:20261222T090000,20270105T090000');
      expect(lines).toContain('RECURRENCE-ID;TZID=Asia/Ho_Chi_Minh:20261229T090000');
      expect(lines).toContain('DTSTART;TZID=Asia/Ho_Chi_Minh:20261229T100000');
      expect(lines).toContain('SUMMARY:[Co-Space] Phòng Beta (CS-20261229-CC33)');
    });

    it('emits METHOD:CANCEL and STATUS:CANCELLED when entire series is cancelled', () => {
      const ics = buildBookingSeriesIcs({
        ...seriesBase,
        method: 'CANCEL',
        sequence: 2,
        sessions: [
          {
            bookingId: 'b1',
            bookingCode: 'CS-20261215-AA11',
            seriesIndex: 1,
            roomId: 'room-a',
            roomName: 'Phòng Định Kỳ Alpha',
            startTime: new Date('2026-12-15T02:00:00.000Z'),
            endTime: new Date('2026-12-15T04:00:00.000Z'),
            status: 'CANCELLED',
          },
        ],
      });

      const lines = unfoldIcsLines(ics);
      expect(lines).toContain('METHOD:CANCEL');
      expect(lines).toContain('STATUS:CANCELLED');
      expect(lines.some((l) => l.startsWith('EXDATE'))).toBe(false);
    });
  });
});
