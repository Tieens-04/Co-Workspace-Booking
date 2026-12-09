import { describe, it, expect } from 'vitest';
import { generateSeriesOccurrences, shiftBookingOccurrence } from '../utils/booking-series.util.js';

describe('booking-series.util', () => {
  describe('generateSeriesOccurrences', () => {
    it('generates weekly (interval=1) occurrences with exact 7-day cadence', () => {
      const start = new Date('2026-12-15T02:00:00.000Z'); // 09:00 VN
      const end = new Date('2026-12-15T04:00:00.000Z'); // 11:00 VN
      const list = generateSeriesOccurrences(start, end, 1, 4);

      expect(list).toHaveLength(4);
      expect(list.map((o) => o.seriesIndex)).toEqual([1, 2, 3, 4]);
      expect(list[0].startDate.toISOString()).toBe('2026-12-15T02:00:00.000Z');
      expect(list[1].startDate.toISOString()).toBe('2026-12-22T02:00:00.000Z');
      expect(list[2].startDate.toISOString()).toBe('2026-12-29T02:00:00.000Z');
      expect(list[3].startDate.toISOString()).toBe('2027-01-05T02:00:00.000Z');
      expect(list[3].endDate.toISOString()).toBe('2027-01-05T04:00:00.000Z');
    });

    it('generates biweekly (interval=2) occurrences with exact 14-day cadence', () => {
      const start = new Date('2026-12-15T07:00:00.000Z'); // 14:00 VN
      const end = new Date('2026-12-15T08:30:00.000Z'); // 15:30 VN
      const list = generateSeriesOccurrences(start, end, 2, 3);

      expect(list.map((o) => o.startDate.toISOString())).toEqual([
        '2026-12-15T07:00:00.000Z',
        '2026-12-29T07:00:00.000Z',
        '2027-01-12T07:00:00.000Z',
      ]);
    });
  });

  describe('shiftBookingOccurrence', () => {
    it('shifts Vietnam calendar date by dayOffset and sets exact HH:mm Vietnam wall clock', () => {
      // 2026-12-15 09:00 VN = 02:00Z
      const existing = new Date('2026-12-15T02:00:00.000Z');
      const shifted = shiftBookingOccurrence(existing, 2, '14:30', '16:30');
      expect(shifted.startDate.toISOString()).toBe('2026-12-17T07:30:00.000Z');
      expect(shifted.endDate.toISOString()).toBe('2026-12-17T09:30:00.000Z');
    });

    it('handles negative dayOffset across month boundaries in Vietnam timezone', () => {
      // 2027-01-01 00:30 VN = 2026-12-31 17:30Z
      const existing = new Date('2026-12-31T17:30:00.000Z');
      const shifted = shiftBookingOccurrence(existing, -1, '08:00', '10:00');
      expect(shifted.startDate.toISOString()).toBe('2026-12-31T01:00:00.000Z');
      expect(shifted.endDate.toISOString()).toBe('2026-12-31T03:00:00.000Z');
    });
  });
});
