import { ENV } from '../config/env.config.js';
import type { VnpayConfig } from '../config/vnpay.config.js';
import { AppError } from '../utils/error.util.js';
import {
  paymentIntentRepository,
  type PaymentIntentRepository,
  type VerifyVnpayReturnResult,
} from '../repositories/payment-intent.repository.js';
import {
  buildVnpayPaymentUrl,
  formatVnpayDate,
  isValidVnpayAmountString,
  redactVnpayParams,
  toStringRecord,
  toVnpayAmount,
  verifyVnpaySignature,
  type VnpayParams,
} from '../utils/vnpay.util.js';
import { emailOutboxService, type EmailOutboxService } from './email-outbox.service.js';

export interface CreateVnpayIntentResult {
  paymentUrl: string;
  txnRef: string;
  amount: string;
  expiresAt: string;
  reused: boolean;
}

export interface VnpayIpnResponse {
  RspCode: '00' | '01' | '02' | '04' | '97' | '99';
  Message: string;
}

function normalizeClientIp(rawIp: string | undefined): string {
  if (!rawIp) return '127.0.0.1';
  if (rawIp === '::1') return '127.0.0.1';
  if (rawIp.startsWith('::ffff:')) return rawIp.slice(7);
  return rawIp.slice(0, 45);
}

export class VnpayService {
  constructor(
    private readonly repo: PaymentIntentRepository = paymentIntentRepository,
    private readonly emailOutbox: Pick<EmailOutboxService, 'kick'> = emailOutboxService,
    private readonly getConfig: () => VnpayConfig | null = () => ENV.VNPAY,
  ) {}

  private requireConfig(): VnpayConfig {
    const config = this.getConfig();
    if (!config) {
      throw new AppError(
        'ONLINE_PAYMENT_DISABLED',
        'Thanh toán trực tuyến VNPay chưa được kích hoạt',
        503,
      );
    }
    return config;
  }

  async createPaymentIntent(
    userId: string,
    bookingId: string,
    clientIp?: string,
    clock: (() => Date) | Date = () => new Date(),
  ): Promise<CreateVnpayIntentResult> {
    const config = this.requireConfig();
    const intent = await this.repo.createOrReuseForCustomer(userId, bookingId, clock);

    const vnpParams: VnpayParams = {
      vnp_Version: '2.1.0',
      vnp_Command: 'pay',
      vnp_TmnCode: config.tmnCode,
      vnp_Locale: 'vn',
      vnp_CurrCode: 'VND',
      vnp_TxnRef: intent.txnRef,
      vnp_OrderInfo: `Thanh toan dat phong ${intent.bookingCode}`,
      vnp_OrderType: 'other',
      vnp_Amount: toVnpayAmount(intent.amount),
      vnp_ReturnUrl: config.returnUrl,
      vnp_IpAddr: normalizeClientIp(clientIp),
      vnp_CreateDate: formatVnpayDate(intent.createdAt),
      vnp_ExpireDate: formatVnpayDate(intent.expiresAt),
    };

    const paymentUrl = buildVnpayPaymentUrl(config.paymentUrl, vnpParams, config.hashSecret);

    return {
      paymentUrl,
      txnRef: intent.txnRef,
      amount: intent.amount.toFixed(2),
      expiresAt: intent.expiresAt.toISOString(),
      reused: intent.reused,
    };
  }

  async handleIpn(
    rawQuery: Record<string, unknown>,
    clock: (() => Date) | Date = () => new Date(),
  ): Promise<VnpayIpnResponse> {
    const config = this.getConfig();
    if (!config) {
      return { RspCode: '99', Message: 'VNPay not configured' };
    }

    const params = toStringRecord(rawQuery);
    if (!verifyVnpaySignature(params, config.hashSecret)) {
      return { RspCode: '97', Message: 'Invalid signature' };
    }

    if (params.vnp_TmnCode !== config.tmnCode) {
      return { RspCode: '99', Message: 'Invalid merchant code' };
    }

    const txnRef = params.vnp_TxnRef;
    const rawAmount = params.vnp_Amount;
    const responseCode = params.vnp_ResponseCode;
    if (!txnRef || !isValidVnpayAmountString(rawAmount) || !responseCode) {
      return { RspCode: '99', Message: 'Missing required parameters' };
    }

    try {
      const result = await this.repo.processVnpayIpn(
        {
          txnRef,
          rawAmount,
          responseCode,
          transactionStatus: params.vnp_TransactionStatus,
          providerTxnNo: params.vnp_TransactionNo,
          bankCode: params.vnp_BankCode,
        },
        clock,
      );

      if (result.shouldKickOutbox) {
        this.emailOutbox.kick();
      }

      return { RspCode: result.rspCode, Message: result.message };
    } catch (err) {
      console.error('[VnpayService] IPN processing failed', {
        txnRef,
        params: redactVnpayParams(params),
        error: err instanceof Error ? err.message : 'unknown',
      });
      return { RspCode: '99', Message: 'Unknown error' };
    }
  }

  async verifyReturn(
    userId: string,
    rawParams: Record<string, string>,
  ): Promise<VerifyVnpayReturnResult> {
    const config = this.requireConfig();

    if (!verifyVnpaySignature(rawParams, config.hashSecret)) {
      throw new AppError('INVALID_VNPAY_SIGNATURE', 'Chữ ký phản hồi từ VNPay không hợp lệ', 400);
    }

    if (rawParams.vnp_TmnCode !== config.tmnCode) {
      throw new AppError('INVALID_VNPAY_SIGNATURE', 'Mã merchant VNPay không khớp', 400);
    }

    const rawAmount = rawParams.vnp_Amount;
    if (!isValidVnpayAmountString(rawAmount)) {
      throw new AppError('INVALID_PAYMENT_AMOUNT', 'Số tiền giao dịch không hợp lệ', 400);
    }

    return this.repo.verifyReturnForCustomer(userId, {
      txnRef: rawParams.vnp_TxnRef,
      rawAmount,
      responseCode: rawParams.vnp_ResponseCode ?? '99',
      transactionStatus: rawParams.vnp_TransactionStatus,
      providerTxnNo: rawParams.vnp_TransactionNo,
      bankCode: rawParams.vnp_BankCode,
    });
  }
}

export const vnpayService = new VnpayService();
