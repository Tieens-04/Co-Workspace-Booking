import { Request, Response, NextFunction } from 'express';
import { sendSuccess } from '../utils/response.util.js';
import { vnpayService, type VnpayService } from '../services/vnpay.service.js';
import type { VnpayReturnBodyInput } from '../validators/vnpay.validator.js';

export class VnpayController {
  constructor(private readonly service: VnpayService = vnpayService) {}

  createPaymentIntent = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const userId = req.user!.sub;
      const { id: bookingId } = req.params;
      const result = await this.service.createPaymentIntent(
        userId,
        bookingId,
        req.ip || req.socket.remoteAddress,
      );
      return sendSuccess(res, result, 'Khởi tạo phiên thanh toán VNPay thành công', 201);
    } catch (err) {
      return next(err);
    }
  };

  handleIpn = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await this.service.handleIpn(req.query as Record<string, unknown>);
      return res.status(200).json(result);
    } catch (err) {
      return next(err);
    }
  };

  verifyReturn = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const userId = req.user!.sub;
      const body = req.body as VnpayReturnBodyInput;
      const result = await this.service.verifyReturn(userId, body);
      return sendSuccess(res, result, 'Xác thực kết quả thanh toán VNPay thành công', 200);
    } catch (err) {
      return next(err);
    }
  };
}

export const vnpayController = new VnpayController();
