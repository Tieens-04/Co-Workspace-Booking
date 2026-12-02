import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import {
  BookingStatus,
  PaymentIntentStatus,
  PaymentMethod,
  PaymentStatus,
  Prisma,
  Role,
} from '@prisma/client';
import app from '../app.js';
import prisma from '../utils/prisma.util.js';
import { ENV } from '../config/env.config.js';
import { paymentIntentRepository } from '../repositories/payment-intent.repository.js';
import { generateToken } from '../utils/jwt.util.js';
import { formatVnpayDate, signVnpayParams, toVnpayAmount } from '../utils/vnpay.util.js';
import { TestAccounts } from './support/test-accounts.js';
import { testBookingCode } from './support/test-booking-code.js';

const HOUR = 3_600_000;
const TEST_VNPAY_CONFIG = {
  tmnCode: 'COSPACE01',
  hashSecret: '0123456789abcdef0123456789abcdef',
  paymentUrl: 'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html',
  returnUrl: 'http://localhost:5173/payment/vnpay-return',
  enableMock: false,
};

describe('VNPay online payment, IPN reconciliation & concurrency (CWB-104, real MySQL)', () => {
  const prefix = `test_vnpay_${randomUUID()}`;
  const accounts = new TestAccounts();
  const adminToken = accounts.token(Role.ADMIN);
  const originalVnpay = ENV.VNPAY;

  let customerId: string;
  let customerToken: string;
  let otherCustomerId: string;
  let otherCustomerToken: string;
  let roomId: string;
  let seq = 0;

  const createFutureSlot = (offsetDays: number, durationHours = 2) => {
    const start = new Date(Date.now() + (2 + offsetDays) * 24 * HOUR);
    start.setUTCHours(2, 0, 0, 0); // 09:00 GMT+7
    const end = new Date(start.getTime() + durationHours * HOUR);
    return { start, end };
  };

  const createBooking = async (overrides: Partial<Prisma.BookingUncheckedCreateInput> = {}) => {
    seq += 1;
    const { start, end } = createFutureSlot(seq);
    return prisma.booking.create({
      data: {
        bookingCode: testBookingCode('20991231'),
        roomId,
        userId: customerId,
        startTime: start,
        endTime: end,
        totalAmount: new Prisma.Decimal('300000.00'),
        status: BookingStatus.CONFIRMED,
        paymentStatus: PaymentStatus.UNPAID,
        ...overrides,
      },
    });
  };

  const buildSignedIpnQuery = (
    txnRef: string,
    amount: Prisma.Decimal | string | number,
    overrides: Record<string, string> = {},
  ) => {
    const params: Record<string, string> = {
      vnp_TmnCode: TEST_VNPAY_CONFIG.tmnCode,
      vnp_TxnRef: txnRef,
      vnp_Amount: toVnpayAmount(amount),
      vnp_ResponseCode: '00',
      vnp_TransactionStatus: '00',
      vnp_TransactionNo: '14567890',
      vnp_BankCode: 'NCB',
      vnp_PayDate: formatVnpayDate(new Date()),
      ...overrides,
    };
    return {
      ...params,
      vnp_SecureHash: signVnpayParams(params, TEST_VNPAY_CONFIG.hashSecret),
    };
  };

  beforeAll(async () => {
    await accounts.persist();
    const customer = await prisma.user.create({
      data: {
        email: `${prefix}_c1@example.com`,
        passwordHash: '!integration-test-account',
        fullName: 'Nguyen Khach Hang',
        role: Role.CUSTOMER,
        emailVerifiedAt: new Date(),
      },
    });
    customerId = customer.id;
    customerToken = generateToken({ sub: customer.id, role: Role.CUSTOMER });

    const otherCustomer = await prisma.user.create({
      data: {
        email: `${prefix}_c2@example.com`,
        passwordHash: '!integration-test-account',
        fullName: 'Tran Nguoi La',
        role: Role.CUSTOMER,
        emailVerifiedAt: new Date(),
      },
    });
    otherCustomerId = otherCustomer.id;
    otherCustomerToken = generateToken({ sub: otherCustomer.id, role: Role.CUSTOMER });

    const room = await prisma.room.create({
      data: {
        name: `${prefix}_room`,
        capacity: 6,
        pricePerHour: new Prisma.Decimal('150000.00'),
        status: 'AVAILABLE',
      },
    });
    roomId = room.id;
  });

  afterEach(() => {
    ENV.VNPAY = originalVnpay;
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    ENV.VNPAY = originalVnpay;
    const bookings = await prisma.booking.findMany({
      where: { roomId },
      select: { id: true },
    });
    const bookingIds = bookings.map((b) => b.id);
    if (bookingIds.length > 0) {
      await prisma.auditEvent.deleteMany({
        where: { entityType: 'BOOKING', entityId: { in: bookingIds } },
      });
    }
    await prisma.booking.deleteMany({ where: { roomId } });
    await prisma.user.deleteMany({ where: { id: { in: [customerId, otherCustomerId] } } });
    await prisma.room.deleteMany({ where: { id: roomId } });
    await accounts.cleanup();
  });

  it('enforces auth, RBAC, and booking ownership for payment intent creation', async () => {
    ENV.VNPAY = TEST_VNPAY_CONFIG;
    const booking = await createBooking();

    const unauth = await request(app).post(`/api/v1/bookings/${booking.id}/payment-intents`);
    expect(unauth.status).toBe(401);

    const adminAttempt = await request(app)
      .post(`/api/v1/bookings/${booking.id}/payment-intents`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminAttempt.status).toBe(403);

    const otherAttempt = await request(app)
      .post(`/api/v1/bookings/${booking.id}/payment-intents`)
      .set('Authorization', `Bearer ${otherCustomerToken}`);
    expect(otherAttempt.status).toBe(404);
  });

  it('creates and reuses 15-minute PaymentIntent with server-calculated 100% amount', async () => {
    ENV.VNPAY = TEST_VNPAY_CONFIG;
    const booking = await createBooking({ totalAmount: new Prisma.Decimal('450000.00') });

    const first = await request(app)
      .post(`/api/v1/bookings/${booking.id}/payment-intents`)
      .set('Authorization', `Bearer ${customerToken}`);
    expect(first.status).toBe(201);
    expect(first.body.data.amount).toBe('450000.00');
    expect(first.body.data.reused).toBe(false);

    const url = new URL(first.body.data.paymentUrl);
    expect(url.searchParams.get('vnp_Amount')).toBe('45000000');
    expect(url.searchParams.get('vnp_TxnRef')).toBe(first.body.data.txnRef);

    const second = await request(app)
      .post(`/api/v1/bookings/${booking.id}/payment-intents`)
      .set('Authorization', `Bearer ${customerToken}`);
    expect(second.status).toBe(201);
    expect(second.body.data.reused).toBe(true);
    expect(second.body.data.txnRef).toBe(first.body.data.txnRef);

    // Expiring the existing intent forces replacement and cancels the old PENDING row.
    await prisma.paymentIntent.update({
      where: { txnRef: first.body.data.txnRef },
      data: { expiresAt: new Date(Date.now() + 60_000) },
    });

    const third = await request(app)
      .post(`/api/v1/bookings/${booking.id}/payment-intents`)
      .set('Authorization', `Bearer ${customerToken}`);
    expect(third.status).toBe(201);
    expect(third.body.data.reused).toBe(false);
    expect(third.body.data.txnRef).not.toBe(first.body.data.txnRef);

    const oldIntent = await prisma.paymentIntent.findUniqueOrThrow({
      where: { txnRef: first.body.data.txnRef },
    });
    expect(oldIntent.status).toBe(PaymentIntentStatus.CANCELLED);
  });

  it('rejects VNPAY on manual admin confirm endpoint while allowing CASH and closing PENDING intents', async () => {
    ENV.VNPAY = TEST_VNPAY_CONFIG;
    const booking = await createBooking();
    const intentRes = await request(app)
      .post(`/api/v1/bookings/${booking.id}/payment-intents`)
      .set('Authorization', `Bearer ${customerToken}`);
    const { txnRef } = intentRes.body.data;

    const rejected = await request(app)
      .patch(`/api/v1/admin/bookings/${booking.id}/payment`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ paymentMethod: 'VNPAY' });
    expect(rejected.status).toBe(400);
    expect(rejected.body.code).toBe('VALIDATION_ERROR');

    const confirmed = await request(app)
      .patch(`/api/v1/admin/bookings/${booking.id}/payment`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ paymentMethod: 'CASH' });
    expect(confirmed.status).toBe(200);
    expect(confirmed.body.data.paymentStatus).toBe(PaymentStatus.PAID);
    expect(confirmed.body.data.paymentMethod).toBe(PaymentMethod.CASH);

    const closedIntent = await prisma.paymentIntent.findUniqueOrThrow({ where: { txnRef } });
    expect(closedIntent.status).toBe(PaymentIntentStatus.CANCELLED);
  });

  it('reconciles valid IPN idempotently, rejects invalid signature/amount, and records audit + receipt', async () => {
    ENV.VNPAY = TEST_VNPAY_CONFIG;
    const booking = await createBooking();

    const intentRes = await request(app)
      .post(`/api/v1/bookings/${booking.id}/payment-intents`)
      .set('Authorization', `Bearer ${customerToken}`);
    const { txnRef } = intentRes.body.data;

    // 1. Bad signature -> 97
    const badSig = await request(app)
      .get('/api/v1/payments/vnpay/ipn')
      .query({
        ...buildSignedIpnQuery(txnRef, booking.totalAmount),
        vnp_SecureHash: 'f'.repeat(128),
      });
    expect(badSig.status).toBe(200);
    expect(badSig.body).toEqual({ RspCode: '97', Message: 'Invalid signature' });

    // 2. Unknown txnRef -> 01
    const unknown = await request(app)
      .get('/api/v1/payments/vnpay/ipn')
      .query(buildSignedIpnQuery('UNKNOWNTXN999', booking.totalAmount));
    expect(unknown.body).toEqual({ RspCode: '01', Message: 'Order not found' });

    // 3. Amount mismatch -> 04
    const wrongAmount = await request(app)
      .get('/api/v1/payments/vnpay/ipn')
      .query(buildSignedIpnQuery(txnRef, '100000.00'));
    expect(wrongAmount.body).toEqual({ RspCode: '04', Message: 'Invalid amount' });

    // 4. Valid IPN -> 00, booking PAID + VNPAY, audit + receipt queued
    const valid = await request(app)
      .get('/api/v1/payments/vnpay/ipn')
      .query(buildSignedIpnQuery(txnRef, booking.totalAmount));
    expect(valid.body).toEqual({ RspCode: '00', Message: 'Confirm Success' });

    const updated = await prisma.booking.findUniqueOrThrow({ where: { id: booking.id } });
    expect(updated.paymentStatus).toBe(PaymentStatus.PAID);
    expect(updated.paymentMethod).toBe(PaymentMethod.VNPAY);
    expect(updated.paidAt).not.toBeNull();

    const audit = await prisma.auditEvent.findFirst({
      where: { entityId: booking.id, action: 'BOOKING_PAYMENT_CONFIRMED_ONLINE' },
    });
    expect(audit).not.toBeNull();
    expect(audit?.actorId).toBe('system:vnpay-ipn');

    const receipt = await prisma.emailOutbox.findFirst({
      where: { bookingId: booking.id, kind: 'PAYMENT_RECEIPT' },
    });
    expect(receipt).not.toBeNull();

    // 5. Replay -> 02
    const replay = await request(app)
      .get('/api/v1/payments/vnpay/ipn')
      .query(buildSignedIpnQuery(txnRef, booking.totalAmount));
    expect(replay.body).toEqual({ RspCode: '02', Message: 'Order already confirmed' });
  });

  it('handles late IPN on CANCELLED booking and duplicate channel on already PAID booking', async () => {
    ENV.VNPAY = TEST_VNPAY_CONFIG;

    // Case A: late IPN on CANCELLED booking keeps status=CANCELLED, sets PAID+VNPAY for refund
    const cancelledBooking = await createBooking();
    const cancelledIntent = await request(app)
      .post(`/api/v1/bookings/${cancelledBooking.id}/payment-intents`)
      .set('Authorization', `Bearer ${customerToken}`);
    await prisma.booking.update({
      where: { id: cancelledBooking.id },
      data: {
        status: BookingStatus.CANCELLED,
        cancelledAt: new Date(),
        cancelledBy: Role.CUSTOMER,
      },
    });

    const lateIpn = await request(app)
      .get('/api/v1/payments/vnpay/ipn')
      .query(buildSignedIpnQuery(cancelledIntent.body.data.txnRef, cancelledBooking.totalAmount));
    expect(lateIpn.body).toEqual({ RspCode: '00', Message: 'Confirm Success' });

    const reloadedCancelled = await prisma.booking.findUniqueOrThrow({
      where: { id: cancelledBooking.id },
    });
    expect(reloadedCancelled.status).toBe(BookingStatus.CANCELLED);
    expect(reloadedCancelled.paymentStatus).toBe(PaymentStatus.PAID);
    expect(reloadedCancelled.paymentMethod).toBe(PaymentMethod.VNPAY);

    const lateAudit = await prisma.auditEvent.findFirst({
      where: { entityId: cancelledBooking.id, action: 'BOOKING_PAYMENT_LATE_WEBHOOK_ON_CANCELLED' },
    });
    expect(lateAudit).not.toBeNull();

    // CWB-83 refund works with VNPAY method
    const refundRes = await request(app)
      .post(`/api/v1/admin/bookings/${cancelledBooking.id}/refund`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ amount: 300000, method: 'VNPAY', reason: 'Hoàn tiền do khách hủy trước khi IPN về' });
    expect(refundRes.status).toBe(200);
    expect(refundRes.body.data.paymentStatus).toBe(PaymentStatus.REFUNDED);

    // Case B: duplicate channel when counter CASH already confirmed
    const paidBooking = await createBooking();
    const paidIntent = await request(app)
      .post(`/api/v1/bookings/${paidBooking.id}/payment-intents`)
      .set('Authorization', `Bearer ${customerToken}`);
    await prisma.booking.update({
      where: { id: paidBooking.id },
      data: {
        paymentStatus: PaymentStatus.PAID,
        paymentMethod: PaymentMethod.CASH,
        paidAt: new Date(),
      },
    });

    const dupIpn = await request(app)
      .get('/api/v1/payments/vnpay/ipn')
      .query(buildSignedIpnQuery(paidIntent.body.data.txnRef, paidBooking.totalAmount));
    expect(dupIpn.body).toEqual({ RspCode: '00', Message: 'Confirm Success' });

    const reloadedPaid = await prisma.booking.findUniqueOrThrow({ where: { id: paidBooking.id } });
    expect(reloadedPaid.paymentMethod).toBe(PaymentMethod.CASH);

    const dupAudit = await prisma.auditEvent.findFirst({
      where: { entityId: paidBooking.id, action: 'BOOKING_PAYMENT_DUPLICATE_CHANNEL' },
    });
    expect(dupAudit).not.toBeNull();
  });

  it('blocks reschedule during active PENDING intent, unblocks on ReturnUrl cancel, and prevents IPN/reschedule race', async () => {
    ENV.VNPAY = TEST_VNPAY_CONFIG;
    const booking = await createBooking();
    const intentRes = await request(app)
      .post(`/api/v1/bookings/${booking.id}/payment-intents`)
      .set('Authorization', `Bearer ${customerToken}`);
    const { txnRef } = intentRes.body.data;

    // ReturnUrl with code 00 NEVER marks booking PAID by itself
    const returnSuccess = await request(app)
      .post('/api/v1/payments/vnpay/return')
      .set('Authorization', `Bearer ${customerToken}`)
      .send(buildSignedIpnQuery(txnRef, booking.totalAmount));
    expect(returnSuccess.status).toBe(200);
    expect(returnSuccess.body.data.paymentStatus).toBe(PaymentStatus.UNPAID);

    // Reschedule is blocked with 409 PAYMENT_IN_PROGRESS while PENDING intent is unexpired
    const newSlot = createFutureSlot(seq + 50, 3);
    const blockedReschedule = await request(app)
      .patch(`/api/v1/bookings/${booking.id}`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        startTime: newSlot.start.toISOString(),
        endTime: newSlot.end.toISOString(),
      });
    expect(blockedReschedule.status).toBe(409);
    expect(blockedReschedule.body.code).toBe('PAYMENT_IN_PROGRESS');

    // ReturnUrl with cancel code '24' closes PENDING intent and unblocks reschedule
    const returnCancel = await request(app)
      .post('/api/v1/payments/vnpay/return')
      .set('Authorization', `Bearer ${customerToken}`)
      .send(
        buildSignedIpnQuery(txnRef, booking.totalAmount, {
          vnp_ResponseCode: '24',
          vnp_TransactionStatus: '02',
        }),
      );
    expect(returnCancel.status).toBe(200);
    expect(returnCancel.body.data.intentStatus).toBe(PaymentIntentStatus.CANCELLED);

    const unblockedReschedule = await request(app)
      .patch(`/api/v1/bookings/${booking.id}`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        startTime: newSlot.start.toISOString(),
        endTime: newSlot.end.toISOString(),
      });
    expect(unblockedReschedule.status).toBe(200);
    expect(unblockedReschedule.body.data.totalAmount).toBe('450000.00');

    // Concurrent IPN vs reschedule race on a new intent never leaves PAID booking with mutated schedule
    const raceIntent = await request(app)
      .post(`/api/v1/bookings/${booking.id}/payment-intents`)
      .set('Authorization', `Bearer ${customerToken}`);
    const raceSlot = createFutureSlot(seq + 52, 1);

    const [ipnRace, rescheduleRace] = await Promise.all([
      request(app)
        .get('/api/v1/payments/vnpay/ipn')
        .query(buildSignedIpnQuery(raceIntent.body.data.txnRef, '450000.00')),
      request(app)
        .patch(`/api/v1/bookings/${booking.id}`)
        .set('Authorization', `Bearer ${customerToken}`)
        .send({
          startTime: raceSlot.start.toISOString(),
          endTime: raceSlot.end.toISOString(),
        }),
    ]);

    expect(ipnRace.status).toBe(200);
    expect(ipnRace.body.RspCode).toBe('00');
    expect(rescheduleRace.status).toBe(409);
    expect(['PAYMENT_IN_PROGRESS', 'PAID_BOOKING_CANNOT_RESCHEDULE']).toContain(
      rescheduleRace.body.code,
    );

    const finalBooking = await prisma.booking.findUniqueOrThrow({ where: { id: booking.id } });
    expect(finalBooking.paymentStatus).toBe(PaymentStatus.PAID);
    expect(finalBooking.totalAmount.toFixed(2)).toBe('450000.00');
  });

  it('includes PAID VNPay bookings in admin revenue and excludes UNPAID', async () => {
    ENV.VNPAY = TEST_VNPAY_CONFIG;
    const paidBooking = await createBooking({ totalAmount: new Prisma.Decimal('300000.00') });
    const unpaidBooking = await createBooking({ totalAmount: new Prisma.Decimal('200000.00') });

    const intent = await request(app)
      .post(`/api/v1/bookings/${paidBooking.id}/payment-intents`)
      .set('Authorization', `Bearer ${customerToken}`);
    await request(app)
      .get('/api/v1/payments/vnpay/ipn')
      .query(buildSignedIpnQuery(intent.body.data.txnRef, paidBooking.totalAmount));

    const from = paidBooking.startTime.toISOString().slice(0, 10);
    const to = unpaidBooking.startTime.toISOString().slice(0, 10);
    const revRes = await request(app)
      .get('/api/v1/admin/revenue')
      .query({ startDate: from, endDate: to, roomId })
      .set('Authorization', `Bearer ${adminToken}`);

    expect(revRes.status).toBe(200);
    expect(revRes.body.data.actualRevenue).toBe('300000.00');
    expect(revRes.body.data.unpaidRevenue).toBe('200000.00');
  });

  it('blocks admin reschedule with 409 PAYMENT_IN_PROGRESS when an active PENDING intent exists (R1-01)', async () => {
    ENV.VNPAY = TEST_VNPAY_CONFIG;
    const booking = await createBooking();

    const intentRes = await request(app)
      .post(`/api/v1/bookings/${booking.id}/payment-intents`)
      .set('Authorization', `Bearer ${customerToken}`);
    expect(intentRes.status).toBe(201);

    const newSlot = createFutureSlot(++seq + 5, 3);
    const adminReschedule = await request(app)
      .patch(`/api/v1/admin/bookings/${booking.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        startTime: newSlot.start.toISOString(),
        endTime: newSlot.end.toISOString(),
        reason: 'Khách yêu cầu chuyển sang ca 3 giờ',
      });

    expect(adminReschedule.status).toBe(409);
    expect(adminReschedule.body.code).toBe('PAYMENT_IN_PROGRESS');
  });

  it('records BOOKING_PAYMENT_AMOUNT_MISMATCH and keeps booking UNPAID if IPN amount differs from current booking total (R1-02)', async () => {
    ENV.VNPAY = TEST_VNPAY_CONFIG;
    const booking = await createBooking({ totalAmount: new Prisma.Decimal('300000.00') });

    const intentRes = await request(app)
      .post(`/api/v1/bookings/${booking.id}/payment-intents`)
      .set('Authorization', `Bearer ${customerToken}`);
    const oldTxnRef = intentRes.body.data.txnRef as string;

    // Expire the intent so reschedule is allowed, then change booking duration from 2h (300k) to 3h (450k).
    await prisma.paymentIntent.update({
      where: { txnRef: oldTxnRef },
      data: { expiresAt: new Date(Date.now() - 60_000) },
    });

    const newSlot = createFutureSlot(++seq + 5, 3);
    const reschedule = await request(app)
      .patch(`/api/v1/bookings/${booking.id}`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        startTime: newSlot.start.toISOString(),
        endTime: newSlot.end.toISOString(),
      });
    expect(reschedule.status).toBe(200);
    expect(reschedule.body.data.totalAmount).toBe('450000.00');

    // Late IPN settles the old 300k intent after booking.totalAmount already increased to 450k.
    const lateMismatchIpn = await request(app)
      .get('/api/v1/payments/vnpay/ipn')
      .query(buildSignedIpnQuery(oldTxnRef, '300000.00'));
    expect(lateMismatchIpn.status).toBe(200);
    expect(lateMismatchIpn.body).toEqual({ RspCode: '00', Message: 'Confirm Success' });

    const reloadedIntent = await prisma.paymentIntent.findUniqueOrThrow({
      where: { txnRef: oldTxnRef },
    });
    expect(reloadedIntent.status).toBe(PaymentIntentStatus.SUCCEEDED);

    const reloadedBooking = await prisma.booking.findUniqueOrThrow({
      where: { id: booking.id },
    });
    expect(reloadedBooking.paymentStatus).toBe(PaymentStatus.UNPAID);
    expect(reloadedBooking.paymentMethod).toBeNull();
    expect(reloadedBooking.totalAmount.toFixed(2)).toBe('450000.00');

    const mismatchAudit = await prisma.auditEvent.findFirst({
      where: { entityId: booking.id, action: 'BOOKING_PAYMENT_AMOUNT_MISMATCH' },
    });
    expect(mismatchAudit).not.toBeNull();
    expect(mismatchAudit?.after).toMatchObject({
      intentAmount: '300000.00',
      bookingTotal: '450000.00',
      txnRef: oldTxnRef,
    });

    const receipt = await prisma.emailOutbox.findFirst({
      where: { bookingId: booking.id, kind: 'PAYMENT_RECEIPT' },
    });
    expect(receipt).toBeNull();
  });

  it('closes PENDING payment intents when customer or admin cancels the booking (R1-03)', async () => {
    ENV.VNPAY = TEST_VNPAY_CONFIG;

    const customerCancelBooking = await createBooking();
    const customerIntent = await request(app)
      .post(`/api/v1/bookings/${customerCancelBooking.id}/payment-intents`)
      .set('Authorization', `Bearer ${customerToken}`);
    const cancelRes = await request(app)
      .patch(`/api/v1/bookings/${customerCancelBooking.id}/cancel`)
      .set('Authorization', `Bearer ${customerToken}`);
    expect(cancelRes.status).toBe(200);

    const closedCustomerIntent = await prisma.paymentIntent.findUniqueOrThrow({
      where: { txnRef: customerIntent.body.data.txnRef },
    });
    expect(closedCustomerIntent.status).toBe(PaymentIntentStatus.CANCELLED);

    const adminCancelBooking = await createBooking();
    const adminIntent = await request(app)
      .post(`/api/v1/bookings/${adminCancelBooking.id}/payment-intents`)
      .set('Authorization', `Bearer ${customerToken}`);
    const adminCancelRes = await request(app)
      .patch(`/api/v1/admin/bookings/${adminCancelBooking.id}/cancel`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reason: 'Khách yêu cầu hủy trước khi chuyển khoản' });
    expect(adminCancelRes.status).toBe(200);

    const closedAdminIntent = await prisma.paymentIntent.findUniqueOrThrow({
      where: { txnRef: adminIntent.body.data.txnRef },
    });
    expect(closedAdminIntent.status).toBe(PaymentIntentStatus.CANCELLED);
  });

  it('covers IPN negative/boundary codes, cancelled-intent fallback, and concurrent IPN/intent races (R1-04)', async () => {
    ENV.VNPAY = TEST_VNPAY_CONFIG;

    // 1. Wrong TmnCode -> 99; Missing required params -> 99
    const booking1 = await createBooking();
    const intent1 = await request(app)
      .post(`/api/v1/bookings/${booking1.id}/payment-intents`)
      .set('Authorization', `Bearer ${customerToken}`);
    const txnRef1 = intent1.body.data.txnRef as string;

    const wrongTmn = await request(app)
      .get('/api/v1/payments/vnpay/ipn')
      .query(buildSignedIpnQuery(txnRef1, booking1.totalAmount, { vnp_TmnCode: 'OTHER999' }));
    expect(wrongTmn.body).toEqual({ RspCode: '99', Message: 'Invalid merchant code' });

    const missingParams = await request(app)
      .get('/api/v1/payments/vnpay/ipn')
      .query(buildSignedIpnQuery(txnRef1, booking1.totalAmount, { vnp_ResponseCode: '' }));
    expect(missingParams.body).toEqual({ RspCode: '99', Message: 'Missing required parameters' });

    // 2. IPN failure code 51 marks intent FAILED, keeps booking UNPAID; subsequent IPN returns 02
    const failedIpn = await request(app)
      .get('/api/v1/payments/vnpay/ipn')
      .query(
        buildSignedIpnQuery(txnRef1, booking1.totalAmount, {
          vnp_ResponseCode: '51',
          vnp_TransactionStatus: '02',
        }),
      );
    expect(failedIpn.body).toEqual({ RspCode: '00', Message: 'Confirm Success' });

    const failedIntent = await prisma.paymentIntent.findUniqueOrThrow({
      where: { txnRef: txnRef1 },
    });
    expect(failedIntent.status).toBe(PaymentIntentStatus.FAILED);
    const unpaidBooking1 = await prisma.booking.findUniqueOrThrow({ where: { id: booking1.id } });
    expect(unpaidBooking1.paymentStatus).toBe(PaymentStatus.UNPAID);

    const replayFailedIpn = await request(app)
      .get('/api/v1/payments/vnpay/ipn')
      .query(buildSignedIpnQuery(txnRef1, booking1.totalAmount));
    expect(replayFailedIpn.body).toEqual({ RspCode: '02', Message: 'Order already confirmed' });

    // 3. IPN success on CANCELLED intent (matching booking total & CONFIRMED+UNPAID) still settles PAID
    const booking2 = await createBooking();
    const intent2 = await request(app)
      .post(`/api/v1/bookings/${booking2.id}/payment-intents`)
      .set('Authorization', `Bearer ${customerToken}`);
    const txnRef2 = intent2.body.data.txnRef as string;
    await prisma.paymentIntent.update({
      where: { txnRef: txnRef2 },
      data: { status: PaymentIntentStatus.CANCELLED },
    });

    const cancelledIntentIpn = await request(app)
      .get('/api/v1/payments/vnpay/ipn')
      .query(buildSignedIpnQuery(txnRef2, booking2.totalAmount));
    expect(cancelledIntentIpn.body).toEqual({ RspCode: '00', Message: 'Confirm Success' });

    const paidBooking2 = await prisma.booking.findUniqueOrThrow({ where: { id: booking2.id } });
    expect(paidBooking2.paymentStatus).toBe(PaymentStatus.PAID);
    expect(paidBooking2.paymentMethod).toBe(PaymentMethod.VNPAY);

    // 4. Two concurrent createPaymentIntent requests produce exactly one PENDING intent
    const booking3 = await createBooking();
    const [ci1, ci2] = await Promise.all([
      request(app)
        .post(`/api/v1/bookings/${booking3.id}/payment-intents`)
        .set('Authorization', `Bearer ${customerToken}`),
      request(app)
        .post(`/api/v1/bookings/${booking3.id}/payment-intents`)
        .set('Authorization', `Bearer ${customerToken}`),
    ]);
    expect(ci1.status).toBe(201);
    expect(ci2.status).toBe(201);
    expect(ci1.body.data.txnRef).toBe(ci2.body.data.txnRef);

    const pendingIntents = await prisma.paymentIntent.findMany({
      where: { bookingId: booking3.id, status: PaymentIntentStatus.PENDING },
    });
    expect(pendingIntents).toHaveLength(1);

    // 5. Two concurrent valid IPN calls reconcile once (00 + 02), 1 audit + 1 receipt
    const ipnQuery3 = buildSignedIpnQuery(ci1.body.data.txnRef, booking3.totalAmount);
    const [ipnA, ipnB] = await Promise.all([
      request(app).get('/api/v1/payments/vnpay/ipn').query(ipnQuery3),
      request(app).get('/api/v1/payments/vnpay/ipn').query(ipnQuery3),
    ]);
    expect([ipnA.body.RspCode, ipnB.body.RspCode].sort()).toEqual(['00', '02']);

    const audits3 = await prisma.auditEvent.findMany({
      where: { entityId: booking3.id, action: 'BOOKING_PAYMENT_CONFIRMED_ONLINE' },
    });
    expect(audits3).toHaveLength(1);
    const receipts3 = await prisma.emailOutbox.findMany({
      where: { bookingId: booking3.id, kind: 'PAYMENT_RECEIPT' },
    });
    expect(receipts3).toHaveLength(1);

    // 6. ReturnUrl negative/boundary cases: bad signature, IDOR txnRef, amount mismatch, responseCode 51
    const booking4 = await createBooking();
    const intent4 = await request(app)
      .post(`/api/v1/bookings/${booking4.id}/payment-intents`)
      .set('Authorization', `Bearer ${customerToken}`);
    const txnRef4 = intent4.body.data.txnRef as string;

    const badReturnSig = await request(app)
      .post('/api/v1/payments/vnpay/return')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        ...buildSignedIpnQuery(txnRef4, booking4.totalAmount),
        vnp_SecureHash: 'a'.repeat(128),
      });
    expect(badReturnSig.status).toBe(400);
    expect(badReturnSig.body.code).toBe('INVALID_VNPAY_SIGNATURE');

    const idorReturn = await request(app)
      .post('/api/v1/payments/vnpay/return')
      .set('Authorization', `Bearer ${otherCustomerToken}`)
      .send(buildSignedIpnQuery(txnRef4, booking4.totalAmount));
    expect(idorReturn.status).toBe(404);

    const wrongAmountReturn = await request(app)
      .post('/api/v1/payments/vnpay/return')
      .set('Authorization', `Bearer ${customerToken}`)
      .send(buildSignedIpnQuery(txnRef4, '100000.00'));
    expect(wrongAmountReturn.status).toBe(400);
    expect(wrongAmountReturn.body.code).toBe('INVALID_PAYMENT_AMOUNT');

    const failedReturn = await request(app)
      .post('/api/v1/payments/vnpay/return')
      .set('Authorization', `Bearer ${customerToken}`)
      .send(
        buildSignedIpnQuery(txnRef4, booking4.totalAmount, {
          vnp_ResponseCode: '51',
          vnp_TransactionStatus: '02',
        }),
      );
    expect(failedReturn.status).toBe(200);
    expect(failedReturn.body.data.intentStatus).toBe(PaymentIntentStatus.FAILED);
    expect(failedReturn.body.data.paymentStatus).toBe(PaymentStatus.UNPAID);
  });

  it('logs redacted IPN params without leaking SecureHash when DB reconciliation throws (R1-05)', async () => {
    ENV.VNPAY = TEST_VNPAY_CONFIG;
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(paymentIntentRepository, 'processVnpayIpn').mockRejectedValueOnce(
      new Error('Simulated DB lock timeout'),
    );

    const signed = buildSignedIpnQuery('REF_ERR_LOG_01', '150000.00');
    const res = await request(app).get('/api/v1/payments/vnpay/ipn').query(signed);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ RspCode: '99', Message: 'Unknown error' });
    expect(errorSpy).toHaveBeenCalledWith(
      '[VnpayService] IPN processing failed',
      expect.objectContaining({
        txnRef: 'REF_ERR_LOG_01',
        error: 'Simulated DB lock timeout',
        params: expect.objectContaining({
          vnp_TxnRef: 'REF_ERR_LOG_01',
          vnp_SecureHash: '[REDACTED]',
        }),
      }),
    );
  });
});
