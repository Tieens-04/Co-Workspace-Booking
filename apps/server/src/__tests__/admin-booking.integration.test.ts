import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import {
  Role,
  RoomStatus,
  BookingStatus,
  PaymentStatus,
  PaymentMethod,
  Prisma,
} from '@prisma/client';
import app from '../app.js';
import prisma from '../utils/prisma.util.js';
import { generateToken } from '../utils/jwt.util.js';
import { bookingRepository } from '../repositories/booking.repository.js';
import { testBookingCode } from './support/test-booking-code.js';

describe('Admin Booking Management & Guest Booking Integration Tests (Real MySQL & Transactions)', () => {
  const testPrefix = `test_admin_booking_${randomUUID().slice(0, 8)}`;

  let testUserId: string;
  let customerToken: string;
  let adminUserId: string;
  let adminToken: string;

  let availableRoomId: string;
  let maintenanceRoomId: string;

  const expectedUserCustomer = (phone: string | null = '0901112222') => ({
    kind: 'USER',
    name: 'Khách Hàng Thật',
    phone,
    email: `${testPrefix}_customer@example.com`,
    id: testUserId,
  });

  function expectPublicBooking(booking: Record<string, unknown>) {
    const allowed = [
      'id',
      'bookingCode',
      'room',
      'startTime',
      'endTime',
      'checkedInAt',
      'attendanceTrackingEnabled',
      'totalAmount',
      'note',
      'status',
      'paymentStatus',
      'paymentMethod',
      // CWB-89: payment time (null until an admin confirms the payment).
      'paidAt',
      'cancellationReason',
      'cancelledAt',
      'cancelledBy',
      'customer',
      'isNewlyCancelled',
      'refundedAmount',
      'refunds',
      'roomUnavailable',
      'roomUnavailableReason',
      'roomUnavailableCause',
      'seriesId',
      'seriesIndex',
      'seriesCount',
      'seriesIntervalWeeks',
    ];
    expect(Object.keys(booking).every((key) => allowed.includes(key))).toBe(true);
    const room = booking.room as Record<string, unknown>;
    expect(Object.keys(room).sort()).toEqual(['id', 'name']);
    const customer = booking.customer as Record<string, unknown>;
    expect(Object.keys(customer).sort()).toEqual(
      customer.kind === 'USER'
        ? ['email', 'id', 'kind', 'name', 'phone']
        : ['kind', 'name', 'phone'],
    );
    const json = JSON.stringify(booking);
    expect(json).not.toContain('passwordHash');
    expect(json).not.toContain('$2a$10$abcdefghijklmnopqrstuu');
    expect(json).not.toContain(adminToken);
    expect(json).not.toContain(customerToken);
  }

  beforeAll(async () => {
    // Create customer user
    const user = await prisma.user.create({
      data: {
        email: `${testPrefix}_customer@example.com`,
        passwordHash: '$2a$10$abcdefghijklmnopqrstuu',
        fullName: 'Khách Hàng Thật',
        phoneNumber: '0901112222',
        role: Role.CUSTOMER,
        emailVerifiedAt: new Date(),
      },
    });
    testUserId = user.id;
    customerToken = generateToken({ sub: testUserId, role: Role.CUSTOMER });

    // Create admin user
    const admin = await prisma.user.create({
      data: {
        email: `${testPrefix}_admin@example.com`,
        passwordHash: '$2a$10$abcdefghijklmnopqrstuu',
        fullName: 'Admin Quản Trị',
        phoneNumber: '0909998888',
        role: Role.ADMIN,
        emailVerifiedAt: new Date(),
      },
    });
    adminUserId = admin.id;
    adminToken = generateToken({ sub: adminUserId, role: Role.ADMIN });

    // Create rooms
    const room1 = await prisma.room.create({
      data: {
        name: `${testPrefix}_Available_Room`,
        capacity: 10,
        pricePerHour: new Prisma.Decimal('200.00'),
        status: RoomStatus.AVAILABLE,
      },
    });
    availableRoomId = room1.id;

    const room2 = await prisma.room.create({
      data: {
        name: `${testPrefix}_Maintenance_Room`,
        capacity: 4,
        pricePerHour: new Prisma.Decimal('100.00'),
        status: RoomStatus.MAINTENANCE,
      },
    });
    maintenanceRoomId = room2.id;
  });

  afterAll(async () => {
    const roomIds = [availableRoomId, maintenanceRoomId].filter(Boolean);
    const actorIds = [testUserId, adminUserId].filter(Boolean);
    const bookings =
      roomIds.length > 0
        ? await prisma.booking.findMany({
            where: { roomId: { in: roomIds } },
            select: { id: true },
          })
        : [];
    const entityIds = [...actorIds, ...roomIds, ...bookings.map((b) => b.id)];
    const auditOr = [
      ...(actorIds.length > 0 ? [{ actorId: { in: actorIds } }] : []),
      ...(entityIds.length > 0 ? [{ entityId: { in: entityIds } }] : []),
    ];
    if (auditOr.length > 0) {
      await prisma.auditEvent.deleteMany({ where: { OR: auditOr } });
    }

    // Delete in FK order: bookings -> rooms -> users
    if (roomIds.length > 0) {
      await prisma.booking.deleteMany({
        where: { roomId: { in: roomIds } },
      });

      await prisma.room.deleteMany({
        where: { id: { in: roomIds } },
      });
    }

    if (actorIds.length > 0) {
      await prisma.user.deleteMany({
        where: { id: { in: actorIds } },
      });
    }

    await prisma.$disconnect();
  });

  describe('AC2: Guest Booking Creation Flow', () => {
    it('creates guest booking without creating a User, persisting userId=null, guestName, guestPhone, and server pricing', async () => {
      // 2 hours duration, starting 3 days ahead at 09:00 Vietnam
      const start = new Date(Date.now() + 72 * 60 * 60 * 1000);
      start.setUTCHours(2, 0, 0, 0); // Within 07:00–22:00 Vietnam
      const end = new Date(start.getTime() + 120 * 60 * 1000); // 2h

      const uniqueGuestPhone = `098${Math.floor(1000000 + Math.random() * 9000000)}`;
      const uniqueGuestName = `Khách Vãng Lai ${testPrefix}`;

      const res = await request(app)
        .post('/api/v1/admin/bookings/guest')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          roomId: availableRoomId,
          startTime: start.toISOString(),
          endTime: end.toISOString(),
          guestName: uniqueGuestName,
          guestPhone: uniqueGuestPhone,
          note: 'Khách thanh toán sau',
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.id).toBeDefined();
      expect(res.body.data.customer).toEqual({
        kind: 'GUEST',
        name: uniqueGuestName,
        phone: uniqueGuestPhone,
      });
      expectPublicBooking(res.body.data);
      // 200.00 * 2 = 400.00
      expect(res.body.data.totalAmount).toBe('400.00');
      expect(res.body.data.status).toBe(BookingStatus.CONFIRMED);
      expect(res.body.data.paymentStatus).toBe(PaymentStatus.UNPAID);
      expect(res.body.data.paymentMethod).toBeNull();

      // Verify in DB directly
      const dbBooking = await prisma.booking.findUnique({
        where: { id: res.body.data.id },
      });
      expect(dbBooking).not.toBeNull();
      expect(dbBooking!.userId).toBeNull();
      expect(dbBooking!.guestName).toBe(uniqueGuestName);
      expect(dbBooking!.guestPhone).toBe(uniqueGuestPhone);
      expect(dbBooking!.totalAmount.toFixed(2)).toBe('400.00');

      // Verify that NO User was created with this phone number or name
      const ghostUser = await prisma.user.findFirst({
        where: { phoneNumber: uniqueGuestPhone },
      });
      expect(ghostUser).toBeNull();
    });

    it('allows guest booking using the same phone number as an existing User without linking ownership', async () => {
      // testUserId has phoneNumber '0901112222'
      const start = new Date(Date.now() + 60 * 60 * 60 * 1000);
      start.setUTCHours(4, 0, 0, 0); // Within 07:00–22:00 Vietnam
      const end = new Date(start.getTime() + 60 * 60 * 1000);

      const res = await request(app)
        .post('/api/v1/admin/bookings/guest')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          roomId: availableRoomId,
          startTime: start.toISOString(),
          endTime: end.toISOString(),
          guestName: 'Khách Trùng SĐT',
          guestPhone: '0901112222', // Same as testUserId
        });

      expect(res.status).toBe(201);
      expect(res.body.data.customer).toEqual({
        kind: 'GUEST',
        name: 'Khách Trùng SĐT',
        phone: '0901112222',
      });

      const dbBooking = await prisma.booking.findUnique({
        where: { id: res.body.data.id },
      });
      expect(dbBooking).not.toBeNull();
      expect(dbBooking!.userId).toBeNull(); // Still null, not linked to testUserId!
      expect(dbBooking!.guestPhone).toBe('0901112222');

      // Customer with phoneNumber '0901112222' cannot see or access this guest booking
      const custDetailRes = await request(app)
        .get(`/api/v1/bookings/${res.body.data.id}`)
        .set('Authorization', `Bearer ${customerToken}`);
      expect(custDetailRes.status).toBe(404);

      const custCancelRes = await request(app)
        .patch(`/api/v1/bookings/${res.body.data.id}/cancel`)
        .set('Authorization', `Bearer ${customerToken}`);
      expect(custCancelRes.status).toBe(404);
    });

    it('rejects guest booking when room is in MAINTENANCE with 409 ROOM_NOT_AVAILABLE', async () => {
      const start = new Date(Date.now() + 72 * 60 * 60 * 1000);
      start.setUTCHours(6, 0, 0, 0); // Within 07:00–22:00 Vietnam
      const end = new Date(start.getTime() + 60 * 60 * 1000);

      const res = await request(app)
        .post('/api/v1/admin/bookings/guest')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          roomId: maintenanceRoomId,
          startTime: start.toISOString(),
          endTime: end.toISOString(),
          guestName: 'Khách Thử',
          guestPhone: '0988776655',
        });

      expect(res.status).toBe(409);
      expect(res.body.code).toBe('ROOM_NOT_AVAILABLE');
    });
  });

  describe('Customer Ownership & Isolation', () => {
    it('ensures customer cannot see, view, or cancel guest bookings', async () => {
      // Create a guest booking
      const start = new Date(Date.now() + 80 * 60 * 60 * 1000);
      start.setUTCHours(8, 0, 0, 0); // Within 07:00–22:00 Vietnam
      const end = new Date(start.getTime() + 60 * 60 * 1000);

      const guestRes = await request(app)
        .post('/api/v1/admin/bookings/guest')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          roomId: availableRoomId,
          startTime: start.toISOString(),
          endTime: end.toISOString(),
          guestName: 'Khách Độc Lập',
          guestPhone: '0933333333',
        });
      expect(guestRes.status).toBe(201);
      const guestBookingId = guestRes.body.data.id;

      // 1. Customer GET /api/v1/bookings must NOT include this guest booking
      const listRes = await request(app)
        .get('/api/v1/bookings')
        .set('Authorization', `Bearer ${customerToken}`);
      expect(listRes.status).toBe(200);
      const foundInList = listRes.body.data.items.some(
        (b: { id: string }) => b.id === guestBookingId,
      );
      expect(foundInList).toBe(false);

      // 2. Customer GET /api/v1/bookings/:id must return 404
      const detailRes = await request(app)
        .get(`/api/v1/bookings/${guestBookingId}`)
        .set('Authorization', `Bearer ${customerToken}`);
      expect(detailRes.status).toBe(404);
      expect(detailRes.body.code).toBe('BOOKING_NOT_FOUND');

      // 3. Customer PATCH /api/v1/bookings/:id/cancel must return 404
      const cancelRes = await request(app)
        .patch(`/api/v1/bookings/${guestBookingId}/cancel`)
        .set('Authorization', `Bearer ${customerToken}`);
      expect(cancelRes.status).toBe(404);
      expect(cancelRes.body.code).toBe('BOOKING_NOT_FOUND');
    });
  });

  describe('AC1: Admin Booking Search and Filter', () => {
    let userBookingCode: string;
    let guestBookingCode: string;
    let cancelledMidnightCode: string;
    let noShowNextDayCode: string;
    let overnightPrevDayCode: string;
    let targetDateStr: string;
    let nextDateStr: string;
    const compact = (d: string) => d.replace(/-/g, '');

    beforeAll(async () => {
      const DAY_MS = 24 * 60 * 60 * 1000;
      const anchorMs = Date.now();
      const vnDateAt = (daysAhead: number) =>
        new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(
          new Date(anchorMs + daysAhead * DAY_MS),
        );

      // Use +24/+25/+26 days in Vietnam (+07:00) so CONFIRMED fixtures stay active in the future
      // (never auto-transitioned to NO_SHOW by lazy evaluation) and never collide with +60h..+360h tests.
      const prevDateStr = vnDateAt(24);
      targetDateStr = vnDateAt(25);
      nextDateStr = vnDateAt(26);

      // Create user booking at 09:00–11:00 VN (+07:00) -> 02:00–04:00 UTC
      const userStart = new Date(`${targetDateStr}T09:00:00.000+07:00`);
      const userEnd = new Date(`${targetDateStr}T11:00:00.000+07:00`);

      const userBooking = await prisma.booking.create({
        data: {
          bookingCode: testBookingCode(compact(targetDateStr)),
          userId: testUserId,
          roomId: availableRoomId,
          startTime: userStart,
          endTime: userEnd,
          totalAmount: new Prisma.Decimal('400.00'),
          status: BookingStatus.CONFIRMED,
          paymentStatus: PaymentStatus.PAID,
          paymentMethod: null,
        },
      });
      userBookingCode = userBooking.bookingCode;

      // Create guest booking on the same VN day at 14:00–16:00 VN (+07:00) -> 07:00–09:00 UTC
      const guestStart = new Date(`${targetDateStr}T14:00:00.000+07:00`);
      const guestEnd = new Date(`${targetDateStr}T16:00:00.000+07:00`);

      const guestBooking = await prisma.booking.create({
        data: {
          bookingCode: testBookingCode(compact(targetDateStr)),
          userId: null,
          guestName: 'Phạm Thị Khách',
          guestPhone: '0977889900',
          roomId: availableRoomId,
          startTime: guestStart,
          endTime: guestEnd,
          totalAmount: new Prisma.Decimal('400.00'),
          status: BookingStatus.COMPLETED,
          paymentStatus: PaymentStatus.PAID,
          paymentMethod: null,
        },
      });
      guestBookingCode = guestBooking.bookingCode;

      // Midnight start booking at exactly 00:00 VN on targetDateStr (17:00 UTC on prevDateStr)
      const midnightBooking = await prisma.booking.create({
        data: {
          bookingCode: testBookingCode(compact(targetDateStr)),
          userId: testUserId,
          roomId: availableRoomId,
          startTime: new Date(`${targetDateStr}T00:00:00.000+07:00`),
          endTime: new Date(`${targetDateStr}T02:00:00.000+07:00`),
          totalAmount: new Prisma.Decimal('400.00'),
          status: BookingStatus.CANCELLED,
          paymentStatus: PaymentStatus.UNPAID,
          paymentMethod: null,
        },
      });
      cancelledMidnightCode = midnightBooking.bookingCode;

      // Next day midnight start booking at exactly 00:00 VN on nextDateStr -> UPPER BOUND EXCLUSIVE
      const nextDayBooking = await prisma.booking.create({
        data: {
          bookingCode: testBookingCode(compact(nextDateStr)),
          userId: null,
          guestName: 'Khách Hôm Sau',
          guestPhone: '0933445566',
          roomId: availableRoomId,
          startTime: new Date(`${nextDateStr}T00:00:00.000+07:00`),
          endTime: new Date(`${nextDateStr}T02:00:00.000+07:00`),
          totalAmount: new Prisma.Decimal('400.00'),
          status: BookingStatus.NO_SHOW,
          paymentStatus: PaymentStatus.UNPAID,
          paymentMethod: null,
        },
      });
      noShowNextDayCode = nextDayBooking.bookingCode;

      // Overnight booking starting on previous VN day at 23:00 VN ending 01:00 VN on targetDateStr
      const overnightBooking = await prisma.booking.create({
        data: {
          bookingCode: testBookingCode(compact(prevDateStr)),
          userId: testUserId,
          roomId: availableRoomId,
          startTime: new Date(`${prevDateStr}T23:00:00.000+07:00`),
          endTime: new Date(`${targetDateStr}T01:00:00.000+07:00`),
          totalAmount: new Prisma.Decimal('400.00'),
          status: BookingStatus.CONFIRMED,
          paymentStatus: PaymentStatus.PAID,
          paymentMethod: null,
        },
      });
      overnightPrevDayCode = overnightBooking.bookingCode;
    });

    it('searches booking by exact or partial (>= 4 chars) bookingCode with whitespace, case insensitivity, and wildcard escaping', async () => {
      // Query with spaces and lowercase
      const queryCode = `  ${userBookingCode.toLowerCase()}  `;
      const res = await request(app)
        .get(`/api/v1/admin/bookings?bookingCode=${encodeURIComponent(queryCode)}`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.items).toHaveLength(1);
      expect(res.body.data.items[0].bookingCode).toBe(userBookingCode);
      expect(res.body.data.items[0].customer).toEqual(expectedUserCustomer());
      expectPublicBooking(res.body.data.items[0]);

      const prefixRes = await request(app)
        .get(
          `/api/v1/admin/bookings?bookingCode=${encodeURIComponent(userBookingCode.slice(0, 10))}`,
        )
        .set('Authorization', `Bearer ${adminToken}`);
      expect(prefixRes.status).toBe(200);
      expect(
        prefixRes.body.data.items.some(
          (b: { bookingCode: string }) => b.bookingCode === userBookingCode,
        ),
      ).toBe(true);

      const suffix4 = userBookingCode.slice(-4).toLowerCase();
      const suffixRes = await request(app)
        .get(`/api/v1/admin/bookings?bookingCode=${encodeURIComponent(` ${suffix4} `)}`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(suffixRes.status).toBe(200);
      expect(
        suffixRes.body.data.items.some(
          (b: { bookingCode: string }) => b.bookingCode === userBookingCode,
        ),
      ).toBe(true);

      const wildcardRes = await request(app)
        .get(`/api/v1/admin/bookings?bookingCode=${encodeURIComponent('%%%%')}`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(wildcardRes.status).toBe(200);
      expect(wildcardRes.body.data.items).toHaveLength(0);

      const underscoreRes = await request(app)
        .get(`/api/v1/admin/bookings?bookingCode=${encodeURIComponent('____')}`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(underscoreRes.status).toBe(200);
      expect(underscoreRes.body.data.items).toHaveLength(0);

      const backslashRes = await request(app)
        .get(`/api/v1/admin/bookings?bookingCode=${encodeURIComponent('\\\\\\\\')}`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(backslashRes.status).toBe(200);
      expect(backslashRes.body.data.items).toHaveLength(0);

      const shortRes = await request(app)
        .get('/api/v1/admin/bookings?bookingCode=OU3')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(shortRes.status).toBe(400);
      expect(shortRes.body.code).toBe('VALIDATION_ERROR');
    });

    it('returns the complete USER contract when the account has no phone', async () => {
      await prisma.user.update({ where: { id: testUserId }, data: { phoneNumber: null } });
      try {
        const res = await request(app)
          .get(`/api/v1/admin/bookings?bookingCode=${userBookingCode}`)
          .set('Authorization', `Bearer ${adminToken}`);
        expect(res.status).toBe(200);
        expect(res.body.data.items).toHaveLength(1);
        expect(res.body.data.items[0].customer).toEqual(expectedUserCustomer(null));
        expectPublicBooking(res.body.data.items[0]);
      } finally {
        await prisma.user.update({
          where: { id: testUserId },
          data: { phoneNumber: '0901112222' },
        });
      }
    });

    it.each([
      ['missing authentication', false, 401],
      ['CUSTOMER role', true, 403],
    ] as const)('denies admin customer data for %s', async (_label, authenticated, status) => {
      const req = request(app).get(`/api/v1/admin/bookings?bookingCode=${userBookingCode}`);
      if (authenticated) req.set('Authorization', `Bearer ${customerToken}`);
      const res = await req;
      expect(res.status).toBe(status);
      expect(res.body.success).toBe(false);
      expect(res.body.data).toBeUndefined();
      expect(JSON.stringify(res.body)).not.toContain(`${testPrefix}_customer@example.com`);
    });

    it('filters bookings by date using Vietnam (+07:00) day boundaries [dayStart, dayEnd)', async () => {
      const res = await request(app)
        .get(`/api/v1/admin/bookings?date=${targetDateStr}&limit=100`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      const codes = res.body.data.items.map((b: { bookingCode: string }) => b.bookingCode);
      // Included: day bookings and exactly 00:00 VN start booking
      expect(codes).toContain(userBookingCode);
      expect(codes).toContain(guestBookingCode);
      expect(codes).toContain(cancelledMidnightCode);

      // Excluded: exactly 00:00 VN on next day (upper bound exclusive)
      expect(codes).not.toContain(noShowNextDayCode);

      // Excluded: overnight starting on previous VN day (23:00 VN)
      expect(codes).not.toContain(overnightPrevDayCode);
    });

    it('filters bookings by status across all 4 BookingStatus values', async () => {
      const resConfirmed = await request(app)
        .get('/api/v1/admin/bookings?status=CONFIRMED&limit=100')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(resConfirmed.status).toBe(200);
      const confirmedCodes = resConfirmed.body.data.items.map(
        (b: { bookingCode: string }) => b.bookingCode,
      );
      expect(confirmedCodes).toContain(userBookingCode);
      expect(confirmedCodes).not.toContain(guestBookingCode);

      const resCompleted = await request(app)
        .get('/api/v1/admin/bookings?status=COMPLETED&limit=100')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(resCompleted.status).toBe(200);
      const completedCodes = resCompleted.body.data.items.map(
        (b: { bookingCode: string }) => b.bookingCode,
      );
      expect(completedCodes).toContain(guestBookingCode);
      expect(completedCodes).not.toContain(userBookingCode);

      const resCancelled = await request(app)
        .get('/api/v1/admin/bookings?status=CANCELLED&limit=100')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(resCancelled.status).toBe(200);
      const cancelledCodes = resCancelled.body.data.items.map(
        (b: { bookingCode: string }) => b.bookingCode,
      );
      expect(cancelledCodes).toContain(cancelledMidnightCode);

      const resNoShow = await request(app)
        .get('/api/v1/admin/bookings?status=NO_SHOW&limit=100')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(resNoShow.status).toBe(200);
      const noShowCodes = resNoShow.body.data.items.map(
        (b: { bookingCode: string }) => b.bookingCode,
      );
      expect(noShowCodes).toContain(noShowNextDayCode);
    });

    it('combines bookingCode, date, and status with AND logic', async () => {
      const resMatch = await request(app)
        .get(
          `/api/v1/admin/bookings?date=${targetDateStr}&status=COMPLETED&bookingCode=${guestBookingCode}`,
        )
        .set('Authorization', `Bearer ${adminToken}`);
      expect(resMatch.status).toBe(200);
      expect(resMatch.body.data.items).toHaveLength(1);
      expect(resMatch.body.data.items[0].bookingCode).toBe(guestBookingCode);
      expect(resMatch.body.data.items[0].customer).toEqual({
        kind: 'GUEST',
        name: 'Phạm Thị Khách',
        phone: '0977889900',
      });
      expectPublicBooking(resMatch.body.data.items[0]);

      // Confirmed status with guest booking code -> 0 results
      const resMismatch = await request(app)
        .get(
          `/api/v1/admin/bookings?date=${targetDateStr}&status=CONFIRMED&bookingCode=${guestBookingCode}`,
        )
        .set('Authorization', `Bearer ${adminToken}`);
      expect(resMismatch.status).toBe(200);
      expect(resMismatch.body.data.items).toHaveLength(0);
      expect(resMismatch.body.data.pagination.total).toBe(0);
    });

    it('filters by roomId, paymentStatus, from/to VN range, needsRefund, and their combinations (CWB-100)', async () => {
      const paidCancelled = await prisma.booking.create({
        data: {
          bookingCode: testBookingCode(compact(targetDateStr)),
          roomId: maintenanceRoomId,
          startTime: new Date(`${targetDateStr}T10:00:00.000+07:00`),
          endTime: new Date(`${targetDateStr}T12:00:00.000+07:00`),
          totalAmount: new Prisma.Decimal('200.00'),
          status: BookingStatus.CANCELLED,
          paymentStatus: PaymentStatus.PAID,
          paymentMethod: PaymentMethod.CASH,
          guestName: 'Khách Cần Hoàn Tiền',
          guestPhone: '0911000111',
        },
      });
      const partialRefundCancelled = await prisma.booking.create({
        data: {
          bookingCode: testBookingCode(compact(nextDateStr)),
          roomId: maintenanceRoomId,
          startTime: new Date(`${nextDateStr}T10:00:00.000+07:00`),
          endTime: new Date(`${nextDateStr}T12:00:00.000+07:00`),
          totalAmount: new Prisma.Decimal('200.00'),
          refundedAmount: new Prisma.Decimal('100.00'),
          status: BookingStatus.CANCELLED,
          paymentStatus: PaymentStatus.PARTIALLY_REFUNDED,
          paymentMethod: PaymentMethod.QR,
          guestName: 'Khách Hoàn Một Phần',
          guestPhone: '0911000222',
        },
      });
      const paidConfirmed = await prisma.booking.create({
        data: {
          bookingCode: testBookingCode(compact(targetDateStr)),
          roomId: availableRoomId,
          startTime: new Date(`${targetDateStr}T14:00:00.000+07:00`),
          endTime: new Date(`${targetDateStr}T16:00:00.000+07:00`),
          totalAmount: new Prisma.Decimal('400.00'),
          status: BookingStatus.CONFIRMED,
          paymentStatus: PaymentStatus.PAID,
          paymentMethod: PaymentMethod.CASH,
          guestName: 'Khách Đã Trả',
          guestPhone: '0911000333',
        },
      });
      const fullyRefundedCancelled = await prisma.booking.create({
        data: {
          bookingCode: testBookingCode(compact(targetDateStr)),
          roomId: maintenanceRoomId,
          startTime: new Date(`${targetDateStr}T16:00:00.000+07:00`),
          endTime: new Date(`${targetDateStr}T18:00:00.000+07:00`),
          totalAmount: new Prisma.Decimal('200.00'),
          refundedAmount: new Prisma.Decimal('200.00'),
          status: BookingStatus.CANCELLED,
          paymentStatus: PaymentStatus.REFUNDED,
          paymentMethod: PaymentMethod.CASH,
          guestName: 'Khách Đã Hoàn Đủ',
          guestPhone: '0911000444',
        },
      });

      try {
        const roomRes = await request(app)
          .get(`/api/v1/admin/bookings?roomId=${maintenanceRoomId}&limit=100`)
          .set('Authorization', `Bearer ${adminToken}`);
        expect(roomRes.status).toBe(200);
        const roomCodes = roomRes.body.data.items.map(
          (b: { bookingCode: string }) => b.bookingCode,
        );
        expect(roomCodes).toContain(paidCancelled.bookingCode);
        expect(roomCodes).toContain(partialRefundCancelled.bookingCode);
        expect(roomCodes).toContain(fullyRefundedCancelled.bookingCode);
        expect(roomCodes).not.toContain(userBookingCode);

        const paymentRes = await request(app)
          .get('/api/v1/admin/bookings?paymentStatus=PARTIALLY_REFUNDED&limit=100')
          .set('Authorization', `Bearer ${adminToken}`);
        expect(paymentRes.status).toBe(200);
        const partialCodes = paymentRes.body.data.items.map(
          (b: { bookingCode: string }) => b.bookingCode,
        );
        expect(partialCodes).toContain(partialRefundCancelled.bookingCode);
        expect(partialCodes).not.toContain(paidCancelled.bookingCode);

        const singleDayRangeRes = await request(app)
          .get(`/api/v1/admin/bookings?from=${targetDateStr}&to=${targetDateStr}&limit=100`)
          .set('Authorization', `Bearer ${adminToken}`);
        expect(singleDayRangeRes.status).toBe(200);
        const singleDayCodes = singleDayRangeRes.body.data.items.map(
          (b: { bookingCode: string }) => b.bookingCode,
        );
        expect(singleDayCodes).toContain(userBookingCode);
        expect(singleDayCodes).toContain(guestBookingCode);
        expect(singleDayCodes).toContain(cancelledMidnightCode);
        expect(singleDayCodes).not.toContain(overnightPrevDayCode);
        expect(singleDayCodes).not.toContain(noShowNextDayCode);

        const twoDayRangeRes = await request(app)
          .get(`/api/v1/admin/bookings?from=${targetDateStr}&to=${nextDateStr}&limit=100`)
          .set('Authorization', `Bearer ${adminToken}`);
        expect(twoDayRangeRes.status).toBe(200);
        const twoDayCodes = twoDayRangeRes.body.data.items.map(
          (b: { bookingCode: string }) => b.bookingCode,
        );
        expect(twoDayCodes).toContain(userBookingCode);
        expect(twoDayCodes).toContain(noShowNextDayCode);
        expect(twoDayCodes).not.toContain(overnightPrevDayCode);

        const comboRes = await request(app)
          .get(
            `/api/v1/admin/bookings?roomId=${maintenanceRoomId}&paymentStatus=PAID&from=${targetDateStr}&to=${nextDateStr}&limit=100`,
          )
          .set('Authorization', `Bearer ${adminToken}`);
        expect(comboRes.status).toBe(200);
        const comboCodes = comboRes.body.data.items.map(
          (b: { bookingCode: string }) => b.bookingCode,
        );
        expect(comboCodes).toContain(paidCancelled.bookingCode);
        expect(comboCodes).not.toContain(partialRefundCancelled.bookingCode);
        expect(comboCodes).not.toContain(paidConfirmed.bookingCode);

        const refundRes = await request(app)
          .get('/api/v1/admin/bookings?needsRefund=true&limit=100')
          .set('Authorization', `Bearer ${adminToken}`);
        expect(refundRes.status).toBe(200);
        const refundCodes = refundRes.body.data.items.map(
          (b: { bookingCode: string }) => b.bookingCode,
        );
        expect(refundCodes).toContain(paidCancelled.bookingCode);
        expect(refundCodes).toContain(partialRefundCancelled.bookingCode);
        expect(refundCodes).not.toContain(fullyRefundedCancelled.bookingCode);
        expect(refundCodes).not.toContain(cancelledMidnightCode);
        expect(refundCodes).not.toContain(paidConfirmed.bookingCode);

        const nonRefundRes = await request(app)
          .get('/api/v1/admin/bookings?needsRefund=false&limit=100')
          .set('Authorization', `Bearer ${adminToken}`);
        expect(nonRefundRes.status).toBe(200);
        const nonRefundCodes = nonRefundRes.body.data.items.map(
          (b: { bookingCode: string }) => b.bookingCode,
        );
        expect(nonRefundCodes).toContain(fullyRefundedCancelled.bookingCode);
        expect(nonRefundCodes).toContain(paidConfirmed.bookingCode);
        expect(nonRefundCodes).toContain(cancelledMidnightCode);
        expect(nonRefundCodes).not.toContain(paidCancelled.bookingCode);
        expect(nonRefundCodes).not.toContain(partialRefundCancelled.bookingCode);

        const conflictRes = await request(app)
          .get('/api/v1/admin/bookings?needsRefund=true&status=CONFIRMED&limit=100')
          .set('Authorization', `Bearer ${adminToken}`);
        expect(conflictRes.status).toBe(200);
        expect(conflictRes.body.data.items).toHaveLength(0);

        for (const qs of [
          `date=${targetDateStr}&from=${targetDateStr}&to=${nextDateStr}`,
          `from=${targetDateStr}`,
          'from=2026-01-01&to=2026-04-03',
        ]) {
          const badRes = await request(app)
            .get(`/api/v1/admin/bookings?${qs}`)
            .set('Authorization', `Bearer ${adminToken}`);
          expect(badRes.status).toBe(400);
        }
      } finally {
        const bookingIds = [
          paidCancelled.id,
          partialRefundCancelled.id,
          paidConfirmed.id,
          fullyRefundedCancelled.id,
        ];
        await prisma.auditEvent.deleteMany({ where: { entityId: { in: bookingIds } } });
        await prisma.booking.deleteMany({
          where: {
            id: {
              in: bookingIds,
            },
          },
        });
      }
    });

    it('handles pagination properly with stable order and returns empty array on out-of-range page', async () => {
      const page1Res = await request(app)
        .get('/api/v1/admin/bookings?limit=2&page=1')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(page1Res.status).toBe(200);
      expect(page1Res.body.data.items.length).toBeGreaterThanOrEqual(2);
      const page1Ids = page1Res.body.data.items.map((b: { id: string }) => b.id);

      const page2Res = await request(app)
        .get('/api/v1/admin/bookings?limit=2&page=2')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(page2Res.status).toBe(200);
      expect(page2Res.body.data.items.length).toBeGreaterThanOrEqual(1);
      const page2Ids = page2Res.body.data.items.map((b: { id: string }) => b.id);

      // Verify no duplicate IDs between consecutive pages (stable pagination)
      const duplicateIds = page1Ids.filter((id: string) => page2Ids.includes(id));
      expect(duplicateIds).toHaveLength(0);

      const res = await request(app)
        .get('/api/v1/admin/bookings?page=99999&limit=10')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status).toBe(200);
      expect(res.body.data.items).toEqual([]);
      expect(res.body.data.pagination.page).toBe(99999);
      expect(res.body.data.pagination.limit).toBe(10);
    });
  });

  describe('Concurrency & Double-Booking Prevention (Real MySQL Row Locking)', () => {
    it('prevents double-booking when two guest requests target the same room and slot simultaneously', async () => {
      const start = new Date(Date.now() + 120 * 60 * 60 * 1000);
      start.setUTCHours(10, 0, 0, 0); // Within 07:00–22:00 Vietnam
      const end = new Date(start.getTime() + 60 * 60 * 1000);

      // Send concurrent requests
      const [res1, res2] = await Promise.all([
        request(app)
          .post('/api/v1/admin/bookings/guest')
          .set('Authorization', `Bearer ${adminToken}`)
          .send({
            roomId: availableRoomId,
            startTime: start.toISOString(),
            endTime: end.toISOString(),
            guestName: 'Guest Contender 1',
            guestPhone: '0901000001',
          }),
        request(app)
          .post('/api/v1/admin/bookings/guest')
          .set('Authorization', `Bearer ${adminToken}`)
          .send({
            roomId: availableRoomId,
            startTime: start.toISOString(),
            endTime: end.toISOString(),
            guestName: 'Guest Contender 2',
            guestPhone: '0901000002',
          }),
      ]);

      const statuses = [res1.status, res2.status].sort();
      expect(statuses).toEqual([201, 409]);

      // Exactly one booking row exists in DB for this slot
      const committedBookings = await prisma.booking.findMany({
        where: {
          roomId: availableRoomId,
          startTime: start,
          endTime: end,
        },
      });
      expect(committedBookings).toHaveLength(1);
    });

    it('prevents double-booking when guest and customer requests target the same slot simultaneously', async () => {
      const start = new Date(Date.now() + 130 * 60 * 60 * 1000);
      start.setUTCHours(12, 0, 0, 0); // Within 07:00–22:00 Vietnam
      const end = new Date(start.getTime() + 60 * 60 * 1000);

      const [resCustomer, resGuest] = await Promise.all([
        request(app).post('/api/v1/bookings').set('Authorization', `Bearer ${customerToken}`).send({
          roomId: availableRoomId,
          startTime: start.toISOString(),
          endTime: end.toISOString(),
        }),
        request(app)
          .post('/api/v1/admin/bookings/guest')
          .set('Authorization', `Bearer ${adminToken}`)
          .send({
            roomId: availableRoomId,
            startTime: start.toISOString(),
            endTime: end.toISOString(),
            guestName: 'Guest Racing Customer',
            guestPhone: '0902000002',
          }),
      ]);

      const statuses = [resCustomer.status, resGuest.status].sort();
      expect(statuses).toEqual([201, 409]);

      const committedBookings = await prisma.booking.findMany({
        where: {
          roomId: availableRoomId,
          startTime: start,
          endTime: end,
        },
      });
      expect(committedBookings).toHaveLength(1);
    });

    it('allows boundary touching between guest and customer bookings', async () => {
      const slot1Start = new Date(Date.now() + 240 * 60 * 60 * 1000);
      slot1Start.setUTCHours(2, 0, 0, 0); // Within 07:00–22:00 Vietnam
      const slot1End = new Date(slot1Start.getTime() + 60 * 60 * 1000);

      // Slot 2 touches boundary: start = slot1End
      const slot2Start = new Date(slot1End.getTime());
      const slot2End = new Date(slot2Start.getTime() + 60 * 60 * 1000);

      const guestRes = await request(app)
        .post('/api/v1/admin/bookings/guest')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          roomId: availableRoomId,
          startTime: slot1Start.toISOString(),
          endTime: slot1End.toISOString(),
          guestName: 'Guest Slot 1',
          guestPhone: '0903000001',
        });
      expect(guestRes.status).toBe(201);

      const customerRes = await request(app)
        .post('/api/v1/bookings')
        .set('Authorization', `Bearer ${customerToken}`)
        .send({
          roomId: availableRoomId,
          startTime: slot2Start.toISOString(),
          endTime: slot2End.toISOString(),
        });
      expect(customerRes.status).toBe(201);
    });
  });

  describe('PATCH /api/v1/admin/bookings/:id/payment (Real DB Transactions & Locking)', () => {
    it('successfully updates paymentStatus to PAID with CASH', async () => {
      const start = new Date(Date.now() + 150 * 60 * 60 * 1000);
      const end = new Date(start.getTime() + 2 * 60 * 60 * 1000);

      const booking = await prisma.booking.create({
        data: {
          bookingCode: testBookingCode('20261026'),
          roomId: availableRoomId,
          userId: testUserId,
          startTime: start,
          endTime: end,
          totalAmount: new Prisma.Decimal('400.00'),
          status: BookingStatus.CONFIRMED,
          paymentStatus: PaymentStatus.UNPAID,
          paymentMethod: null,
        },
      });

      const res = await request(app)
        .patch(`/api/v1/admin/bookings/${booking.id}/payment`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ paymentMethod: 'CASH' });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.paymentStatus).toBe('PAID');
      expect(res.body.data.paymentMethod).toBe('CASH');
      expect(res.body.data.customer).toEqual(expectedUserCustomer());
      expectPublicBooking(res.body.data);

      const persisted = await prisma.booking.findUnique({ where: { id: booking.id } });
      expect(persisted?.paymentStatus).toBe(PaymentStatus.PAID);
      expect(persisted?.paymentMethod).toBe(PaymentMethod.CASH);
    });

    it('successfully updates paymentStatus to PAID with QR', async () => {
      const start = new Date(Date.now() + 155 * 60 * 60 * 1000);
      const end = new Date(start.getTime() + 2 * 60 * 60 * 1000);

      const booking = await prisma.booking.create({
        data: {
          bookingCode: testBookingCode('20261026'),
          roomId: availableRoomId,
          guestName: 'Guest QR Tester',
          guestPhone: '0904000001',
          startTime: start,
          endTime: end,
          totalAmount: new Prisma.Decimal('400.00'),
          status: BookingStatus.CONFIRMED,
          paymentStatus: PaymentStatus.UNPAID,
          paymentMethod: null,
        },
      });

      const res = await request(app)
        .patch(`/api/v1/admin/bookings/${booking.id}/payment`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ paymentMethod: 'QR' });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.paymentStatus).toBe('PAID');
      expect(res.body.data.paymentMethod).toBe('QR');
      expect(res.body.data.customer).toEqual({
        kind: 'GUEST',
        name: 'Guest QR Tester',
        phone: '0904000001',
      });
      expectPublicBooking(res.body.data);

      const persisted = await prisma.booking.findUnique({ where: { id: booking.id } });
      expect(persisted?.paymentStatus).toBe(PaymentStatus.PAID);
      expect(persisted?.paymentMethod).toBe(PaymentMethod.QR);
    });

    it('is idempotent when confirming already paid booking', async () => {
      const start = new Date(Date.now() + 160 * 60 * 60 * 1000);
      const end = new Date(start.getTime() + 2 * 60 * 60 * 1000);

      const booking = await prisma.booking.create({
        data: {
          bookingCode: testBookingCode('20261026'),
          roomId: availableRoomId,
          userId: testUserId,
          startTime: start,
          endTime: end,
          totalAmount: new Prisma.Decimal('400.00'),
          status: BookingStatus.CONFIRMED,
          paymentStatus: PaymentStatus.PAID,
          paymentMethod: PaymentMethod.CASH,
        },
      });

      const res = await request(app)
        .patch(`/api/v1/admin/bookings/${booking.id}/payment`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ paymentMethod: 'CASH' });

      expect(res.status).toBe(200);
      expect(res.body.data.paymentStatus).toBe('PAID');
    });

    it('returns 409 when attempting to pay a CANCELLED booking', async () => {
      const start = new Date(Date.now() + 165 * 60 * 60 * 1000);
      const end = new Date(start.getTime() + 2 * 60 * 60 * 1000);

      const booking = await prisma.booking.create({
        data: {
          bookingCode: testBookingCode('20261026'),
          roomId: availableRoomId,
          userId: testUserId,
          startTime: start,
          endTime: end,
          totalAmount: new Prisma.Decimal('400.00'),
          status: BookingStatus.CANCELLED,
          paymentStatus: PaymentStatus.UNPAID,
        },
      });

      const res = await request(app)
        .patch(`/api/v1/admin/bookings/${booking.id}/payment`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ paymentMethod: 'CASH' });

      expect(res.status).toBe(409);
      expect(res.body.code).toBe('BOOKING_STATE_CONFLICT');
    });
  });

  it('applies the same booking horizon to admin guest bookings (CWB-75)', async () => {
    const start = new Date(Date.now() + 61 * 24 * 60 * 60 * 1000);
    start.setUTCHours(2, 0, 0, 0);
    const guestName = `Horizon ${randomUUID().slice(0, 8)}`;
    const res = await request(app)
      .post('/api/v1/admin/bookings/guest')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        roomId: availableRoomId,
        startTime: start.toISOString(),
        endTime: new Date(start.getTime() + 60 * 60 * 1000).toISOString(),
        guestName,
        guestPhone: '0907654321',
      });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('BOOKING_HORIZON');
    expect(await prisma.booking.count({ where: { guestName } })).toBe(0);
  });

  describe('PATCH /api/v1/admin/bookings/:id/cancel (Real DB Transactions & Locking)', () => {
    it('cancels confirmed booking and stores cancellation reason', async () => {
      const start = new Date(Date.now() + 170 * 60 * 60 * 1000);
      const end = new Date(start.getTime() + 2 * 60 * 60 * 1000);

      const booking = await prisma.booking.create({
        data: {
          bookingCode: testBookingCode('20261026'),
          roomId: availableRoomId,
          userId: testUserId,
          startTime: start,
          endTime: end,
          totalAmount: new Prisma.Decimal('400.00'),
          status: BookingStatus.CONFIRMED,
          paymentStatus: PaymentStatus.UNPAID,
        },
      });

      const res = await request(app)
        .patch(`/api/v1/admin/bookings/${booking.id}/cancel`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ reason: 'Sự cố bảo trì đột xuất' });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.status).toBe('CANCELLED');
      expect(res.body.data.cancellationReason).toBe('Sự cố bảo trì đột xuất');
      expect(res.body.data.customer).toEqual(expectedUserCustomer());
      expectPublicBooking(res.body.data);

      const persisted = await prisma.booking.findUnique({ where: { id: booking.id } });
      expect(persisted?.status).toBe(BookingStatus.CANCELLED);
      expect(persisted?.cancellationReason).toBe('Sự cố bảo trì đột xuất');
    });

    it('rejects cancelling COMPLETED booking with 409 BOOKING_STATE_CONFLICT', async () => {
      const start = new Date(Date.now() - 10 * 60 * 60 * 1000);
      const end = new Date(start.getTime() + 2 * 60 * 60 * 1000);

      const booking = await prisma.booking.create({
        data: {
          bookingCode: testBookingCode('20261026'),
          roomId: availableRoomId,
          userId: testUserId,
          startTime: start,
          endTime: end,
          totalAmount: new Prisma.Decimal('400.00'),
          status: BookingStatus.COMPLETED,
          paymentStatus: PaymentStatus.PAID,
          paymentMethod: PaymentMethod.CASH,
        },
      });

      const res = await request(app)
        .patch(`/api/v1/admin/bookings/${booking.id}/cancel`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ reason: 'Hủy đơn hoàn tất' });

      expect(res.status).toBe(409);
      expect(res.body.code).toBe('BOOKING_STATE_CONFLICT');
    });

    describe('historical outcomes cannot be cancelled (CWB-71)', () => {
      const HOUR = 60 * 60 * 1000;
      const pastBooking = (data: Partial<Prisma.BookingUncheckedCreateInput>) => {
        const start = new Date(Date.now() - 6 * HOUR);
        return prisma.booking.create({
          data: {
            bookingCode: testBookingCode('20261104'),
            roomId: availableRoomId,
            userId: testUserId,
            startTime: start,
            endTime: new Date(start.getTime() + 2 * HOUR),
            totalAmount: new Prisma.Decimal('400.00'),
            ...data,
          },
        });
      };
      const cancel = (id: string) =>
        request(app)
          .patch(`/api/v1/admin/bookings/${id}/cancel`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ reason: 'probe' });
      const sideEffects = async (id: string) => ({
        audit: await prisma.auditEvent.count({ where: { entityId: id } }),
        outbox: await prisma.emailOutbox.count({ where: { bookingId: id } }),
      });

      it.each([
        [BookingStatus.NO_SHOW, PaymentStatus.UNPAID, null],
        [BookingStatus.COMPLETED, PaymentStatus.PAID, PaymentMethod.CASH],
      ])(
        'rejects cancelling a %s booking with 409 and changes nothing',
        async (status, paymentStatus, paymentMethod) => {
          const booking = await pastBooking({ status, paymentStatus, paymentMethod });

          const res = await cancel(booking.id);

          expect(res.status).toBe(409);
          expect(res.body).toMatchObject({ success: false, code: 'BOOKING_STATE_CONFLICT' });
          const persisted = await prisma.booking.findUniqueOrThrow({ where: { id: booking.id } });
          expect(persisted).toMatchObject({
            status,
            cancellationReason: null,
            paymentStatus,
            paymentMethod,
            updatedAt: booking.updatedAt,
          });
          expect(await sideEffects(booking.id)).toEqual({ audit: 0, outbox: 0 });

          // Lazy no-show evaluation running again keeps the historical outcome.
          await bookingRepository.evaluateNoShowBookings(new Date());
          expect(
            (await prisma.booking.findUniqueOrThrow({ where: { id: booking.id } })).status,
          ).toBe(status);
        },
      );

      it('rejects an ended unattended CONFIRMED booking that lazy evaluation has not marked yet', async () => {
        const booking = await pastBooking({ status: BookingStatus.CONFIRMED });

        const res = await cancel(booking.id);

        expect(res.status).toBe(409);
        expect(res.body.code).toBe('BOOKING_STATE_CONFLICT');
        expect(await sideEffects(booking.id)).toEqual({ audit: 0, outbox: 0 });
        await bookingRepository.evaluateNoShowBookings(new Date(), undefined, booking.id);
        const persisted = await prisma.booking.findUniqueOrThrow({ where: { id: booking.id } });
        expect(persisted.status).toBe(BookingStatus.NO_SHOW);
        expect(persisted.cancellationReason).toBeNull();
      });

      it('still cancels an ended CONFIRMED booking that was checked in or not attendance-tracked', async () => {
        const checkedIn = await pastBooking({
          status: BookingStatus.CONFIRMED,
          checkedInAt: new Date(Date.now() - 5 * HOUR),
        });
        const untracked = await pastBooking({
          status: BookingStatus.CONFIRMED,
          attendanceTrackingEnabled: false,
        });
        for (const booking of [checkedIn, untracked]) {
          const res = await cancel(booking.id);
          expect(res.status).toBe(200);
          expect(res.body.data.status).toBe('CANCELLED');
        }
      });
    });

    it('is idempotent when cancelling already CANCELLED booking', async () => {
      const start = new Date(Date.now() + 175 * 60 * 60 * 1000);
      const end = new Date(start.getTime() + 2 * 60 * 60 * 1000);

      const booking = await prisma.booking.create({
        data: {
          bookingCode: testBookingCode('20261026'),
          roomId: availableRoomId,
          userId: testUserId,
          startTime: start,
          endTime: end,
          totalAmount: new Prisma.Decimal('400.00'),
          status: BookingStatus.CANCELLED,
          cancellationReason: 'Đã hủy trước đó',
          paymentStatus: PaymentStatus.UNPAID,
        },
      });

      const res = await request(app)
        .patch(`/api/v1/admin/bookings/${booking.id}/cancel`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ reason: 'Hủy lần nữa' });

      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('CANCELLED');
    });
  });

  describe('AC5: Check-in / Complete Booking Flow (CONFIRMED -> COMPLETED)', () => {
    it('successfully transitions an ended CONFIRMED booking to COMPLETED', async () => {
      const start = new Date(Date.now() - 4 * 60 * 60 * 1000);
      const end = new Date(start.getTime() + 2 * 60 * 60 * 1000);

      const booking = await prisma.booking.create({
        data: {
          bookingCode: testBookingCode('20261027'),
          roomId: availableRoomId,
          userId: testUserId,
          startTime: start,
          endTime: end,
          checkedInAt: start,
          totalAmount: new Prisma.Decimal('400.00'),
          status: BookingStatus.CONFIRMED,
          paymentStatus: PaymentStatus.PAID,
          paymentMethod: PaymentMethod.CASH,
        },
      });

      const res = await request(app)
        .patch(`/api/v1/admin/bookings/${booking.id}/complete`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.status).toBe('COMPLETED');
      expect(res.body.data.customer).toEqual(expectedUserCustomer());
      expectPublicBooking(res.body.data);

      // Verify persisted state in DB
      const dbBooking = await prisma.booking.findUnique({ where: { id: booking.id } });
      expect(dbBooking?.status).toBe(BookingStatus.COMPLETED);
    });

    it('returns 409 BOOKING_STATE_CONFLICT when completing CANCELLED booking', async () => {
      const start = new Date(Date.now() + 185 * 60 * 60 * 1000);
      const end = new Date(start.getTime() + 2 * 60 * 60 * 1000);

      const booking = await prisma.booking.create({
        data: {
          bookingCode: testBookingCode('20261028'),
          roomId: availableRoomId,
          userId: testUserId,
          startTime: start,
          endTime: end,
          totalAmount: new Prisma.Decimal('400.00'),
          status: BookingStatus.CANCELLED,
          cancellationReason: 'Khách bận',
          paymentStatus: PaymentStatus.UNPAID,
        },
      });

      const res = await request(app)
        .patch(`/api/v1/admin/bookings/${booking.id}/complete`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(409);
      expect(res.body.code).toBe('BOOKING_STATE_CONFLICT');
    });
  });

  describe('AC6: Mark No-Show Flow (CONFIRMED -> NO_SHOW)', () => {
    it('successfully transitions CONFIRMED booking to NO_SHOW and persists in DB', async () => {
      const start = new Date(Date.now() - 4 * 60 * 60 * 1000);
      const end = new Date(start.getTime() + 2 * 60 * 60 * 1000);

      const booking = await prisma.booking.create({
        data: {
          bookingCode: testBookingCode('20261029'),
          roomId: availableRoomId,
          userId: testUserId,
          startTime: start,
          endTime: end,
          totalAmount: new Prisma.Decimal('400.00'),
          status: BookingStatus.CONFIRMED,
          paymentStatus: PaymentStatus.UNPAID,
        },
      });

      const res = await request(app)
        .patch(`/api/v1/admin/bookings/${booking.id}/no-show`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.status).toBe('NO_SHOW');
      expect(res.body.data.customer).toEqual(expectedUserCustomer());
      expectPublicBooking(res.body.data);

      const dbBooking = await prisma.booking.findUnique({ where: { id: booking.id } });
      expect(dbBooking?.status).toBe(BookingStatus.NO_SHOW);
    });
  });

  describe('AC7: Lazy Evaluation of Overdue Bookings', () => {
    it('automatically transitions past overdue CONFIRMED bookings to NO_SHOW on query', async () => {
      // Overdue booking: 5 hours ago to 3 hours ago
      const pastStart = new Date(Date.now() - 5 * 60 * 60 * 1000);
      const pastEnd = new Date(Date.now() - 3 * 60 * 60 * 1000);

      const overdueBooking = await prisma.booking.create({
        data: {
          bookingCode: testBookingCode('20261030'),
          roomId: availableRoomId,
          userId: testUserId,
          startTime: pastStart,
          endTime: pastEnd,
          totalAmount: new Prisma.Decimal('400.00'),
          status: BookingStatus.CONFIRMED,
          paymentStatus: PaymentStatus.UNPAID,
        },
      });

      // Query bookings as admin
      const res = await request(app)
        .get(`/api/v1/admin/bookings?bookingCode=${overdueBooking.bookingCode}`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.items).toHaveLength(1);
      expect(res.body.data.items[0].status).toBe('NO_SHOW');

      // Verify in DB that status transitioned to NO_SHOW
      const updated = await prisma.booking.findUnique({ where: { id: overdueBooking.id } });
      expect(updated?.status).toBe(BookingStatus.NO_SHOW);
    });
  });

  describe('AC8: Revenue Query (Actual vs Potential Revenue)', () => {
    it('computes actualRevenue strictly from PAID bookings and potentialRevenue from active bookings', async () => {
      const codePrefix = randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase();

      // Create 1 PAID booking (200.00)
      const start1 = new Date(Date.now() + 200 * 60 * 60 * 1000);
      const end1 = new Date(start1.getTime() + 1 * 60 * 60 * 1000);
      await prisma.booking.create({
        data: {
          bookingCode: `CS-${codePrefix}-01`,
          roomId: availableRoomId,
          userId: testUserId,
          startTime: start1,
          endTime: end1,
          totalAmount: new Prisma.Decimal('200.00'),
          status: BookingStatus.CONFIRMED,
          paymentStatus: PaymentStatus.PAID,
          paymentMethod: PaymentMethod.QR,
        },
      });

      // Create 1 UNPAID booking (400.00)
      const start2 = new Date(Date.now() + 205 * 60 * 60 * 1000);
      const end2 = new Date(start2.getTime() + 2 * 60 * 60 * 1000);
      await prisma.booking.create({
        data: {
          bookingCode: `CS-${codePrefix}-02`,
          roomId: availableRoomId,
          userId: testUserId,
          startTime: start2,
          endTime: end2,
          totalAmount: new Prisma.Decimal('400.00'),
          status: BookingStatus.CONFIRMED,
          paymentStatus: PaymentStatus.UNPAID,
        },
      });

      // Query revenue for the test room
      const res = await request(app)
        .get(`/api/v1/admin/revenue?roomId=${availableRoomId}`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);

      const actualNum = Number(res.body.data.actualRevenue);
      const potentialNum = Number(res.body.data.potentialRevenue);
      const unpaidNum = Number(res.body.data.unpaidRevenue);

      // actualRevenue must be at least 200.00 and potential at least 600.00
      expect(actualNum).toBeGreaterThanOrEqual(200);
      expect(potentialNum).toBeGreaterThanOrEqual(600);
      expect(unpaidNum).toBeGreaterThanOrEqual(400);
      expect(potentialNum).toBeCloseTo(actualNum + unpaidNum, 2);
    });
  });

  describe('Refund Recording Integration Tests (CWB-83, real MySQL & Audit)', () => {
    it('successfully records full refund for CANCELLED + PAID booking and writes audit log', async () => {
      const code = testBookingCode('20261115');
      const start = new Date(Date.now() + 300 * 3600 * 1000);
      const end = new Date(start.getTime() + 2 * 3600 * 1000);

      const booking = await prisma.booking.create({
        data: {
          bookingCode: code,
          roomId: availableRoomId,
          userId: testUserId,
          startTime: start,
          endTime: end,
          totalAmount: new Prisma.Decimal('300000.00'),
          status: BookingStatus.CANCELLED,
          paymentStatus: PaymentStatus.PAID,
          paymentMethod: PaymentMethod.CASH,
          cancelledAt: new Date(),
          cancelledBy: Role.CUSTOMER,
        },
      });

      const res = await request(app)
        .post(`/api/v1/admin/bookings/${booking.id}/refund`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          amount: 300000,
          method: 'CASH',
          reason: 'Hoàn trả đủ tiền phòng do khách báo hủy sớm',
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.paymentStatus).toBe(PaymentStatus.REFUNDED);
      expect(res.body.data.refundedAmount).toBe('300000.00');
      expectPublicBooking(res.body.data);

      // Verify in DB
      const dbBooking = await prisma.booking.findUnique({
        where: { id: booking.id },
        include: { refunds: true },
      });
      expect(dbBooking?.paymentStatus).toBe(PaymentStatus.REFUNDED);
      expect(dbBooking?.refundedAmount.toFixed(2)).toBe('300000.00');
      expect(dbBooking?.refunds).toHaveLength(1);
      expect(dbBooking?.refunds[0].amount.toFixed(2)).toBe('300000.00');
      expect(dbBooking?.refunds[0].method).toBe(PaymentMethod.CASH);
      expect(dbBooking?.refunds[0].reason).toBe('Hoàn trả đủ tiền phòng do khách báo hủy sớm');
      expect(dbBooking?.refunds[0].actorId).toBe(adminUserId);

      // Verify AuditEvent
      const audit = await prisma.auditEvent.findFirst({
        where: {
          entityType: 'BOOKING',
          entityId: booking.id,
          action: 'BOOKING_REFUNDED',
        },
        orderBy: { sequence: 'desc' },
      });
      expect(audit).not.toBeNull();
      expect(audit?.actorId).toBe(adminUserId);
      expect(audit?.actorRole).toBe(Role.ADMIN);
      expect((audit?.before as Record<string, unknown>).paymentStatus).toBe(PaymentStatus.PAID);
      expect((audit?.after as Record<string, unknown>).paymentStatus).toBe(PaymentStatus.REFUNDED);
    });

    it('handles two consecutive partial refunds until fully refunded, then rejects subsequent refund', async () => {
      const code = testBookingCode('20261115');
      const start = new Date(Date.now() + 310 * 3600 * 1000);
      const end = new Date(start.getTime() + 2 * 3600 * 1000);

      const booking = await prisma.booking.create({
        data: {
          bookingCode: code,
          roomId: availableRoomId,
          userId: testUserId,
          startTime: start,
          endTime: end,
          totalAmount: new Prisma.Decimal('200000.00'),
          status: BookingStatus.CANCELLED,
          paymentStatus: PaymentStatus.PAID,
          paymentMethod: PaymentMethod.QR,
          cancelledAt: new Date(),
          cancelledBy: Role.CUSTOMER,
        },
      });

      // Refund 1: 80,000 VND
      const res1 = await request(app)
        .post(`/api/v1/admin/bookings/${booking.id}/refund`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          amount: 80000,
          method: 'QR',
          reason: 'Hoàn đợt 1',
        });
      expect(res1.status).toBe(200);
      expect(res1.body.data.paymentStatus).toBe(PaymentStatus.PARTIALLY_REFUNDED);
      expect(res1.body.data.refundedAmount).toBe('80000.00');

      // Refund 2: 120,000 VND (completes 200k)
      const res2 = await request(app)
        .post(`/api/v1/admin/bookings/${booking.id}/refund`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          amount: 120000,
          method: 'QR',
          reason: 'Hoàn đợt 2',
        });
      expect(res2.status).toBe(200);
      expect(res2.body.data.paymentStatus).toBe(PaymentStatus.REFUNDED);
      expect(res2.body.data.refundedAmount).toBe('200000.00');

      // Refund 3: any amount on fully refunded booking should fail with 409
      const res3 = await request(app)
        .post(`/api/v1/admin/bookings/${booking.id}/refund`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          amount: 10000,
          method: 'QR',
          reason: 'Hoàn thêm',
        });
      expect(res3.status).toBe(409);
      expect(res3.body.code).toBe('BOOKING_ALREADY_FULLY_REFUNDED');
    });

    it('rejects refund if booking is not CANCELLED', async () => {
      const code = testBookingCode('20261115');
      const start = new Date(Date.now() + 320 * 3600 * 1000);
      const end = new Date(start.getTime() + 2 * 3600 * 1000);

      const booking = await prisma.booking.create({
        data: {
          bookingCode: code,
          roomId: availableRoomId,
          userId: testUserId,
          startTime: start,
          endTime: end,
          totalAmount: new Prisma.Decimal('200000.00'),
          status: BookingStatus.CONFIRMED,
          paymentStatus: PaymentStatus.PAID,
          paymentMethod: PaymentMethod.CASH,
        },
      });

      const res = await request(app)
        .post(`/api/v1/admin/bookings/${booking.id}/refund`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          amount: 100000,
          method: 'CASH',
          reason: 'Hoàn tiền',
        });
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('BOOKING_STATE_CONFLICT');
    });

    it('rejects refund if booking is UNPAID', async () => {
      const code = testBookingCode('20261115');
      const start = new Date(Date.now() + 330 * 3600 * 1000);
      const end = new Date(start.getTime() + 2 * 3600 * 1000);

      const booking = await prisma.booking.create({
        data: {
          bookingCode: code,
          roomId: availableRoomId,
          userId: testUserId,
          startTime: start,
          endTime: end,
          totalAmount: new Prisma.Decimal('200000.00'),
          status: BookingStatus.CANCELLED,
          paymentStatus: PaymentStatus.UNPAID,
          cancelledAt: new Date(),
          cancelledBy: Role.CUSTOMER,
        },
      });

      const res = await request(app)
        .post(`/api/v1/admin/bookings/${booking.id}/refund`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          amount: 100000,
          method: 'CASH',
          reason: 'Hoàn tiền',
        });
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('BOOKING_STATE_CONFLICT');
    });

    it('rejects refund when amount exceeds remaining refundable amount', async () => {
      const code = testBookingCode('20261115');
      const start = new Date(Date.now() + 340 * 3600 * 1000);
      const end = new Date(start.getTime() + 2 * 3600 * 1000);

      const booking = await prisma.booking.create({
        data: {
          bookingCode: code,
          roomId: availableRoomId,
          userId: testUserId,
          startTime: start,
          endTime: end,
          totalAmount: new Prisma.Decimal('150000.00'),
          refundedAmount: new Prisma.Decimal('50000.00'),
          status: BookingStatus.CANCELLED,
          paymentStatus: PaymentStatus.PARTIALLY_REFUNDED,
          paymentMethod: PaymentMethod.CASH,
          cancelledAt: new Date(),
          cancelledBy: Role.CUSTOMER,
        },
      });

      const res = await request(app)
        .post(`/api/v1/admin/bookings/${booking.id}/refund`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          amount: 100001,
          method: 'CASH',
          reason: 'Hoàn vượt mức',
        });
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('REFUND_AMOUNT_EXCEEDED');
    });

    it('deducts refund from actual revenue in revenue API', async () => {
      const code = testBookingCode('20261115');
      const start = new Date(Date.now() - 24 * 3600 * 1000);
      const end = new Date(start.getTime() + 2 * 3600 * 1000);

      const booking = await prisma.booking.create({
        data: {
          bookingCode: code,
          roomId: availableRoomId,
          userId: testUserId,
          startTime: start,
          endTime: end,
          totalAmount: new Prisma.Decimal('500000.00'),
          status: BookingStatus.CANCELLED,
          paymentStatus: PaymentStatus.PAID,
          paymentMethod: PaymentMethod.CASH,
          cancelledAt: new Date(),
          cancelledBy: Role.CUSTOMER,
        },
      });

      const resBefore = await request(app)
        .get(`/api/v1/admin/revenue?roomId=${availableRoomId}`)
        .set('Authorization', `Bearer ${adminToken}`);
      const actualBefore = Number(resBefore.body.data.actualRevenue);

      // Refund 300,000 VND
      await request(app)
        .post(`/api/v1/admin/bookings/${booking.id}/refund`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          amount: 300000,
          method: 'CASH',
          reason: 'Hoàn 300k',
        });

      const resAfter = await request(app)
        .get(`/api/v1/admin/revenue?roomId=${availableRoomId}`)
        .set('Authorization', `Bearer ${adminToken}`);
      const actualAfter = Number(resAfter.body.data.actualRevenue);

      expect(actualAfter).toBeCloseTo(actualBefore - 300000, 2);
    });

    it('throws REFUND_AMOUNT_INVALID when repository receives refundAmount <= 0 (Defense-in-depth, F4 Regression)', async () => {
      const code = testBookingCode('20261115');
      const start = new Date(Date.now() + 350 * 3600 * 1000);
      const end = new Date(start.getTime() + 2 * 3600 * 1000);

      const booking = await prisma.booking.create({
        data: {
          bookingCode: code,
          roomId: availableRoomId,
          userId: testUserId,
          startTime: start,
          endTime: end,
          totalAmount: new Prisma.Decimal('200000.00'),
          status: BookingStatus.CANCELLED,
          paymentStatus: PaymentStatus.PAID,
          paymentMethod: PaymentMethod.CASH,
          cancelledAt: new Date(),
          cancelledBy: Role.CUSTOMER,
        },
      });

      await expect(
        bookingRepository.recordRefundForAdmin(booking.id, {
          amount: 0,
          method: PaymentMethod.CASH,
          reason: 'Hoàn 0đ',
        }),
      ).rejects.toMatchObject({
        code: 'REFUND_AMOUNT_INVALID',
        statusCode: 400,
      });

      await expect(
        bookingRepository.recordRefundForAdmin(booking.id, {
          amount: -50000,
          method: PaymentMethod.CASH,
          reason: 'Hoàn âm',
        }),
      ).rejects.toMatchObject({
        code: 'REFUND_AMOUNT_INVALID',
        statusCode: 400,
      });
    });

    it('handles concurrent refund requests using Promise.all without double refund exceeding total amount (F8 Concurrency)', async () => {
      const code = testBookingCode('20261115');
      const start = new Date(Date.now() + 360 * 3600 * 1000);
      const end = new Date(start.getTime() + 2 * 3600 * 1000);

      const booking = await prisma.booking.create({
        data: {
          bookingCode: code,
          roomId: availableRoomId,
          userId: testUserId,
          startTime: start,
          endTime: end,
          totalAmount: new Prisma.Decimal('200000.00'),
          status: BookingStatus.CANCELLED,
          paymentStatus: PaymentStatus.PAID,
          paymentMethod: PaymentMethod.CASH,
          cancelledAt: new Date(),
          cancelledBy: Role.CUSTOMER,
        },
      });

      // Fire 2 concurrent refund requests for 150,000 VND each.
      // Total = 300,000 VND > 200,000 VND. Only one must succeed!
      const [res1, res2] = await Promise.all([
        request(app)
          .post(`/api/v1/admin/bookings/${booking.id}/refund`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send({
            amount: 150000,
            method: 'CASH',
            reason: 'Concurrent refund request 1',
          }),
        request(app)
          .post(`/api/v1/admin/bookings/${booking.id}/refund`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send({
            amount: 150000,
            method: 'CASH',
            reason: 'Concurrent refund request 2',
          }),
      ]);

      const statuses = [res1.status, res2.status].sort();
      expect(statuses[0]).toBe(200);
      expect([400, 409]).toContain(statuses[1]);

      // Check DB state: exactly 150,000 refunded, not 300,000
      const updated = await prisma.booking.findUnique({
        where: { id: booking.id },
        include: { refunds: true },
      });
      expect(updated?.refundedAmount.toFixed(2)).toBe('150000.00');
      expect(updated?.paymentStatus).toBe(PaymentStatus.PARTIALLY_REFUNDED);
      expect(updated?.refunds).toHaveLength(1);
    });
  });
});
