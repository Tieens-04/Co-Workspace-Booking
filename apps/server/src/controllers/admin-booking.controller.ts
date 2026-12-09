import { Request, Response, NextFunction } from 'express';
import { adminBookingService, AdminBookingService } from '../services/admin-booking.service.js';
import { sendSuccess } from '../utils/response.util.js';
import { auditActorOf } from '../utils/audit-actor.util.js';
import { parseIdempotencyKey } from '../utils/idempotency.util.js';
import {
  GetAdminBookingsQueryInput,
  CreateAdminCustomerBookingInput,
  CreateGuestBookingInput,
  ConfirmPaymentParamsInput,
  ConfirmPaymentBodyInput,
  RefundBookingParamsInput,
  RefundBookingBodyInput,
  AdminCancelBookingParamsInput,
  AdminCancelBookingBodyInput,
  CompleteBookingParamsInput,
  CheckInBookingParamsInput,
  MarkNoShowParamsInput,
  AdminRescheduleBookingParamsInput,
  AdminRescheduleBookingBodyInput,
  GetRevenueQueryInput,
  PreviewAdminBookingSeriesInput,
  CreateAdminCustomerBookingSeriesInput,
  CreateAdminGuestBookingSeriesInput,
  AdminBookingSeriesParamsInput,
  AdminCancelBookingSeriesBodyInput,
  AdminRescheduleBookingSeriesBodyInput,
} from '../validators/admin-booking.validator.js';

export class AdminBookingController {
  constructor(private readonly service: AdminBookingService = adminBookingService) {}

  getBookings = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const query = req.query as unknown as GetAdminBookingsQueryInput;
      const data = await this.service.getBookings(query);
      return sendSuccess(res, data, 'Lấy danh sách đặt phòng thành công', 200);
    } catch (err) {
      return next(err);
    }
  };

  createCustomerBooking = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = req.body as CreateAdminCustomerBookingInput;
      const key = parseIdempotencyKey(req.get('Idempotency-Key'));
      const { idempotentReplay, ...data } = await this.service.createCustomerBooking(
        body,
        new Date(),
        key ? { adminId: req.user!.sub, idempotencyKey: key } : undefined,
        auditActorOf(req),
      );
      if (idempotentReplay) res.setHeader('Idempotent-Replayed', 'true');
      return sendSuccess(
        res,
        data,
        'Đặt phòng hộ khách hàng thành công',
        idempotentReplay ? 200 : 201,
      );
    } catch (err) {
      return next(err);
    }
  };

  createGuestBooking = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = req.body as CreateGuestBookingInput;
      const key = parseIdempotencyKey(req.get('Idempotency-Key'));
      const { idempotentReplay, ...data } = await this.service.createGuestBooking(
        body,
        new Date(),
        key ? { adminId: req.user!.sub, idempotencyKey: key } : undefined,
        auditActorOf(req),
      );
      if (idempotentReplay) res.setHeader('Idempotent-Replayed', 'true');
      return sendSuccess(
        res,
        data,
        'Đặt phòng cho khách vãng lai thành công',
        idempotentReplay ? 200 : 201,
      );
    } catch (err) {
      return next(err);
    }
  };

  recordRefund = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { id } = req.params as unknown as RefundBookingParamsInput;
      const body = req.body as RefundBookingBodyInput;
      const data = await this.service.recordRefund(id, body, auditActorOf(req));
      return sendSuccess(res, data, 'Ghi nhận hoàn tiền thành công', 200);
    } catch (err) {
      return next(err);
    }
  };

  confirmPayment = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { id } = req.params as unknown as ConfirmPaymentParamsInput;
      const { paymentMethod } = req.body as ConfirmPaymentBodyInput;
      const data = await this.service.confirmPayment(id, paymentMethod, auditActorOf(req));
      return sendSuccess(res, data, 'Xác nhận thanh toán thành công', 200);
    } catch (err) {
      return next(err);
    }
  };

  cancelBooking = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { id } = req.params as unknown as AdminCancelBookingParamsInput;
      const { reason } = req.body as AdminCancelBookingBodyInput;
      const data = await this.service.cancelBooking(id, reason, auditActorOf(req));
      return sendSuccess(res, data, 'Hủy đơn đặt phòng thành công', 200);
    } catch (err) {
      return next(err);
    }
  };

  checkInBooking = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { id } = req.params as unknown as CheckInBookingParamsInput;
      const data = await this.service.checkInBooking(id, auditActorOf(req));
      return sendSuccess(res, data, 'Check-in thành công', 200);
    } catch (err) {
      return next(err);
    }
  };

  completeBooking = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { id } = req.params as unknown as CompleteBookingParamsInput;
      const data = await this.service.completeBooking(id, auditActorOf(req));
      return sendSuccess(res, data, 'Hoàn tất đơn đặt phòng thành công', 200);
    } catch (err) {
      return next(err);
    }
  };

  markNoShow = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { id } = req.params as unknown as MarkNoShowParamsInput;
      const data = await this.service.markNoShow(id, auditActorOf(req));
      return sendSuccess(res, data, 'Đánh dấu khách không đến thành công', 200);
    } catch (err) {
      return next(err);
    }
  };

  rescheduleBooking = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { id } = req.params as unknown as AdminRescheduleBookingParamsInput;
      const body = req.body as AdminRescheduleBookingBodyInput;
      const data = await this.service.rescheduleBooking(id, body, auditActorOf(req));
      return sendSuccess(res, data, 'Đổi lịch đặt phòng thành công', 200);
    } catch (err) {
      return next(err);
    }
  };

  getRevenue = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const query = req.query as unknown as GetRevenueQueryInput;
      const data = await this.service.getRevenue(query);
      return sendSuccess(res, data, 'Lấy báo cáo doanh thu thành công', 200);
    } catch (err) {
      return next(err);
    }
  };

  previewBookingSeries = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = req.body as PreviewAdminBookingSeriesInput;
      const data = await this.service.previewBookingSeries(body);
      return sendSuccess(res, data, 'Xem trước lịch định kỳ thành công', 200);
    } catch (err) {
      return next(err);
    }
  };

  createCustomerBookingSeries = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = req.body as CreateAdminCustomerBookingSeriesInput;
      const key = parseIdempotencyKey(req.get('Idempotency-Key'));
      const { idempotentReplay, ...data } = await this.service.createCustomerBookingSeries(
        body,
        key ? { adminId: req.user!.sub, idempotencyKey: key } : undefined,
        auditActorOf(req),
      );
      if (idempotentReplay) res.setHeader('Idempotent-Replayed', 'true');
      return sendSuccess(
        res,
        data,
        'Đặt lịch định kỳ hộ khách hàng thành công',
        idempotentReplay ? 200 : 201,
      );
    } catch (err) {
      return next(err);
    }
  };

  createGuestBookingSeries = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = req.body as CreateAdminGuestBookingSeriesInput;
      const key = parseIdempotencyKey(req.get('Idempotency-Key'));
      const { idempotentReplay, ...data } = await this.service.createGuestBookingSeries(
        body,
        key ? { adminId: req.user!.sub, idempotencyKey: key } : undefined,
        auditActorOf(req),
      );
      if (idempotentReplay) res.setHeader('Idempotent-Replayed', 'true');
      return sendSuccess(
        res,
        data,
        'Đặt lịch định kỳ cho khách vãng lai thành công',
        idempotentReplay ? 200 : 201,
      );
    } catch (err) {
      return next(err);
    }
  };

  getBookingSeriesById = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { seriesId } = req.params as unknown as AdminBookingSeriesParamsInput;
      const data = await this.service.getBookingSeriesById(seriesId);
      return sendSuccess(res, data, 'Lấy chi tiết chuỗi đặt phòng thành công', 200);
    } catch (err) {
      return next(err);
    }
  };

  getBookingSeriesCalendarIcs = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { seriesId } = req.params as unknown as AdminBookingSeriesParamsInput;
      const { filename, content } = await this.service.getBookingSeriesCalendarIcs(seriesId);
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
      const { seriesId } = req.params as unknown as AdminBookingSeriesParamsInput;
      const { reason } = req.body as AdminCancelBookingSeriesBodyInput;
      const data = await this.service.cancelBookingSeries(seriesId, reason, auditActorOf(req));
      return sendSuccess(res, data, 'Hủy các buổi còn lại trong chuỗi thành công', 200);
    } catch (err) {
      return next(err);
    }
  };

  rescheduleBookingSeries = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { seriesId } = req.params as unknown as AdminBookingSeriesParamsInput;
      const body = req.body as AdminRescheduleBookingSeriesBodyInput;
      const data = await this.service.rescheduleBookingSeries(seriesId, body, auditActorOf(req));
      return sendSuccess(res, data, 'Đổi lịch chuỗi đặt phòng thành công', 200);
    } catch (err) {
      return next(err);
    }
  };
}

export const adminBookingController = new AdminBookingController();
