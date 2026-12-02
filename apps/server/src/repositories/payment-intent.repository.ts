import {
  BookingStatus,
  PaymentIntentStatus,
  PaymentMethod,
  PaymentStatus,
  Prisma,
  Role,
} from '@prisma/client';
import prisma from '../utils/prisma.util.js';
import { AppError } from '../utils/error.util.js';
import { recordAuditEvent } from './audit.repository.js';
import { enqueueBookingEmail } from './email-outbox.repository.js';
import { generateVnpayTxnRef, toVnpayAmount } from '../utils/vnpay.util.js';

const PAYMENT_INTENT_TTL_MS = 15 * 60 * 1000;
const PAYMENT_INTENT_REUSE_BUFFER_MS = 2 * 60 * 1000;
const VNPAY_IPN_ACTOR = { id: 'system:vnpay-ipn', role: Role.ADMIN } as const;

export interface CreateOrReusePaymentIntentResult {
  bookingId: string;
  bookingCode: string;
  txnRef: string;
  amount: Prisma.Decimal;
  createdAt: Date;
  expiresAt: Date;
  reused: boolean;
}

export interface VnpayIpnInput {
  txnRef: string;
  rawAmount: string;
  responseCode: string;
  transactionStatus?: string;
  providerTxnNo?: string;
  bankCode?: string;
}

export interface VnpayIpnRepoResult {
  rspCode: '00' | '01' | '02' | '04' | '99';
  message: string;
  shouldKickOutbox: boolean;
}

export interface VerifyVnpayReturnInput {
  txnRef: string;
  rawAmount: string;
  responseCode: string;
  transactionStatus?: string;
  providerTxnNo?: string;
  bankCode?: string;
}

export interface VerifyVnpayReturnResult {
  bookingId: string;
  bookingCode: string;
  bookingStatus: BookingStatus;
  paymentStatus: PaymentStatus;
  paymentMethod: PaymentMethod | null;
  paidAt: Date | null;
  intentStatus: PaymentIntentStatus;
  responseCode: string;
}

function isGatewaySuccess(responseCode: string, transactionStatus?: string): boolean {
  return responseCode === '00' && transactionStatus === '00';
}

export class PaymentIntentRepository {
  async createOrReuseForCustomer(
    userId: string,
    bookingId: string,
    clock: (() => Date) | Date = () => new Date(),
  ): Promise<CreateOrReusePaymentIntentResult> {
    return prisma.$transaction(async (tx) => {
      // Lock booking before payment_intents to keep one global lock order with IPN and reschedule.
      const bookingRows = await tx.$queryRaw<
        Array<{
          id: string;
          booking_code: string;
          total_amount: Prisma.Decimal | string | number;
          status: BookingStatus;
          payment_status: PaymentStatus;
        }>
      >(
        Prisma.sql`SELECT id, booking_code, total_amount, status, payment_status FROM bookings WHERE id = ${bookingId} AND user_id = ${userId} FOR UPDATE`,
      );

      if (bookingRows.length === 0) {
        throw new AppError('BOOKING_NOT_FOUND', 'Không tìm thấy đặt phòng', 404);
      }

      const lockedBooking = bookingRows[0];
      if (lockedBooking.status !== BookingStatus.CONFIRMED) {
        throw new AppError(
          'BOOKING_STATE_CONFLICT',
          'Chỉ có thể thanh toán trực tuyến cho đơn đặt phòng đang ở trạng thái đã xác nhận',
          409,
        );
      }
      if (lockedBooking.payment_status !== PaymentStatus.UNPAID) {
        throw new AppError(
          'BOOKING_ALREADY_PAID',
          'Đơn đặt phòng đã được thanh toán hoặc đã xử lý hoàn tiền',
          409,
        );
      }

      const now = typeof clock === 'function' ? clock() : clock;
      const bookingAmount = new Prisma.Decimal(lockedBooking.total_amount);

      const pendingRows = await tx.$queryRaw<
        Array<{
          id: string;
          txn_ref: string;
          amount: Prisma.Decimal | string | number;
          expires_at: Date | string;
          created_at: Date | string;
        }>
      >(
        Prisma.sql`SELECT id, txn_ref, amount, expires_at, created_at FROM payment_intents WHERE booking_id = ${bookingId} AND status = 'PENDING' ORDER BY created_at DESC FOR UPDATE`,
      );

      if (pendingRows.length > 0) {
        const latest = pendingRows[0];
        const latestExpiresAt = new Date(latest.expires_at);
        const latestCreatedAt = new Date(latest.created_at);
        const latestAmount = new Prisma.Decimal(latest.amount);
        const hasEnoughTtl =
          latestExpiresAt.getTime() > now.getTime() + PAYMENT_INTENT_REUSE_BUFFER_MS;

        if (hasEnoughTtl && latestAmount.equals(bookingAmount)) {
          return {
            bookingId: lockedBooking.id,
            bookingCode: lockedBooking.booking_code,
            txnRef: latest.txn_ref,
            amount: latestAmount,
            createdAt: latestCreatedAt,
            expiresAt: latestExpiresAt,
            reused: true,
          };
        }

        await tx.paymentIntent.updateMany({
          where: { bookingId, status: PaymentIntentStatus.PENDING },
          data: { status: PaymentIntentStatus.CANCELLED },
        });
      }

      const expiresAt = new Date(now.getTime() + PAYMENT_INTENT_TTL_MS);
      const txnRef = generateVnpayTxnRef(lockedBooking.booking_code, now);
      const created = await tx.paymentIntent.create({
        data: {
          bookingId,
          provider: 'VNPAY',
          txnRef,
          amount: bookingAmount,
          status: PaymentIntentStatus.PENDING,
          expiresAt,
          createdAt: now,
        },
      });

      return {
        bookingId: lockedBooking.id,
        bookingCode: lockedBooking.booking_code,
        txnRef: created.txnRef,
        amount: created.amount,
        createdAt: created.createdAt,
        expiresAt: created.expiresAt,
        reused: false,
      };
    });
  }

  async processVnpayIpn(
    input: VnpayIpnInput,
    clock: (() => Date) | Date = () => new Date(),
  ): Promise<VnpayIpnRepoResult> {
    const lookup = await prisma.paymentIntent.findUnique({
      where: { txnRef: input.txnRef },
      select: { id: true, bookingId: true },
    });
    if (!lookup) {
      return { rspCode: '01', message: 'Order not found', shouldKickOutbox: false };
    }

    return prisma.$transaction(async (tx) => {
      // Lock booking BEFORE payment_intent so concurrent reschedule/IPN never invert lock order.
      const bookingRows = await tx.$queryRaw<
        Array<{
          id: string;
          booking_code: string;
          user_id: string | null;
          total_amount: Prisma.Decimal | string | number;
          status: BookingStatus;
          payment_status: PaymentStatus;
          payment_method: PaymentMethod | null;
          paid_at: Date | null;
        }>
      >(
        Prisma.sql`SELECT id, booking_code, user_id, total_amount, status, payment_status, payment_method, paid_at FROM bookings WHERE id = ${lookup.bookingId} FOR UPDATE`,
      );

      if (bookingRows.length === 0) {
        return { rspCode: '01', message: 'Order not found', shouldKickOutbox: false };
      }
      const lockedBooking = bookingRows[0];

      const intentRows = await tx.$queryRaw<
        Array<{
          id: string;
          amount: Prisma.Decimal | string | number;
          status: PaymentIntentStatus;
        }>
      >(
        Prisma.sql`SELECT id, amount, status FROM payment_intents WHERE txn_ref = ${input.txnRef} FOR UPDATE`,
      );

      if (intentRows.length === 0) {
        return { rspCode: '01', message: 'Order not found', shouldKickOutbox: false };
      }
      const lockedIntent = intentRows[0];
      const now = typeof clock === 'function' ? clock() : clock;

      if (toVnpayAmount(lockedIntent.amount) !== input.rawAmount) {
        return { rspCode: '04', message: 'Invalid amount', shouldKickOutbox: false };
      }

      if (
        lockedIntent.status === PaymentIntentStatus.SUCCEEDED ||
        lockedIntent.status === PaymentIntentStatus.FAILED
      ) {
        return { rspCode: '02', message: 'Order already confirmed', shouldKickOutbox: false };
      }

      const providerMeta = {
        providerTxnNo: input.providerTxnNo ?? null,
        bankCode: input.bankCode ?? null,
        responseCode: input.responseCode,
      };

      if (!isGatewaySuccess(input.responseCode, input.transactionStatus)) {
        if (lockedIntent.status === PaymentIntentStatus.PENDING) {
          await tx.paymentIntent.update({
            where: { id: lockedIntent.id },
            data: {
              status: PaymentIntentStatus.FAILED,
              ...providerMeta,
            },
          });
        }
        return { rspCode: '00', message: 'Confirm Success', shouldKickOutbox: false };
      }

      await tx.paymentIntent.update({
        where: { id: lockedIntent.id },
        data: {
          status: PaymentIntentStatus.SUCCEEDED,
          paidAt: now,
          ...providerMeta,
        },
      });

      await tx.paymentIntent.updateMany({
        where: {
          bookingId: lockedBooking.id,
          id: { not: lockedIntent.id },
          status: PaymentIntentStatus.PENDING,
        },
        data: { status: PaymentIntentStatus.CANCELLED },
      });

      if (lockedBooking.payment_status !== PaymentStatus.UNPAID) {
        await recordAuditEvent(tx, {
          actor: VNPAY_IPN_ACTOR,
          action: 'BOOKING_PAYMENT_DUPLICATE_CHANNEL',
          entityType: 'BOOKING',
          entityId: lockedBooking.id,
          before: {
            paymentStatus: lockedBooking.payment_status,
            paymentMethod: lockedBooking.payment_method,
          },
          after: {
            paymentStatus: lockedBooking.payment_status,
            paymentMethod: lockedBooking.payment_method,
            duplicateProvider: 'VNPAY',
            txnRef: input.txnRef,
            providerTxnNo: providerMeta.providerTxnNo,
            bankCode: providerMeta.bankCode,
          },
        });
        return { rspCode: '00', message: 'Confirm Success', shouldKickOutbox: false };
      }

      const intentAmount = new Prisma.Decimal(lockedIntent.amount);
      const bookingTotal = new Prisma.Decimal(lockedBooking.total_amount);
      if (!intentAmount.equals(bookingTotal)) {
        await recordAuditEvent(tx, {
          actor: VNPAY_IPN_ACTOR,
          action: 'BOOKING_PAYMENT_AMOUNT_MISMATCH',
          entityType: 'BOOKING',
          entityId: lockedBooking.id,
          before: {
            paymentStatus: lockedBooking.payment_status,
            bookingTotal: bookingTotal.toFixed(2),
          },
          after: {
            paymentStatus: lockedBooking.payment_status,
            intentAmount: intentAmount.toFixed(2),
            bookingTotal: bookingTotal.toFixed(2),
            txnRef: input.txnRef,
            providerTxnNo: providerMeta.providerTxnNo,
            bankCode: providerMeta.bankCode,
          },
        });
        return { rspCode: '00', message: 'Confirm Success', shouldKickOutbox: false };
      }

      await tx.booking.update({
        where: { id: lockedBooking.id },
        data: {
          paymentStatus: PaymentStatus.PAID,
          paymentMethod: PaymentMethod.VNPAY,
          paidAt: now,
        },
      });

      const isLateCancelled = lockedBooking.status === BookingStatus.CANCELLED;
      await recordAuditEvent(tx, {
        actor: VNPAY_IPN_ACTOR,
        action: isLateCancelled
          ? 'BOOKING_PAYMENT_LATE_WEBHOOK_ON_CANCELLED'
          : 'BOOKING_PAYMENT_CONFIRMED_ONLINE',
        entityType: 'BOOKING',
        entityId: lockedBooking.id,
        before: {
          status: lockedBooking.status,
          paymentStatus: lockedBooking.payment_status,
          paymentMethod: lockedBooking.payment_method,
        },
        after: {
          status: lockedBooking.status,
          paymentStatus: PaymentStatus.PAID,
          paymentMethod: PaymentMethod.VNPAY,
          paidAt: now.toISOString(),
          txnRef: input.txnRef,
          providerTxnNo: providerMeta.providerTxnNo,
          bankCode: providerMeta.bankCode,
        },
      });

      let shouldKickOutbox = false;
      if (lockedBooking.user_id) {
        await enqueueBookingEmail(tx, 'PAYMENT_RECEIPT', lockedBooking.id);
        shouldKickOutbox = true;
      }

      return { rspCode: '00', message: 'Confirm Success', shouldKickOutbox };
    });
  }

  async verifyReturnForCustomer(
    userId: string,
    input: VerifyVnpayReturnInput,
  ): Promise<VerifyVnpayReturnResult> {
    const lookup = await prisma.paymentIntent.findUnique({
      where: { txnRef: input.txnRef },
      select: {
        id: true,
        bookingId: true,
        booking: { select: { userId: true } },
      },
    });

    if (!lookup || lookup.booking.userId !== userId) {
      throw new AppError('PAYMENT_INTENT_NOT_FOUND', 'Không tìm thấy giao dịch thanh toán', 404);
    }

    return prisma.$transaction(async (tx) => {
      const bookingRows = await tx.$queryRaw<
        Array<{
          id: string;
          booking_code: string;
          status: BookingStatus;
          payment_status: PaymentStatus;
          payment_method: PaymentMethod | null;
          paid_at: Date | null;
        }>
      >(
        Prisma.sql`SELECT id, booking_code, status, payment_status, payment_method, paid_at FROM bookings WHERE id = ${lookup.bookingId} AND user_id = ${userId} FOR UPDATE`,
      );

      if (bookingRows.length === 0) {
        throw new AppError('PAYMENT_INTENT_NOT_FOUND', 'Không tìm thấy giao dịch thanh toán', 404);
      }
      const lockedBooking = bookingRows[0];

      const intentRows = await tx.$queryRaw<
        Array<{
          id: string;
          amount: Prisma.Decimal | string | number;
          status: PaymentIntentStatus;
        }>
      >(
        Prisma.sql`SELECT id, amount, status FROM payment_intents WHERE txn_ref = ${input.txnRef} FOR UPDATE`,
      );
      if (intentRows.length === 0) {
        throw new AppError('PAYMENT_INTENT_NOT_FOUND', 'Không tìm thấy giao dịch thanh toán', 404);
      }
      const lockedIntent = intentRows[0];

      if (toVnpayAmount(lockedIntent.amount) !== input.rawAmount) {
        throw new AppError('INVALID_PAYMENT_AMOUNT', 'Số tiền giao dịch không khớp', 400);
      }

      let intentStatus = lockedIntent.status;
      if (
        !isGatewaySuccess(input.responseCode, input.transactionStatus) &&
        lockedIntent.status === PaymentIntentStatus.PENDING
      ) {
        intentStatus =
          input.responseCode === '24' ? PaymentIntentStatus.CANCELLED : PaymentIntentStatus.FAILED;
        await tx.paymentIntent.update({
          where: { id: lockedIntent.id },
          data: {
            status: intentStatus,
            responseCode: input.responseCode,
            providerTxnNo: input.providerTxnNo ?? null,
            bankCode: input.bankCode ?? null,
          },
        });
      }

      return {
        bookingId: lockedBooking.id,
        bookingCode: lockedBooking.booking_code,
        bookingStatus: lockedBooking.status,
        paymentStatus: lockedBooking.payment_status,
        paymentMethod: lockedBooking.payment_method,
        paidAt: lockedBooking.paid_at,
        intentStatus,
        responseCode: input.responseCode,
      };
    });
  }
}

export const paymentIntentRepository = new PaymentIntentRepository();
