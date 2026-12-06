import { z } from 'zod';

export const paymentIntentBookingParamsSchema = z
  .object({
    id: z.string().uuid('ID đặt phòng không đúng định dạng UUID'),
  })
  .strict();

export const vnpayReturnBodySchema = z
  .record(
    z.string().max(64, 'Tên tham số không hợp lệ'),
    z.string().max(1000, 'Giá trị tham số không hợp lệ'),
  )
  .refine(
    (params) =>
      typeof params.vnp_TxnRef === 'string' &&
      params.vnp_TxnRef.length > 0 &&
      typeof params.vnp_SecureHash === 'string' &&
      params.vnp_SecureHash.length > 0,
    { message: 'Thiếu tham số xác thực VNPay (vnp_TxnRef hoặc vnp_SecureHash)' },
  );

export type VnpayReturnBodyInput = z.infer<typeof vnpayReturnBodySchema>;
