import { Request, Response, NextFunction } from 'express';
import { bookingService, BookingService } from '../services/booking.service.js';
import { sendSuccess } from '../utils/response.util.js';
import { parseIdempotencyKey } from '../utils/idempotency.util.js';
import {
  CreateBookingInput,
  CreateBookingSeriesInput,
  GetBookingsQueryInput,
  PreviewBookingSeriesInput,
  RescheduleBookingBodyInput,
  RescheduleBookingSeriesBodyInput,
} from '../validators/booking.validator.js';

export class BookingController {
  constructor(private readonly service: BookingService = bookingService) {}

  createBooking = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const userId = req.user!.sub;
      const body = req.body as CreateBookingInput;
      const key = parseIdempotencyKey(req.get('Idempotency-Key'));
      const { idempotentReplay, ...booking } = await this.service.createBooking(
        userId,
        body,
        new Date(),
        key,
      );
      // A retry with the same key returns the original booking instead of a new one.
      if (idempotentReplay) res.setHeader('Idempotent-Replayed', 'true');
      return sendSuccess(res, booking, 'Đặt phòng thành công', idempotentReplay ? 200 : 201);
    } catch (err) {
      return next(err);
    }
  };

  getBookings = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const userId = req.user!.sub;
      const query = req.query as unknown as GetBookingsQueryInput;
      const result = await this.service.getBookings(userId, query);
      return sendSuccess(res, result, 'Lấy danh sách đặt phòng thành công', 200);
    } catch (err) {
      return next(err);
    }
  };

  getBookingById = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const userId = req.user!.sub;
      const { id } = req.params;
      const result = await this.service.getBookingById(userId, id);
      return sendSuccess(res, result, 'Lấy chi tiết đặt phòng thành công', 200);
    } catch (err) {
      return next(err);
    }
  };

  getBookingCalendarIcs = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const userId = req.user!.sub;
      const { id } = req.params;
      const { filename, content } = await this.service.getBookingCalendarIcs(userId, id);
      res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('Cache-Control', 'no-store');
      return res.status(200).send(content);
    } catch (err) {
      return next(err);
    }
  };

  cancelBooking = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const userId = req.user!.sub;
      const { id } = req.params;
      const result = await this.service.cancelBooking(userId, id);
      return sendSuccess(res, result, 'Hủy đặt phòng thành công', 200);
    } catch (err) {
      return next(err);
    }
  };

  rescheduleBooking = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const userId = req.user!.sub;
      const { id } = req.params;
      const body = req.body as RescheduleBookingBodyInput;
      const result = await this.service.rescheduleBooking(userId, id, body);
      return sendSuccess(res, result, 'Đổi lịch đặt phòng thành công', 200);
    } catch (err) {
      return next(err);
    }
  };

  previewBookingSeries = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = req.body as PreviewBookingSeriesInput;
      const result = await this.service.previewBookingSeries(body);
      return sendSuccess(res, result, 'Xem trước lịch định kỳ thành công', 200);
    } catch (err) {
      return next(err);
    }
  };

  createBookingSeries = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const userId = req.user!.sub;
      const body = req.body as CreateBookingSeriesInput;
      const key = parseIdempotencyKey(req.get('Idempotency-Key'));
      const { idempotentReplay, ...series } = await this.service.createBookingSeries(
        userId,
        body,
        key,
      );
      if (idempotentReplay) res.setHeader('Idempotent-Replayed', 'true');
      return sendSuccess(res, series, 'Đặt lịch định kỳ thành công', idempotentReplay ? 200 : 201);
    } catch (err) {
      return next(err);
    }
  };

  getBookingSeriesById = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const userId = req.user!.sub;
      const { seriesId } = req.params;
      const result = await this.service.getBookingSeriesById(userId, seriesId);
      return sendSuccess(res, result, 'Lấy chi tiết chuỗi đặt phòng thành công', 200);
    } catch (err) {
      return next(err);
    }
  };

  getBookingSeriesCalendarIcs = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const userId = req.user!.sub;
      const { seriesId } = req.params;
      const { filename, content } = await this.service.getBookingSeriesCalendarIcs(
        userId,
        seriesId,
      );
      res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('Cache-Control', 'no-store');
      return res.status(200).send(content);
    } catch (err) {
      return next(err);
    }
  };

  cancelBookingSeries = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const userId = req.user!.sub;
      const { seriesId } = req.params;
      const result = await this.service.cancelBookingSeries(userId, seriesId);
      return sendSuccess(res, result, 'Hủy các buổi còn lại trong chuỗi thành công', 200);
    } catch (err) {
      return next(err);
    }
  };

  rescheduleBookingSeries = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const userId = req.user!.sub;
      const { seriesId } = req.params;
      const body = req.body as RescheduleBookingSeriesBodyInput;
      const result = await this.service.rescheduleBookingSeries(userId, seriesId, body);
      return sendSuccess(res, result, 'Đổi lịch chuỗi đặt phòng thành công', 200);
    } catch (err) {
      return next(err);
    }
  };
}

export const bookingController = new BookingController();
