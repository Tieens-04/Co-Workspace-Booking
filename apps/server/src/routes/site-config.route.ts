import { Router } from 'express';
import { ENV } from '../config/env.config.js';
import { CURRENT_TERMS_VERSION } from '../config/contact.config.js';
import {
  ADVANCE_NOTICE_MINUTES,
  CANCELLATION_MIN_LEAD_MINUTES,
  CLOSING_HOUR,
  MAX_DURATION_MINUTES,
  MIN_DURATION_MINUTES,
  OPENING_HOUR,
  RESCHEDULE_MIN_LEAD_MINUTES,
  SLOT_DURATION_MINUTES,
  VIETNAM_TIMEZONE,
} from '../utils/booking-time.util.js';
import { sendSuccess } from '../utils/response.util.js';

const siteConfigRouter = Router();

const formatHour = (hour: number): string => `${String(hour).padStart(2, '0')}:00`;

siteConfigRouter.get('/', (_req, res) => {
  res.setHeader('Cache-Control', 'public, max-age=60');
  return sendSuccess(
    res,
    {
      contact: {
        address: ENV.CONTACT.address,
        hotline: ENV.CONTACT.hotline,
        email: ENV.CONTACT.email,
        mapsUrl: ENV.CONTACT.mapsUrl,
        openingTime: formatHour(OPENING_HOUR),
        closingTime: formatHour(CLOSING_HOUR),
        timezone: VIETNAM_TIMEZONE,
      },
      bookingPolicy: {
        slotDurationMinutes: SLOT_DURATION_MINUTES,
        minDurationMinutes: MIN_DURATION_MINUTES,
        maxDurationMinutes: MAX_DURATION_MINUTES,
        advanceNoticeMinutes: ADVANCE_NOTICE_MINUTES,
        cancellationMinLeadMinutes: CANCELLATION_MIN_LEAD_MINUTES,
        rescheduleMinLeadMinutes: RESCHEDULE_MIN_LEAD_MINUTES,
        maxAdvanceDays: ENV.BOOKING_MAX_ADVANCE_DAYS,
        maxActiveBookingsPerCustomer: ENV.BOOKING_MAX_ACTIVE_PER_CUSTOMER,
        termsVersion: CURRENT_TERMS_VERSION,
      },
      onlinePayment: {
        enabled: Boolean(ENV.VNPAY),
        provider: ENV.VNPAY ? 'VNPAY' : null,
      },
    },
    'Lấy cấu hình công khai thành công',
    200,
  );
});

export default siteConfigRouter;
