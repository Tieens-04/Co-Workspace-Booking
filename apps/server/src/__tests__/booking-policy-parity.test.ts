import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  ADVANCE_NOTICE_MINUTES,
  CANCELLATION_MIN_LEAD_MINUTES,
  CLOSING_HOUR,
  MAX_DURATION_MINUTES,
  MIN_DURATION_MINUTES,
  OPENING_HOUR,
  RESCHEDULE_MIN_LEAD_MINUTES,
  validateBookingTime,
  validateCustomerCancellationTime,
} from '../utils/booking-time.util.js';
import { CURRENT_TERMS_VERSION, DEFAULT_CONTACT_CONFIG } from '../config/contact.config.js';

// The client mirrors these rules for early feedback; the server stays authoritative.
const clientSource = readFileSync(
  fileURLToPath(new URL('../../../client/src/utils/bookingTime.ts', import.meta.url)),
  'utf8',
);
const clientSiteConfigSource = readFileSync(
  fileURLToPath(new URL('../../../client/src/services/site-config.api.ts', import.meta.url)),
  'utf8',
);
const seedSource = readFileSync(
  fileURLToPath(new URL('../../prisma/seed.ts', import.meta.url)),
  'utf8',
);
const clientConstFrom = (source: string, name: string): string => {
  const match = new RegExp(`export const ${name} =\\s*([^;]+);`).exec(source);
  if (!match) throw new Error(`client constant ${name} not found`);
  return match[1].trim();
};
const clientConst = (name: string): string => clientConstFrom(clientSource, name);
const minutesOf = (expr: string): number => {
  // Supports the literal forms used in bookingTime.ts: `60`, `30 * 60 * 1000`, `'07:00'`.
  const time = /^'(\d{2}):(\d{2})'$/.exec(expr);
  if (time) return Number(time[1]) * 60 + Number(time[2]);
  return expr.split('*').reduce((acc, part) => acc * Number(part.trim()), 1);
};

const at = (iso: string) => new Date(iso);

describe('Booking policy parity FE/BE and canonical values (CWB-62)', () => {
  it('uses the canonical 30-minute slot, 1h minimum, 8h maximum and 30-minute lead time', () => {
    expect(MIN_DURATION_MINUTES).toBe(60);
    expect(MAX_DURATION_MINUTES).toBe(480);
    expect(ADVANCE_NOTICE_MINUTES).toBe(30);
    expect(CANCELLATION_MIN_LEAD_MINUTES).toBe(60);
    expect([OPENING_HOUR, CLOSING_HOUR]).toEqual([7, 22]);
  });

  it('keeps client constants identical to the server rules', () => {
    expect(minutesOf(clientConst('SLOT_DURATION_MINUTES'))).toBe(30);
    expect(minutesOf(clientConst('MIN_DURATION_MINUTES'))).toBe(MIN_DURATION_MINUTES);
    expect(minutesOf(clientConst('MAX_DURATION_MINUTES'))).toBe(MAX_DURATION_MINUTES);
    expect(minutesOf(clientConst('MIN_LEAD_TIME_MS')) / 60000).toBe(ADVANCE_NOTICE_MINUTES);
    expect(minutesOf(clientConst('OPENING_TIME'))).toBe(OPENING_HOUR * 60);
    expect(minutesOf(clientConst('CLOSING_TIME'))).toBe(CLOSING_HOUR * 60);
    expect(clientConst('VIETNAM_TIMEZONE')).toBe("'Asia/Ho_Chi_Minh'");
    expect(Number(clientConst('DEFAULT_MAX_ADVANCE_DAYS'))).toBe(60);
    expect(clientConstFrom(clientSiteConfigSource, 'DEFAULT_CONTACT_ADDRESS')).toBe(
      `'${DEFAULT_CONTACT_CONFIG.address}'`,
    );
    expect(clientConstFrom(clientSiteConfigSource, 'DEFAULT_CONTACT_HOTLINE')).toBe(
      `'${DEFAULT_CONTACT_CONFIG.hotline}'`,
    );
    expect(clientConstFrom(clientSiteConfigSource, 'DEFAULT_CONTACT_EMAIL')).toBe(
      `'${DEFAULT_CONTACT_CONFIG.email}'`,
    );
    expect(clientConstFrom(clientSiteConfigSource, 'DEFAULT_CONTACT_MAPS_URL')).toBe(
      `'${DEFAULT_CONTACT_CONFIG.mapsUrl}'`,
    );
    expect(clientConstFrom(clientSiteConfigSource, 'CURRENT_TERMS_VERSION')).toBe(
      `'${CURRENT_TERMS_VERSION}'`,
    );
    expect(
      Number(clientConstFrom(clientSiteConfigSource, 'DEFAULT_CANCELLATION_MIN_LEAD_MINUTES')),
    ).toBe(CANCELLATION_MIN_LEAD_MINUTES);
    expect(
      Number(clientConstFrom(clientSiteConfigSource, 'DEFAULT_RESCHEDULE_MIN_LEAD_MINUTES')),
    ).toBe(RESCHEDULE_MIN_LEAD_MINUTES);
    expect(Number(clientConstFrom(clientSiteConfigSource, 'DEFAULT_MAX_ACTIVE_BOOKINGS'))).toBe(5);
    const seedVersionMatch = /const SEEDED_TERMS_VERSION =\s*([^;]+);/.exec(seedSource);
    expect(seedVersionMatch?.[1].trim()).toBe(`'${CURRENT_TERMS_VERSION}'`);
  });

  it('rejects the superseded 4h maximum only above 8h and the 2h cancellation only below 1h', () => {
    const now = at('2026-11-02T00:00:00.000Z'); // 07:00 Vietnam
    // 6h and exactly 8h were invalid under the old 4h rule; both are valid now.
    expect(() =>
      validateBookingTime(at('2026-11-02T02:00:00.000Z'), at('2026-11-02T08:00:00.000Z'), now),
    ).not.toThrow();
    expect(() =>
      validateBookingTime(at('2026-11-02T02:00:00.000Z'), at('2026-11-02T10:00:00.000Z'), now),
    ).not.toThrow();
    expect(() =>
      validateBookingTime(at('2026-11-02T02:00:00.000Z'), at('2026-11-02T10:30:00.000Z'), now),
    ).toThrow(expect.objectContaining({ code: 'MAX_DURATION' }));

    const start = at('2026-11-02T05:00:00.000Z');
    // 90 minutes was rejected under the old 2h rule; exactly 60 minutes is the new boundary.
    expect(() =>
      validateCustomerCancellationTime(start, at('2026-11-02T03:30:00.000Z')),
    ).not.toThrow();
    expect(() =>
      validateCustomerCancellationTime(start, at('2026-11-02T04:00:00.000Z')),
    ).not.toThrow();
    expect(() => validateCustomerCancellationTime(start, at('2026-11-02T04:01:00.000Z'))).toThrow(
      expect.objectContaining({ code: 'CANCELLATION_POLICY_VIOLATION' }),
    );
  });
});
