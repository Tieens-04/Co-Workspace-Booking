import { Router } from 'express';
import { bookingController } from '../controllers/booking.controller.js';
import { vnpayController } from '../controllers/vnpay.controller.js';
import { validateBody, validateQuery, validateParams } from '../middlewares/validate.middleware.js';
import {
  createBookingSchema,
  createBookingSeriesSchema,
  previewBookingSeriesSchema,
  bookingSeriesParamsSchema,
  bookingSeriesEmptyQuerySchema,
  bookingSeriesEmptyBodySchema,
  rescheduleBookingSeriesBodySchema,
  getBookingsQuerySchema,
  getBookingByIdParamsSchema,
  getBookingByIdQuerySchema,
  cancelBookingParamsSchema,
  cancelBookingQuerySchema,
  cancelBookingBodySchema,
  rescheduleBookingParamsSchema,
  rescheduleBookingQuerySchema,
  rescheduleBookingBodySchema,
} from '../validators/booking.validator.js';
import { paymentIntentBookingParamsSchema } from '../validators/vnpay.validator.js';
import {
  createBookingRateLimiter,
  createPaymentIntentRateLimiter,
} from '../middlewares/rate-limit.middleware.js';

const router = Router();

router.get('/', validateQuery(getBookingsQuerySchema), bookingController.getBookings);
// Recurring series routes MUST stay mounted ahead of /:id so "series" is never captured as :id.
router.post(
  '/series/preview',
  validateBody(previewBookingSeriesSchema),
  bookingController.previewBookingSeries,
);
router.post(
  '/series',
  createBookingRateLimiter,
  validateBody(createBookingSeriesSchema),
  bookingController.createBookingSeries,
);
router.get(
  '/series/:seriesId/calendar.ics',
  validateParams(bookingSeriesParamsSchema),
  validateQuery(bookingSeriesEmptyQuerySchema),
  bookingController.getBookingSeriesCalendarIcs,
);
router.get(
  '/series/:seriesId',
  validateParams(bookingSeriesParamsSchema),
  validateQuery(bookingSeriesEmptyQuerySchema),
  bookingController.getBookingSeriesById,
);
router.patch(
  '/series/:seriesId',
  createBookingRateLimiter,
  validateParams(bookingSeriesParamsSchema),
  validateQuery(bookingSeriesEmptyQuerySchema),
  validateBody(rescheduleBookingSeriesBodySchema),
  bookingController.rescheduleBookingSeries,
);
router.patch(
  '/series/:seriesId/cancel',
  validateParams(bookingSeriesParamsSchema),
  validateQuery(bookingSeriesEmptyQuerySchema),
  validateBody(bookingSeriesEmptyBodySchema),
  bookingController.cancelBookingSeries,
);
router.get(
  '/:id/calendar.ics',
  validateParams(getBookingByIdParamsSchema),
  validateQuery(getBookingByIdQuerySchema),
  bookingController.getBookingCalendarIcs,
);
router.get(
  '/:id',
  validateParams(getBookingByIdParamsSchema),
  validateQuery(getBookingByIdQuerySchema),
  bookingController.getBookingById,
);
// verifyToken runs where this router is mounted, so the limiter keys on the verified user id.
router.post(
  '/',
  createBookingRateLimiter,
  validateBody(createBookingSchema),
  bookingController.createBooking,
);
router.patch(
  '/:id',
  createBookingRateLimiter,
  validateParams(rescheduleBookingParamsSchema),
  validateQuery(rescheduleBookingQuerySchema),
  validateBody(rescheduleBookingBodySchema),
  bookingController.rescheduleBooking,
);
router.patch(
  '/:id/cancel',
  validateParams(cancelBookingParamsSchema),
  validateQuery(cancelBookingQuerySchema),
  validateBody(cancelBookingBodySchema),
  bookingController.cancelBooking,
);
router.post(
  '/:id/payment-intents',
  createPaymentIntentRateLimiter,
  validateParams(paymentIntentBookingParamsSchema),
  vnpayController.createPaymentIntent,
);

export default router;
