import { describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import app from '../app.js';
import { ENV } from '../config/env.config.js';
import { CURRENT_TERMS_VERSION } from '../config/contact.config.js';

vi.mock('../utils/prisma.util.js', () => ({ default: {}, prisma: {} }));

describe('GET /api/v1/site-config (CWB-101)', () => {
  it('returns public venue contact details and booking policy without authentication', async () => {
    const res = await request(app).get('/api/v1/site-config');

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data).toEqual({
      contact: {
        address: ENV.CONTACT.address,
        hotline: ENV.CONTACT.hotline,
        email: ENV.CONTACT.email,
        mapsUrl: ENV.CONTACT.mapsUrl,
        openingTime: '07:00',
        closingTime: '22:00',
        timezone: 'Asia/Ho_Chi_Minh',
      },
      bookingPolicy: {
        slotDurationMinutes: 30,
        minDurationMinutes: 60,
        maxDurationMinutes: 480,
        advanceNoticeMinutes: 30,
        cancellationMinLeadMinutes: 60,
        rescheduleMinLeadMinutes: 60,
        maxAdvanceDays: ENV.BOOKING_MAX_ADVANCE_DAYS,
        maxActiveBookingsPerCustomer: ENV.BOOKING_MAX_ACTIVE_PER_CUSTOMER,
        termsVersion: CURRENT_TERMS_VERSION,
      },
      onlinePayment: {
        enabled: Boolean(ENV.VNPAY),
        provider: ENV.VNPAY ? 'VNPAY' : null,
      },
    });
  });
});
