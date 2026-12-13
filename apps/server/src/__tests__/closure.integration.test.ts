import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { Role, RoomStatus, BookingStatus, PaymentStatus, Prisma } from '@prisma/client';
import app from '../app.js';
import prisma from '../utils/prisma.util.js';
import { generateToken } from '../utils/jwt.util.js';
import {
  CLOSURE_ENDED_MESSAGE,
  CLOSURE_RANGE_ORDER_MESSAGE,
  CLOSURE_SLOT_ALIGNMENT_MESSAGES,
} from '../validators/admin-closure.validator.js';
import { TestAccounts } from './support/test-accounts.js';
import { testBookingCode } from './support/test-booking-code.js';

describe('Admin Closure API & Availability/Booking Blocking Integration Tests (MySQL)', () => {
  const accounts = new TestAccounts();
  beforeAll(() => accounts.persist());
  afterAll(() => accounts.cleanup());

  const testPrefix = `closure_test_${randomUUID().slice(0, 8)}`;
  const SUITE_ANCHOR_MS = Date.now();
  const vnFutureDate = (daysAhead: number) =>
    new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(
      new Date(SUITE_ANCHOR_MS + daysAhead * 24 * 60 * 60 * 1000),
    );
  const day1 = vnFutureDate(20);
  const day2 = vnFutureDate(21);
  const day3 = vnFutureDate(22);
  const day4 = vnFutureDate(23);
  const holidayDate = vnFutureDate(35);
  const compactDate = (d: string) => d.replace(/-/g, '');
  const adminUserId = `admin_${randomUUID().slice(0, 8)}`;
  const adminToken = accounts.token(Role.ADMIN, adminUserId);
  let customerToken: string;

  const DAY_MS = 24 * 60 * 60 * 1000;
  function futureUtcSlot(
    daysAhead: number,
    startHourUtc: number,
    endHourUtc: number,
  ): { startTime: string; endTime: string; dateCompact: string } {
    const day = new Date(Date.now() + daysAhead * DAY_MS);
    const start = new Date(day);
    start.setUTCHours(startHourUtc, 0, 0, 0);
    const end = new Date(day);
    end.setUTCHours(endHourUtc, 0, 0, 0);
    return {
      startTime: start.toISOString(),
      endTime: end.toISOString(),
      dateCompact: start.toISOString().slice(0, 10).replace(/-/g, ''),
    };
  }

  async function waitForRowLocked(
    probe: () => Promise<unknown>,
    label: string,
    timeoutMs = 3000,
  ): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      try {
        await probe();
      } catch (err) {
        const msg = String(err);
        if (msg.includes('3572') || msg.toLowerCase().includes('nowait')) {
          return;
        }
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, 15));
    }
    throw new Error(`Timed out waiting for row lock: ${label}`);
  }

  async function waitForBlockedMysqlQueries(
    predicate: (infoLower: string, rawInfo: string) => boolean,
    minCount: number,
    label: string,
    timeoutMs = 4000,
  ): Promise<string[]> {
    type ProcessListRow = { INFO: string | null };
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const rows = await prisma.$queryRaw<ProcessListRow[]>(
        Prisma.sql`SELECT INFO FROM information_schema.PROCESSLIST WHERE DB = DATABASE() AND ID != CONNECTION_ID() AND COMMAND != 'Sleep' AND INFO IS NOT NULL`,
      );
      const matched = rows
        .map((r) => r.INFO ?? '')
        .filter((raw) => predicate(raw.toLowerCase(), raw));
      if (matched.length >= minCount) {
        return matched;
      }
      await new Promise((resolve) => setTimeout(resolve, 15));
    }
    throw new Error(`Timed out waiting for ${minCount} blocked MySQL query(ies): ${label}`);
  }

  let testUserId: string;
  let testRoomAId: string;
  let testRoomBId: string;

  beforeAll(async () => {
    const user = await prisma.user.create({
      data: {
        email: `${testPrefix}_customer@example.com`,
        passwordHash: '$2a$10$abcdefghijklmnopqrstuu',
        fullName: 'Closure Test Customer',
        role: Role.CUSTOMER,
        emailVerifiedAt: new Date(),
      },
    });
    testUserId = user.id;
    customerToken = accounts.token(Role.CUSTOMER, user.id);

    const roomA = await prisma.room.create({
      data: {
        name: `${testPrefix}_RoomA`,
        capacity: 10,
        pricePerHour: new Prisma.Decimal('100.00'),
        status: RoomStatus.AVAILABLE,
      },
    });
    testRoomAId = roomA.id;

    const roomB = await prisma.room.create({
      data: {
        name: `${testPrefix}_RoomB`,
        capacity: 20,
        pricePerHour: new Prisma.Decimal('200.00'),
        status: RoomStatus.AVAILABLE,
      },
    });
    testRoomBId = roomB.id;
  });

  afterAll(async () => {
    const cwb96Rooms = await prisma.room.findMany({
      where: { name: { startsWith: `${testPrefix}_cwb96_` } },
      select: { id: true },
    });
    const allTestRoomIds = [testRoomAId, testRoomBId, ...cwb96Rooms.map((r) => r.id)].filter(
      Boolean,
    );
    const actorIds = [adminUserId, testUserId].filter(Boolean);
    const closureWhere = {
      OR: [{ roomId: { in: allTestRoomIds } }, { reason: { contains: testPrefix } }],
    };
    const [closures, bookings] = await Promise.all([
      prisma.closure.findMany({ where: closureWhere, select: { id: true } }),
      allTestRoomIds.length > 0
        ? prisma.booking.findMany({
            where: { roomId: { in: allTestRoomIds } },
            select: { id: true },
          })
        : Promise.resolve([]),
    ]);
    const entityIds = [
      ...actorIds,
      ...allTestRoomIds,
      ...closures.map((c) => c.id),
      ...bookings.map((b) => b.id),
    ];
    const auditOr = [
      ...(actorIds.length > 0 ? [{ actorId: { in: actorIds } }] : []),
      ...(entityIds.length > 0 ? [{ entityId: { in: entityIds } }] : []),
    ];
    if (auditOr.length > 0) {
      await prisma.auditEvent.deleteMany({ where: { OR: auditOr } });
    }
    await prisma.closure.deleteMany({ where: closureWhere });
    if (allTestRoomIds.length > 0) {
      await prisma.booking.deleteMany({
        where: {
          roomId: { in: allTestRoomIds },
        },
      });
      await prisma.room.deleteMany({
        where: { id: { in: allTestRoomIds } },
      });
    }
    if (testUserId) {
      await prisma.user.deleteMany({
        where: { id: testUserId },
      });
    }
  });

  describe('1. Auth & RBAC Protection', () => {
    it('rejects unauthenticated request with 401', async () => {
      const res = await request(app).get('/api/v1/admin/closures');
      expect(res.status).toBe(401);
    });

    it('rejects customer role with 403', async () => {
      const res = await request(app)
        .get('/api/v1/admin/closures')
        .set('Authorization', `Bearer ${customerToken}`);
      expect(res.status).toBe(403);
    });

    it('rejects customer role when creating closure with 403', async () => {
      const res = await request(app)
        .post('/api/v1/admin/closures')
        .set('Authorization', `Bearer ${customerToken}`)
        .send({
          startTime: `${holidayDate}T08:00:00.000Z`,
          endTime: `${holidayDate}T18:00:00.000Z`,
          reason: 'Christmas Holiday',
        });
      expect(res.status).toBe(403);
    });
  });

  describe('2. AC 1: CRUD Admin & Audit Trail', () => {
    let createdClosureId: string;

    it('creates a facility-wide closure and records AuditEvent', async () => {
      const res = await request(app)
        .post('/api/v1/admin/closures')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          roomId: null,
          startTime: `${holidayDate}T01:00:00.000Z`, // 08:00 VN
          endTime: `${holidayDate}T11:00:00.000Z`, // 18:00 VN
          reason: `${testPrefix} Nghỉ lễ Giáng sinh toàn cơ sở`,
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.roomId).toBeNull();
      expect(res.body.data.reason).toBe(`${testPrefix} Nghỉ lễ Giáng sinh toàn cơ sở`);
      createdClosureId = res.body.data.id;

      const audit = await prisma.auditEvent.findFirst({
        where: {
          entityType: 'CLOSURE',
          entityId: createdClosureId,
          action: 'CLOSURE_CREATED',
        },
      });
      expect(audit).not.toBeNull();
      expect(audit?.actorRole).toBe(Role.ADMIN);
    });

    it('retrieves closure by ID', async () => {
      const res = await request(app)
        .get(`/api/v1/admin/closures/${createdClosureId}`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.id).toBe(createdClosureId);
      expect(res.body.data.createdBy).toBeDefined();
    });

    it('updates closure and records AuditEvent', async () => {
      const res = await request(app)
        .patch(`/api/v1/admin/closures/${createdClosureId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          reason: `${testPrefix} Nghỉ lễ Giáng sinh (Cập nhật)`,
        });

      expect(res.status).toBe(200);
      expect(res.body.data.reason).toBe(`${testPrefix} Nghỉ lễ Giáng sinh (Cập nhật)`);

      const audit = await prisma.auditEvent.findFirst({
        where: {
          entityType: 'CLOSURE',
          entityId: createdClosureId,
          action: 'CLOSURE_UPDATED',
        },
      });
      expect(audit).not.toBeNull();
    });

    it('lists closures with pagination', async () => {
      const res = await request(app)
        .get('/api/v1/admin/closures?page=1&limit=10')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.items).toBeInstanceOf(Array);
      expect(res.body.data.items.some((c: { id: string }) => c.id === createdClosureId)).toBe(true);
    });

    it('deletes closure and records AuditEvent', async () => {
      const res = await request(app)
        .delete(`/api/v1/admin/closures/${createdClosureId}`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);

      const audit = await prisma.auditEvent.findFirst({
        where: {
          entityType: 'CLOSURE',
          entityId: createdClosureId,
          action: 'CLOSURE_DELETED',
        },
      });
      expect(audit).not.toBeNull();

      // Verify deletion
      const check = await prisma.closure.findUnique({ where: { id: createdClosureId } });
      expect(check).toBeNull();
    });
  });

  describe('3. AC 3: Warning on Conflicting CONFIRMED Bookings', () => {
    const bookingStart = new Date(`${day1}T03:00:00.000Z`); // 10:00 VN
    const bookingEnd = new Date(`${day1}T05:00:00.000Z`); // 12:00 VN
    let conflictingBookingCode: string;

    beforeAll(async () => {
      conflictingBookingCode = testBookingCode(compactDate(day1));
      await prisma.booking.create({
        data: {
          bookingCode: conflictingBookingCode,
          userId: testUserId,
          roomId: testRoomAId,
          startTime: bookingStart,
          endTime: bookingEnd,
          totalAmount: new Prisma.Decimal('200.00'),
          status: BookingStatus.CONFIRMED,
          paymentStatus: PaymentStatus.UNPAID,
        },
      });
    });

    it('rejects closure creation with 409 CLOSURE_HAS_CONFLICTING_BOOKINGS without cancel when not acknowledged', async () => {
      const res = await request(app)
        .post('/api/v1/admin/closures')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          roomId: testRoomAId,
          startTime: `${day1}T02:00:00.000Z`, // 09:00 VN
          endTime: `${day1}T06:00:00.000Z`, // 13:00 VN
          reason: `${testPrefix} Sửa phòng đột xuất`,
        });

      expect(res.status).toBe(409);
      expect(res.body.code).toBe('CLOSURE_HAS_CONFLICTING_BOOKINGS');
      expect(res.body.details.conflictingBookingCount).toBe(1);
      expect(res.body.details.bookings[0].bookingCode).toBe(conflictingBookingCode);

      // Verify booking was NOT cancelled!
      const booking = await prisma.booking.findUnique({
        where: { bookingCode: conflictingBookingCode },
      });
      expect(booking?.status).toBe(BookingStatus.CONFIRMED);
    });

    it('creates closure when acknowledgeConflictingBookings is true without cancelling bookings', async () => {
      const res = await request(app)
        .post('/api/v1/admin/closures')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          roomId: testRoomAId,
          startTime: `${day1}T02:00:00.000Z`,
          endTime: `${day1}T06:00:00.000Z`,
          reason: `${testPrefix} Sửa phòng đột xuất`,
          acknowledgeConflictingBookings: true,
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);

      // Verify booking is still CONFIRMED
      const booking = await prisma.booking.findUnique({
        where: { bookingCode: conflictingBookingCode },
      });
      expect(booking?.status).toBe(BookingStatus.CONFIRMED);
    });
  });

  describe('4. AC 2: Availability Endpoint Reflects CLOSED with Reason', () => {
    it('prioritizes BOOKED over CLOSED while keeping reason on overlapping slots in GET /rooms/:id/availability', async () => {
      const availDate = vnFutureDate(24);
      let availRoomId: string | undefined;

      try {
        const availRoom = await prisma.room.create({
          data: {
            name: `${testPrefix}_AvailRoom`,
            capacity: 6,
            pricePerHour: new Prisma.Decimal('150.00'),
            status: RoomStatus.AVAILABLE,
          },
        });
        availRoomId = availRoom.id;

        await prisma.booking.createMany({
          data: [
            {
              bookingCode: testBookingCode(compactDate(availDate)),
              userId: testUserId,
              roomId: availRoomId,
              startTime: new Date(`${availDate}T00:00:00.000Z`),
              endTime: new Date(`${availDate}T02:00:00.000Z`),
              totalAmount: new Prisma.Decimal('300.00'),
              status: BookingStatus.CONFIRMED,
              paymentStatus: PaymentStatus.UNPAID,
            },
            {
              bookingCode: testBookingCode(compactDate(availDate)),
              userId: testUserId,
              roomId: availRoomId,
              startTime: new Date(`${availDate}T03:00:00.000Z`),
              endTime: new Date(`${availDate}T05:00:00.000Z`),
              totalAmount: new Prisma.Decimal('300.00'),
              status: BookingStatus.CONFIRMED,
              paymentStatus: PaymentStatus.UNPAID,
            },
          ],
        });

        const createClosureRes = await request(app)
          .post('/api/v1/admin/closures')
          .set('Authorization', `Bearer ${adminToken}`)
          .send({
            roomId: availRoomId,
            startTime: `${availDate}T02:00:00.000Z`,
            endTime: `${availDate}T06:00:00.000Z`,
            reason: `${testPrefix} Sửa phòng đột xuất`,
            acknowledgeConflictingBookings: true,
          });
        expect(createClosureRes.status).toBe(201);

        const res = await request(app).get(
          `/api/v1/rooms/${availRoomId}/availability?date=${availDate}`,
        );
        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);

        const slots = res.body.data.slots as Array<{
          startTime: string;
          endTime: string;
          status: string;
          reason?: string;
        }>;
        const closedSlots = slots.filter((s) => s.status === 'CLOSED');
        const bookedSlots = slots.filter((s) => s.status === 'BOOKED');

        // Closure is 02:00-06:00 UTC (8 slots), overlapping booking is 03:00-05:00 UTC (4 slots)
        expect(closedSlots).toHaveLength(4);
        expect(closedSlots.map((s) => s.startTime)).toEqual([
          `${availDate}T02:00:00.000Z`,
          `${availDate}T02:30:00.000Z`,
          `${availDate}T05:00:00.000Z`,
          `${availDate}T05:30:00.000Z`,
        ]);
        for (const s of closedSlots) {
          expect(s.reason).toContain('Sửa phòng đột xuất');
        }

        // 4 slots outside closure (00:00-02:00) + 4 slots overlapping closure (03:00-05:00)
        expect(bookedSlots).toHaveLength(8);
        const outsideBookedSlots = bookedSlots.filter(
          (s) => s.startTime < `${availDate}T02:00:00.000Z`,
        );
        expect(outsideBookedSlots).toHaveLength(4);
        for (const s of outsideBookedSlots) {
          expect(s.reason).toBeUndefined();
        }

        const overlappedBookedSlots = bookedSlots.filter(
          (s) =>
            s.startTime >= `${availDate}T03:00:00.000Z` &&
            s.startTime < `${availDate}T05:00:00.000Z`,
        );
        expect(overlappedBookedSlots).toHaveLength(4);
        for (const s of overlappedBookedSlots) {
          expect(s.reason).toContain('Sửa phòng đột xuất');
        }
      } finally {
        if (availRoomId) {
          await prisma.closure.deleteMany({ where: { roomId: availRoomId } });
          await prisma.booking.deleteMany({ where: { roomId: availRoomId } });
          await prisma.room.deleteMany({ where: { id: availRoomId } });
        }
      }
    });
  });

  describe('5. AC 2 & AC 5: Booking Creation & Reschedule Blocking in Transaction', () => {
    // Closure is active on testRoomAId from day1 02:00 UTC to 06:00 UTC (09:00 - 13:00 VN)
    it('blocks booking creation inside closure with 409 ROOM_CLOSED', async () => {
      const res = await request(app)
        .post('/api/v1/bookings')
        .set('Authorization', `Bearer ${customerToken}`)
        .send({
          roomId: testRoomAId,
          startTime: `${day1}T02:00:00.000Z`, // 09:00 VN
          endTime: `${day1}T04:00:00.000Z`, // 11:00 VN
        });

      expect(res.status).toBe(409);
      expect(res.body.code).toBe('ROOM_CLOSED');
      expect(res.body.details.reason).toContain('Sửa phòng đột xuất');
    });

    it('blocks partial overlap (starts before closure, ends inside) with 409 ROOM_CLOSED', async () => {
      const res = await request(app)
        .post('/api/v1/bookings')
        .set('Authorization', `Bearer ${customerToken}`)
        .send({
          roomId: testRoomAId,
          startTime: `${day1}T01:00:00.000Z`, // 08:00 VN
          endTime: `${day1}T03:00:00.000Z`, // 10:00 VN (overlaps 02:00-03:00)
        });

      expect(res.status).toBe(409);
      expect(res.body.code).toBe('ROOM_CLOSED');
    });

    it('blocks partial overlap (starts inside closure, ends after) with 409 ROOM_CLOSED', async () => {
      const res = await request(app)
        .post('/api/v1/bookings')
        .set('Authorization', `Bearer ${customerToken}`)
        .send({
          roomId: testRoomAId,
          startTime: `${day1}T05:00:00.000Z`, // 12:00 VN
          endTime: `${day1}T07:00:00.000Z`, // 14:00 VN (overlaps 05:00-06:00)
        });

      expect(res.status).toBe(409);
      expect(res.body.code).toBe('ROOM_CLOSED');
    });

    it('allows boundary touching: booking ends exactly when closure starts', async () => {
      // 07:00 to 09:00 VN (00:00 to 02:00 UTC)
      const res = await request(app)
        .post('/api/v1/bookings')
        .set('Authorization', `Bearer ${customerToken}`)
        .send({
          roomId: testRoomAId,
          startTime: `${day1}T00:00:00.000Z`,
          endTime: `${day1}T02:00:00.000Z`,
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
    });

    it('allows boundary touching: booking starts exactly when closure ends', async () => {
      // 13:00 to 15:00 VN (06:00 to 08:00 UTC)
      const res = await request(app)
        .post('/api/v1/bookings')
        .set('Authorization', `Bearer ${customerToken}`)
        .send({
          roomId: testRoomAId,
          startTime: `${day1}T06:00:00.000Z`,
          endTime: `${day1}T08:00:00.000Z`,
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
    });

    it('allows booking on Room B when closure is specific to Room A', async () => {
      // 09:00 to 11:00 VN on Room B
      const res = await request(app)
        .post('/api/v1/bookings')
        .set('Authorization', `Bearer ${customerToken}`)
        .send({
          roomId: testRoomBId,
          startTime: `${day1}T02:00:00.000Z`,
          endTime: `${day1}T04:00:00.000Z`,
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
    });

    it('blocks walk-in guest booking inside closure with 409 ROOM_CLOSED', async () => {
      const res = await request(app)
        .post('/api/v1/admin/bookings/guest')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          roomId: testRoomAId,
          guestName: 'Walk-in Guest',
          guestPhone: '0987654321',
          startTime: `${day1}T03:00:00.000Z`,
          endTime: `${day1}T05:00:00.000Z`,
        });

      expect(res.status).toBe(409);
      expect(res.body.code).toBe('ROOM_CLOSED');
    });

    it('blocks reschedule into closed slot with 409 ROOM_CLOSED', async () => {
      // Create a valid booking at 10:00-12:00 UTC (17:00-19:00 VN)
      const validBooking = await prisma.booking.create({
        data: {
          bookingCode: testBookingCode(compactDate(day1)),
          userId: testUserId,
          roomId: testRoomAId,
          startTime: new Date(`${day1}T10:00:00.000Z`),
          endTime: new Date(`${day1}T12:00:00.000Z`),
          totalAmount: new Prisma.Decimal('200.00'),
          status: BookingStatus.CONFIRMED,
          paymentStatus: PaymentStatus.UNPAID,
        },
      });

      // Try to reschedule into 02:00-04:00 UTC (closed slot)
      const res = await request(app)
        .patch(`/api/v1/bookings/${validBooking.id}`)
        .set('Authorization', `Bearer ${customerToken}`)
        .send({
          startTime: `${day1}T02:00:00.000Z`,
          endTime: `${day1}T04:00:00.000Z`,
        });

      expect(res.status).toBe(409);
      expect(res.body.code).toBe('ROOM_CLOSED');
    });

    it('facility-wide closure (roomId: null) blocks booking creation, guest booking, reschedule, and marks availability slots CLOSED on all rooms', async () => {
      const user2 = await prisma.user.create({
        data: {
          email: `${testPrefix}_customer2@example.com`,
          passwordHash: '$2a$10$abcdefghijklmnopqrstuu',
          fullName: 'Closure Test Customer 2',
          role: Role.CUSTOMER,
          emailVerifiedAt: new Date(),
        },
      });
      const customer2Token = accounts.token(Role.CUSTOMER, user2.id);

      try {
        // Create facility-wide closure on day2 02:00-05:00 UTC (09:00-12:00 VN)
        const createClosureRes = await request(app)
          .post('/api/v1/admin/closures')
          .set('Authorization', `Bearer ${adminToken}`)
          .send({
            roomId: null,
            startTime: `${day2}T02:00:00.000Z`,
            endTime: `${day2}T05:00:00.000Z`,
            reason: `${testPrefix} Khử khuẩn toàn cơ sở`,
          });
        expect(createClosureRes.status).toBe(201);

        // 1. Availability on Room B reflects CLOSED
        const availRes = await request(app).get(
          `/api/v1/rooms/${testRoomBId}/availability?date=${day2}`,
        );
        expect(availRes.status).toBe(200);
        const closedSlots = availRes.body.data.slots.filter(
          (s: { status: string }) => s.status === 'CLOSED',
        );
        expect(closedSlots).toHaveLength(6); // 3 hours = 6 slots
        expect(closedSlots[0].reason).toContain('Khử khuẩn toàn cơ sở');

        // 2. Customer booking on Room B is blocked with 409 ROOM_CLOSED
        const bookRes = await request(app)
          .post('/api/v1/bookings')
          .set('Authorization', `Bearer ${customer2Token}`)
          .send({
            roomId: testRoomBId,
            startTime: `${day2}T02:00:00.000Z`,
            endTime: `${day2}T04:00:00.000Z`,
          });
        expect(bookRes.status).toBe(409);
        expect(bookRes.body.code).toBe('ROOM_CLOSED');

        // 3. Admin guest booking on Room B is blocked with 409 ROOM_CLOSED
        const guestRes = await request(app)
          .post('/api/v1/admin/bookings/guest')
          .set('Authorization', `Bearer ${adminToken}`)
          .send({
            roomId: testRoomBId,
            guestName: 'Guest Facility Closure',
            guestPhone: '0911223344',
            startTime: `${day2}T03:00:00.000Z`,
            endTime: `${day2}T05:00:00.000Z`,
          });
        expect(guestRes.status).toBe(409);
        expect(guestRes.body.code).toBe('ROOM_CLOSED');

        // 4. Reschedule into facility-wide closure on Room B is blocked with 409 ROOM_CLOSED
        const openBooking = await prisma.booking.create({
          data: {
            bookingCode: testBookingCode(compactDate(day2)),
            userId: user2.id,
            roomId: testRoomBId,
            startTime: new Date(`${day2}T07:00:00.000Z`),
            endTime: new Date(`${day2}T09:00:00.000Z`),
            totalAmount: new Prisma.Decimal('400.00'),
            status: BookingStatus.CONFIRMED,
            paymentStatus: PaymentStatus.UNPAID,
          },
        });
        const reschedRes = await request(app)
          .patch(`/api/v1/bookings/${openBooking.id}`)
          .set('Authorization', `Bearer ${customer2Token}`)
          .send({
            startTime: `${day2}T02:00:00.000Z`,
            endTime: `${day2}T04:00:00.000Z`,
          });
        expect(reschedRes.status).toBe(409);
        expect(reschedRes.body.code).toBe('ROOM_CLOSED');
      } finally {
        const user2Bookings = await prisma.booking.findMany({
          where: { userId: user2.id },
          select: { id: true },
        });
        await prisma.auditEvent.deleteMany({
          where: {
            OR: [
              { actorId: user2.id },
              { entityId: { in: [user2.id, ...user2Bookings.map((b) => b.id)] } },
            ],
          },
        });
        await prisma.booking.deleteMany({ where: { userId: user2.id } });
        await prisma.user.deleteMany({ where: { id: user2.id } });
      }
    });
  });

  describe('6. Filter, Validation, Audit & Dashboard Schedule Regression Tests', () => {
    it('does not return past closures when both upcoming=true and a past from parameter are provided', async () => {
      const pastClosure = await prisma.closure.create({
        data: {
          roomId: testRoomAId,
          startTime: new Date('2025-01-10T01:00:00.000Z'),
          endTime: new Date('2025-01-10T05:00:00.000Z'),
          reason: `${testPrefix} Past closure`,
          createdById: testUserId,
        },
      });

      const res = await request(app)
        .get(
          `/api/v1/admin/closures?roomId=${testRoomAId}&upcoming=true&from=2025-01-01T00:00:00.000Z`,
        )
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.items.some((c: { id: string }) => c.id === pastClosure.id)).toBe(false);
    });

    it('skips CLOSURE_UPDATED audit event when PATCH payload does not change any field and returns details on single-bound time violation', async () => {
      const createdRes = await request(app)
        .post('/api/v1/admin/closures')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          roomId: testRoomBId,
          startTime: `${day3}T02:00:00.000Z`,
          endTime: `${day3}T05:00:00.000Z`,
          reason: `${testPrefix} No-op test`,
        });
      expect(createdRes.status).toBe(201);
      const closureId = createdRes.body.data.id;

      // 1. Update with identical reason (including surrounding whitespace) -> 200 OK, full DTO, 0 CLOSURE_UPDATED events
      const noopRes = await request(app)
        .patch(`/api/v1/admin/closures/${closureId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          roomId: testRoomBId,
          startTime: `${day3}T02:00:00.000Z`,
          endTime: `${day3}T05:00:00.000Z`,
          reason: `  ${testPrefix} No-op test  `,
        });
      expect(noopRes.status).toBe(200);
      expect(noopRes.body.data).toMatchObject({
        id: closureId,
        roomId: testRoomBId,
        room: { id: testRoomBId, name: `${testPrefix}_RoomB` },
        reason: `${testPrefix} No-op test`,
        createdBy: {
          id: createdRes.body.data.createdById,
          fullName: 'Integration ADMIN',
        },
        updatedAt: createdRes.body.data.updatedAt,
      });

      const updateAudits = await prisma.auditEvent.count({
        where: {
          entityType: 'CLOSURE',
          entityId: closureId,
          action: 'CLOSURE_UPDATED',
        },
      });
      expect(updateAudits).toBe(0);

      // 2. Single-bound update where endTime <= existing.startTime -> 400 with field details
      const invalidTimeRes = await request(app)
        .patch(`/api/v1/admin/closures/${closureId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ endTime: `${day3}T01:00:00.000Z` });
      expect(invalidTimeRes.status).toBe(400);
      expect(invalidTimeRes.body.code).toBe('VALIDATION_ERROR');
      expect(invalidTimeRes.body.details).toEqual([
        { field: 'endTime', message: 'Thời gian kết thúc phải sau thời gian bắt đầu' },
      ]);
    });

    it('prioritizes BOOKED over CLOSED and preserves closure reason on GET /api/v1/admin/dashboard/schedule', async () => {
      const schedDate = vnFutureDate(25);
      let schedRoomId: string | undefined;
      let roomBBookingId: string | undefined;
      const createdClosureIds: string[] = [];

      try {
        const schedRoom = await prisma.room.create({
          data: {
            name: `0000_${testPrefix}_SchedRoom`,
            capacity: 8,
            pricePerHour: new Prisma.Decimal('180.00'),
            status: RoomStatus.AVAILABLE,
          },
        });
        schedRoomId = schedRoom.id;

        await prisma.booking.createMany({
          data: [
            {
              bookingCode: testBookingCode(compactDate(schedDate)),
              userId: testUserId,
              roomId: schedRoomId,
              startTime: new Date(`${schedDate}T00:00:00.000Z`),
              endTime: new Date(`${schedDate}T02:00:00.000Z`),
              totalAmount: new Prisma.Decimal('360.00'),
              status: BookingStatus.CONFIRMED,
              paymentStatus: PaymentStatus.UNPAID,
            },
            {
              bookingCode: testBookingCode(compactDate(schedDate)),
              userId: testUserId,
              roomId: schedRoomId,
              startTime: new Date(`${schedDate}T03:00:00.000Z`),
              endTime: new Date(`${schedDate}T05:00:00.000Z`),
              totalAmount: new Prisma.Decimal('360.00'),
              status: BookingStatus.CONFIRMED,
              paymentStatus: PaymentStatus.UNPAID,
            },
            {
              bookingCode: testBookingCode(compactDate(schedDate)),
              userId: testUserId,
              roomId: schedRoomId,
              startTime: new Date(`${schedDate}T05:00:00.000Z`),
              endTime: new Date(`${schedDate}T06:00:00.000Z`),
              totalAmount: new Prisma.Decimal('180.00'),
              status: BookingStatus.COMPLETED,
              paymentStatus: PaymentStatus.PAID,
            },
          ],
        });

        const roomBBooking = await prisma.booking.create({
          data: {
            bookingCode: testBookingCode(compactDate(schedDate)),
            userId: testUserId,
            roomId: testRoomBId,
            startTime: new Date(`${schedDate}T04:00:00.000Z`),
            endTime: new Date(`${schedDate}T05:00:00.000Z`),
            totalAmount: new Prisma.Decimal('200.00'),
            status: BookingStatus.CONFIRMED,
            paymentStatus: PaymentStatus.UNPAID,
          },
        });
        roomBBookingId = roomBBooking.id;

        // Earlier room-specific closure [02:00, 07:00)Z overlaps later facility-wide closure [03:30, 06:30)Z
        const roomClosureRes = await request(app)
          .post('/api/v1/admin/closures')
          .set('Authorization', `Bearer ${adminToken}`)
          .send({
            roomId: schedRoomId,
            startTime: `${schedDate}T02:00:00.000Z`,
            endTime: `${schedDate}T07:00:00.000Z`,
            reason: `${testPrefix} Sửa phòng đột xuất`,
            acknowledgeConflictingBookings: true,
          });
        expect(roomClosureRes.status).toBe(201);
        createdClosureIds.push(roomClosureRes.body.data.id as string);

        const facilityClosureRes = await request(app)
          .post('/api/v1/admin/closures')
          .set('Authorization', `Bearer ${adminToken}`)
          .send({
            roomId: null,
            startTime: `${schedDate}T03:30:00.000Z`,
            endTime: `${schedDate}T06:30:00.000Z`,
            reason: `${testPrefix} Đóng cửa toàn cơ sở`,
            acknowledgeConflictingBookings: true,
          });
        expect(facilityClosureRes.status).toBe(201);
        createdClosureIds.push(facilityClosureRes.body.data.id as string);

        type ScheduleRoomPayload = {
          id: string;
          slots: Array<{
            startTime: string;
            endTime: string;
            status: string;
            reason?: string;
          }>;
          bookings: Array<{
            startTime: string;
            endTime: string;
            status: string;
          }>;
        };

        let schedRoomSchedule: ScheduleRoomPayload | undefined;
        let roomBSchedule: ScheduleRoomPayload | undefined;
        let page = 1;
        let totalPages = 1;

        do {
          const res = await request(app)
            .get(`/api/v1/admin/dashboard/schedule?date=${schedDate}&page=${page}&limit=50`)
            .set('Authorization', `Bearer ${adminToken}`);
          expect(res.status).toBe(200);

          const rooms = res.body.data.rooms as ScheduleRoomPayload[];
          schedRoomSchedule ??= rooms.find((r) => r.id === schedRoomId);
          roomBSchedule ??= rooms.find((r) => r.id === testRoomBId);
          totalPages = res.body.data.pagination.totalPages as number;
          page += 1;
        } while ((!schedRoomSchedule || !roomBSchedule) && page <= totalPages);

        expect(schedRoomSchedule).toBeDefined();
        expect(roomBSchedule).toBeDefined();

        const schedSlots = schedRoomSchedule!.slots;
        const closedSlots = schedSlots.filter((s) => s.status === 'CLOSED');
        expect(closedSlots).toHaveLength(4);
        expect(closedSlots.map((s) => s.startTime)).toEqual([
          `${schedDate}T02:00:00.000Z`,
          `${schedDate}T02:30:00.000Z`,
          `${schedDate}T06:00:00.000Z`,
          `${schedDate}T06:30:00.000Z`,
        ]);
        for (const s of closedSlots) {
          // Earlier closure [02:00, 07:00)Z wins deterministically over later facility closure [03:30, 06:30)Z
          expect(s.reason).toContain('Sửa phòng đột xuất');
        }

        const overlappedBookedSlots = schedSlots.filter(
          (s) =>
            s.startTime >= `${schedDate}T03:00:00.000Z` &&
            s.startTime < `${schedDate}T06:00:00.000Z`,
        );
        expect(overlappedBookedSlots).toHaveLength(6); // 4 CONFIRMED + 2 COMPLETED
        for (const s of overlappedBookedSlots) {
          expect(s.status).toBe('BOOKED');
          expect(s.reason).toContain('Sửa phòng đột xuất');
        }

        const outsideBookedSlots = schedSlots.filter(
          (s) =>
            s.startTime >= `${schedDate}T00:00:00.000Z` &&
            s.startTime < `${schedDate}T02:00:00.000Z`,
        );
        expect(outsideBookedSlots).toHaveLength(4);
        for (const s of outsideBookedSlots) {
          expect(s.status).toBe('BOOKED');
          expect(s.reason).toBeUndefined();
        }

        expect(schedRoomSchedule!.bookings).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              startTime: `${schedDate}T03:00:00.000Z`,
              endTime: `${schedDate}T05:00:00.000Z`,
              status: BookingStatus.CONFIRMED,
            }),
            expect.objectContaining({
              startTime: `${schedDate}T05:00:00.000Z`,
              endTime: `${schedDate}T06:00:00.000Z`,
              status: BookingStatus.COMPLETED,
            }),
          ]),
        );

        // Facility-wide closure (roomId: null) on testRoomBId prioritizes BOOKED while preserving reason
        const roomBClosedSlots = roomBSchedule!.slots.filter((s) => s.status === 'CLOSED');
        expect(roomBClosedSlots.map((s) => s.startTime)).toEqual([
          `${schedDate}T03:30:00.000Z`,
          `${schedDate}T05:00:00.000Z`,
          `${schedDate}T05:30:00.000Z`,
          `${schedDate}T06:00:00.000Z`,
        ]);
        for (const s of roomBClosedSlots) {
          expect(s.reason).toContain('Đóng cửa toàn cơ sở');
        }

        const roomBBookedSlots = roomBSchedule!.slots.filter((s) => s.status === 'BOOKED');
        expect(roomBBookedSlots.map((s) => s.startTime)).toEqual([
          `${schedDate}T04:00:00.000Z`,
          `${schedDate}T04:30:00.000Z`,
        ]);
        for (const s of roomBBookedSlots) {
          expect(s.reason).toContain('Đóng cửa toàn cơ sở');
        }
      } finally {
        if (createdClosureIds.length > 0) {
          await prisma.closure.deleteMany({ where: { id: { in: createdClosureIds } } });
        }
        if (roomBBookingId) {
          await prisma.booking.deleteMany({ where: { id: roomBBookingId } });
        }
        if (schedRoomId) {
          await prisma.booking.deleteMany({ where: { roomId: schedRoomId } });
          await prisma.room.deleteMany({ where: { id: schedRoomId } });
        }
      }
    });

    it('returns empty slots on trailing MAINTENANCE-only schedule pages while preserving catalog summary counts (CWB-116)', async () => {
      const maintDate = vnFutureDate(25);
      const createdMaintIds: string[] = [];

      try {
        const beforeTotal = await prisma.room.count({
          where: { status: { not: RoomStatus.ARCHIVED } },
        });
        const extraCount = 2 + (beforeTotal % 2); // Guarantees even total so last page with limit=2 has 2 MAINTENANCE rooms

        for (let i = 1; i <= extraCount; i++) {
          const maintRoom = await prisma.room.create({
            data: {
              name: `zzzzzz_${testPrefix}_Maint_${i}`,
              capacity: 6,
              pricePerHour: new Prisma.Decimal('120.00'),
              status: RoomStatus.MAINTENANCE,
            },
          });
          createdMaintIds.push(maintRoom.id);
        }

        const expectedTotal = beforeTotal + extraCount;
        const lastPage = expectedTotal / 2;

        const res = await request(app)
          .get(`/api/v1/admin/dashboard/schedule?date=${maintDate}&page=${lastPage}&limit=2`)
          .set('Authorization', `Bearer ${adminToken}`);

        expect(res.status).toBe(200);
        expect(res.body.data.pagination).toEqual({
          page: lastPage,
          limit: 2,
          total: expectedTotal,
          totalPages: lastPage,
        });
        expect(res.body.data.summary.maintenanceRooms).toBeGreaterThanOrEqual(extraCount);

        const pageRooms = res.body.data.rooms as Array<{
          id: string;
          status: string;
          slots: unknown[];
          bookings: unknown[];
        }>;
        expect(pageRooms).toHaveLength(2);
        for (const room of pageRooms) {
          expect(room.status).toBe(RoomStatus.MAINTENANCE);
          expect(room.slots).toEqual([]);
          expect(room.bookings).toEqual([]);
        }
      } finally {
        if (createdMaintIds.length > 0) {
          await prisma.room.deleteMany({ where: { id: { in: createdMaintIds } } });
        }
      }
    });

    it('serializes concurrent closure creation and customer booking on the same room so both cannot succeed without conflict warning', async () => {
      const userConc = await prisma.user.create({
        data: {
          email: `${testPrefix}_conc@example.com`,
          passwordHash: '$2a$10$abcdefghijklmnopqrstuu',
          fullName: 'Concurrency Customer',
          role: Role.CUSTOMER,
          emailVerifiedAt: new Date(),
        },
      });
      const concToken = accounts.token(Role.CUSTOMER, userConc.id);

      try {
        // Fire both requests concurrently on day4 02:00-04:00 UTC on testRoomBId
        const [bookingRes, closureRes] = await Promise.all([
          request(app)
            .post('/api/v1/bookings')
            .set('Authorization', `Bearer ${concToken}`)
            .send({
              roomId: testRoomBId,
              startTime: `${day4}T02:00:00.000Z`,
              endTime: `${day4}T04:00:00.000Z`,
            }),
          request(app)
            .post('/api/v1/admin/closures')
            .set('Authorization', `Bearer ${adminToken}`)
            .send({
              roomId: testRoomBId,
              startTime: `${day4}T02:00:00.000Z`,
              endTime: `${day4}T04:00:00.000Z`,
              reason: `${testPrefix} Concurrent closure`,
              acknowledgeConflictingBookings: false,
            }),
        ]);

        // Exactly one must succeed (201) and the other must be rejected with 409
        const statuses = [bookingRes.status, closureRes.status].sort();
        expect(statuses).toEqual([201, 409]);

        if (bookingRes.status === 409) {
          expect(bookingRes.body.code).toBe('ROOM_CLOSED');
        } else {
          expect(closureRes.body.code).toBe('CLOSURE_HAS_CONFLICTING_BOOKINGS');
        }
      } finally {
        const concBookings = await prisma.booking.findMany({
          where: { userId: userConc.id },
          select: { id: true },
        });
        await prisma.auditEvent.deleteMany({
          where: {
            OR: [
              { actorId: userConc.id },
              { entityId: { in: [userConc.id, ...concBookings.map((b) => b.id)] } },
            ],
          },
        });
        await prisma.booking.deleteMany({ where: { userId: userConc.id } });
        await prisma.user.deleteMany({ where: { id: userConc.id } });
      }
    });

    it('CWB-109: detects a concurrent booking committed while PATCH /api/v1/admin/closures/:id waits on the room lock under REPEATABLE READ', async () => {
      const initialSlot = futureUtcSlot(10, 8, 10);
      const contestedSlot = futureUtcSlot(10, 2, 4);
      const dummySlot = futureUtcSlot(10, 12, 14);

      const localAccounts = new TestAccounts();
      const raceUserId = randomUUID();
      let raceRoomId: string | undefined;
      let closureId: string | undefined;
      const pending: Array<Promise<unknown>> = [];

      let releaseBlocker!: () => void;
      const blockerGate = new Promise<void>((resolve) => {
        releaseBlocker = resolve;
      });
      let markBlockerArmed!: () => void;
      const blockerArmed = new Promise<void>((resolve) => {
        markBlockerArmed = resolve;
      });

      try {
        const raceToken = await localAccounts.create(Role.CUSTOMER, raceUserId);
        const raceRoom = await prisma.room.create({
          data: {
            name: `${testPrefix}_MVCCRaceRoom`,
            capacity: 8,
            pricePerHour: new Prisma.Decimal('150.00'),
            status: RoomStatus.AVAILABLE,
          },
        });
        raceRoomId = raceRoom.id;

        const idemKey = `mvcc_race_${randomUUID().replace(/-/g, '').slice(0, 24)}`;

        const createClosureRes = await request(app)
          .post('/api/v1/admin/closures')
          .set('Authorization', `Bearer ${adminToken}`)
          .send({
            roomId: raceRoom.id,
            startTime: initialSlot.startTime,
            endTime: initialSlot.endTime,
            reason: `${testPrefix} MVCC race initial slot`,
          });
        expect(createClosureRes.status).toBe(201);
        closureId = createClosureRes.body.data.id as string;

        // Hold an uncommitted unique-key X lock on (idempotency_scope, idempotency_key) so
        // POST /api/v1/bookings reads an empty MVCC snapshot in findUnique, locks `raceRoom`
        // FOR UPDATE, and pauses at tx.booking.create until blockerTx rolls back.
        const ROLLBACK_BLOCKER = 'ROLLBACK_MVCC_BLOCKER';
        const blockerTx = prisma
          .$transaction(
            async (tx) => {
              await tx.booking.create({
                data: {
                  bookingCode: testBookingCode(dummySlot.dateCompact),
                  userId: null,
                  guestName: 'MVCC Blocker',
                  guestPhone: '0900000000',
                  roomId: testRoomAId,
                  startTime: new Date(dummySlot.startTime),
                  endTime: new Date(dummySlot.endTime),
                  totalAmount: new Prisma.Decimal('200.00'),
                  status: BookingStatus.CANCELLED,
                  paymentStatus: PaymentStatus.UNPAID,
                  idempotencyScope: `user:${raceUserId}`,
                  idempotencyKey: idemKey,
                  idempotencyHash: '0'.repeat(64),
                },
              });
              markBlockerArmed();
              await blockerGate;
              throw new Error(ROLLBACK_BLOCKER);
            },
            { timeout: 10000 },
          )
          .catch((err) => {
            if (!(err instanceof Error) || err.message !== ROLLBACK_BLOCKER) throw err;
          });
        pending.push(blockerTx);
        await blockerArmed;

        const bookingPromise = request(app)
          .post('/api/v1/bookings')
          .set('Authorization', `Bearer ${raceToken}`)
          .set('Idempotency-Key', idemKey)
          .send({
            roomId: raceRoom.id,
            startTime: contestedSlot.startTime,
            endTime: contestedSlot.endTime,
          })
          .then((res) => res);
        void bookingPromise.catch(() => {});
        pending.push(bookingPromise);

        await waitForRowLocked(
          () =>
            prisma.$queryRaw(
              Prisma.sql`SELECT id FROM rooms WHERE id = ${raceRoom.id} FOR UPDATE NOWAIT`,
            ),
          'raceRoom locked by POST /api/v1/bookings',
        );

        const patchPromise = request(app)
          .patch(`/api/v1/admin/closures/${closureId}`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send({
            startTime: contestedSlot.startTime,
            endTime: contestedSlot.endTime,
            acknowledgeConflictingBookings: false,
          })
          .then((res) => res);
        void patchPromise.catch(() => {});
        pending.push(patchPromise);

        await waitForRowLocked(
          () =>
            prisma.$queryRaw(
              Prisma.sql`SELECT id FROM closures WHERE id = ${closureId} FOR UPDATE NOWAIT`,
            ),
          'closure locked by PATCH /api/v1/admin/closures/:id',
        );
        // Allow PATCH to advance past any pre-room-lock query and block on `lockTargetRooms`.
        await new Promise((resolve) => setTimeout(resolve, 40));

        releaseBlocker();
        const [, bookingRes, patchRes] = await Promise.all([
          blockerTx,
          bookingPromise,
          patchPromise,
        ]);

        expect(bookingRes.status).toBe(201);
        expect(patchRes.status).toBe(409);
        expect(patchRes.body.code).toBe('CLOSURE_HAS_CONFLICTING_BOOKINGS');
        expect(patchRes.body.details.conflictingBookingCount).toBe(1);
        expect(patchRes.body.details.bookings[0].bookingCode).toBe(
          bookingRes.body.data.bookingCode,
        );

        const persistedClosure = await prisma.closure.findUnique({ where: { id: closureId } });
        expect(persistedClosure?.startTime.toISOString()).toBe(initialSlot.startTime);
        expect(persistedClosure?.endTime.toISOString()).toBe(initialSlot.endTime);

        const updateAudits = await prisma.auditEvent.count({
          where: {
            entityType: 'CLOSURE',
            entityId: closureId,
            action: 'CLOSURE_UPDATED',
          },
        });
        expect(updateAudits).toBe(0);
      } finally {
        releaseBlocker();
        await Promise.allSettled(pending);
        if (closureId) {
          await prisma.closure.deleteMany({ where: { id: closureId } });
        }
        await prisma.booking.deleteMany({
          where: {
            OR: [{ userId: raceUserId }, ...(raceRoomId ? [{ roomId: raceRoomId }] : [])],
          },
        });
        if (raceRoomId) {
          await prisma.room.deleteMany({ where: { id: raceRoomId } });
        }
        await localAccounts.cleanup();
      }
    });

    it('CWB-109: serializes concurrent PATCH /api/v1/admin/closures/:id (time shift and facility-wide expansion) against POST /api/v1/bookings', async () => {
      const shiftInitialSlot = futureUtcSlot(11, 8, 10);
      const shiftContestedSlot = futureUtcSlot(11, 2, 4);
      const facilityContestedSlot = futureUtcSlot(12, 2, 4);

      const localAccounts = new TestAccounts();
      const parUserId = randomUUID();
      const pending: Array<Promise<unknown>> = [];
      let shiftClosureId: string | undefined;
      let facilityClosureId: string | undefined;

      try {
        const parToken = await localAccounts.create(Role.CUSTOMER, parUserId);

        // Case A: Shifting an existing room closure into a concurrently booked slot
        const createdShift = await request(app)
          .post('/api/v1/admin/closures')
          .set('Authorization', `Bearer ${adminToken}`)
          .send({
            roomId: testRoomBId,
            startTime: shiftInitialSlot.startTime,
            endTime: shiftInitialSlot.endTime,
            reason: `${testPrefix} Shift closure`,
          });
        expect(createdShift.status).toBe(201);
        shiftClosureId = createdShift.body.data.id as string;

        const shiftBookingReq = request(app)
          .post('/api/v1/bookings')
          .set('Authorization', `Bearer ${parToken}`)
          .send({
            roomId: testRoomBId,
            startTime: shiftContestedSlot.startTime,
            endTime: shiftContestedSlot.endTime,
          })
          .then((res) => res);
        void shiftBookingReq.catch(() => {});
        const shiftPatchReq = request(app)
          .patch(`/api/v1/admin/closures/${shiftClosureId}`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send({
            startTime: shiftContestedSlot.startTime,
            endTime: shiftContestedSlot.endTime,
            acknowledgeConflictingBookings: false,
          })
          .then((res) => res);
        void shiftPatchReq.catch(() => {});
        pending.push(shiftBookingReq, shiftPatchReq);

        const [shiftBookingRes, shiftPatchRes] = await Promise.all([
          shiftBookingReq,
          shiftPatchReq,
        ]);

        if (shiftBookingRes.status === 201) {
          expect(shiftPatchRes.status).toBe(409);
          expect(shiftPatchRes.body.code).toBe('CLOSURE_HAS_CONFLICTING_BOOKINGS');
        } else {
          expect(shiftBookingRes.status).toBe(409);
          expect(shiftBookingRes.body.code).toBe('ROOM_CLOSED');
          expect(shiftPatchRes.status).toBe(200);
        }

        // Case B: Expanding a Room A closure into a facility-wide closure (roomId: null) while Room B is booked
        const createdFacility = await request(app)
          .post('/api/v1/admin/closures')
          .set('Authorization', `Bearer ${adminToken}`)
          .send({
            roomId: testRoomAId,
            startTime: facilityContestedSlot.startTime,
            endTime: facilityContestedSlot.endTime,
            reason: `${testPrefix} Expand to facility closure`,
          });
        expect(createdFacility.status).toBe(201);
        facilityClosureId = createdFacility.body.data.id as string;

        const facilityBookingReq = request(app)
          .post('/api/v1/bookings')
          .set('Authorization', `Bearer ${parToken}`)
          .send({
            roomId: testRoomBId,
            startTime: facilityContestedSlot.startTime,
            endTime: facilityContestedSlot.endTime,
          })
          .then((res) => res);
        void facilityBookingReq.catch(() => {});
        const facilityPatchReq = request(app)
          .patch(`/api/v1/admin/closures/${facilityClosureId}`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send({
            roomId: null,
            acknowledgeConflictingBookings: false,
          })
          .then((res) => res);
        void facilityPatchReq.catch(() => {});
        pending.push(facilityBookingReq, facilityPatchReq);

        const [facilityBookingRes, facilityPatchRes] = await Promise.all([
          facilityBookingReq,
          facilityPatchReq,
        ]);

        if (facilityBookingRes.status === 201) {
          expect(facilityPatchRes.status).toBe(409);
          expect(facilityPatchRes.body.code).toBe('CLOSURE_HAS_CONFLICTING_BOOKINGS');
        } else {
          expect(facilityBookingRes.status).toBe(409);
          expect(facilityBookingRes.body.code).toBe('ROOM_CLOSED');
          expect(facilityPatchRes.status).toBe(200);
        }
      } finally {
        await Promise.allSettled(pending);
        const ids = [shiftClosureId, facilityClosureId].filter((id): id is string => Boolean(id));
        if (ids.length > 0) {
          await prisma.closure.deleteMany({ where: { id: { in: ids } } });
        }
        await prisma.booking.deleteMany({ where: { userId: parUserId } });
        await localAccounts.cleanup();
      }
    });
  });

  describe('10. Filtering Closures by Room Includes Facility-Wide Closures (CWB-120)', () => {
    it('returns room-specific and facility-wide (roomId = null) closures when filtering by roomId', async () => {
      const filterDate = vnFutureDate(45);
      const fromIso = `${filterDate}T00:00:00.000Z`;
      const toIso = `${filterDate}T16:00:00.000Z`;
      const createdIds: string[] = [];

      try {
        const [facilityRes, roomARes, roomBRes] = await Promise.all([
          request(app)
            .post('/api/v1/admin/closures')
            .set('Authorization', `Bearer ${adminToken}`)
            .send({
              roomId: null,
              startTime: `${filterDate}T01:00:00.000Z`,
              endTime: `${filterDate}T03:00:00.000Z`,
              reason: `${testPrefix} Facility filter check`,
            }),
          request(app)
            .post('/api/v1/admin/closures')
            .set('Authorization', `Bearer ${adminToken}`)
            .send({
              roomId: testRoomAId,
              startTime: `${filterDate}T04:00:00.000Z`,
              endTime: `${filterDate}T06:00:00.000Z`,
              reason: `${testPrefix} Room A filter check`,
            }),
          request(app)
            .post('/api/v1/admin/closures')
            .set('Authorization', `Bearer ${adminToken}`)
            .send({
              roomId: testRoomBId,
              startTime: `${filterDate}T07:00:00.000Z`,
              endTime: `${filterDate}T09:00:00.000Z`,
              reason: `${testPrefix} Room B filter check`,
            }),
        ]);

        expect(facilityRes.status).toBe(201);
        expect(roomARes.status).toBe(201);
        expect(roomBRes.status).toBe(201);

        const facilityId = facilityRes.body.data.id as string;
        const roomAClosureId = roomARes.body.data.id as string;
        const roomBClosureId = roomBRes.body.data.id as string;
        createdIds.push(facilityId, roomAClosureId, roomBClosureId);

        const listRes = await request(app)
          .get(
            `/api/v1/admin/closures?roomId=${testRoomAId}&from=${encodeURIComponent(fromIso)}&to=${encodeURIComponent(toIso)}&limit=50`,
          )
          .set('Authorization', `Bearer ${adminToken}`);

        expect(listRes.status).toBe(200);
        const returnedIds = (listRes.body.data.items as Array<{ id: string }>).map((c) => c.id);
        expect(returnedIds).toContain(facilityId);
        expect(returnedIds).toContain(roomAClosureId);
        expect(returnedIds).not.toContain(roomBClosureId);
      } finally {
        if (createdIds.length > 0) {
          await prisma.closure.deleteMany({ where: { id: { in: createdIds } } });
        }
      }
    });
  });

  describe('11. Concurrent Closure Deletion & Composite Indexes (CWB-122)', () => {
    it('returns 200 for the winning DELETE and 404 CLOSURE_NOT_FOUND (never 500) on concurrent double-delete', async () => {
      const slot = futureUtcSlot(46, 2, 4);
      const createdRes = await request(app)
        .post('/api/v1/admin/closures')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          roomId: testRoomBId,
          startTime: slot.startTime,
          endTime: slot.endTime,
          reason: `${testPrefix} Concurrent delete target`,
        });
      expect(createdRes.status).toBe(201);
      const closureId = createdRes.body.data.id as string;

      let releaseBlocker!: () => void;
      const blockerGate = new Promise<void>((resolve) => {
        releaseBlocker = resolve;
      });
      let markBlockerArmed!: () => void;
      const blockerArmed = new Promise<void>((resolve) => {
        markBlockerArmed = resolve;
      });
      const pending: Array<Promise<unknown>> = [];

      try {
        const blockerTx = prisma.$transaction(
          async (tx) => {
            await tx.$queryRaw(
              Prisma.sql`SELECT id FROM closures WHERE id = ${closureId} FOR UPDATE`,
            );
            markBlockerArmed();
            await blockerGate;
          },
          { timeout: 10000 },
        );
        void blockerTx.catch(() => {});
        pending.push(blockerTx);
        await Promise.race([blockerArmed, blockerTx]);

        const del1Promise = request(app)
          .delete(`/api/v1/admin/closures/${closureId}`)
          .set('Authorization', `Bearer ${adminToken}`)
          .then((res) => res);
        const del2Promise = request(app)
          .delete(`/api/v1/admin/closures/${closureId}`)
          .set('Authorization', `Bearer ${adminToken}`)
          .then((res) => res);
        void del1Promise.catch(() => {});
        void del2Promise.catch(() => {});
        pending.push(del1Promise, del2Promise);

        await waitForBlockedMysqlQueries(
          (info) =>
            info.includes('closures') && (info.includes('for update') || info.startsWith('delete')),
          2,
          '2 concurrent DELETEs waiting on closures lock',
        );

        releaseBlocker();
        const [, del1, del2] = await Promise.all([blockerTx, del1Promise, del2Promise]);

        const sorted = [del1, del2].sort((a, b) => a.status - b.status);
        expect(sorted.map((r) => r.status)).toEqual([200, 404]);

        const [winner, loser] = sorted;
        expect(winner.body.success).toBe(true);
        expect(winner.body.data).toMatchObject({
          id: closureId,
          roomId: testRoomBId,
          room: { id: testRoomBId, name: `${testPrefix}_RoomB` },
          reason: `${testPrefix} Concurrent delete target`,
          createdById: adminUserId,
          createdBy: { id: adminUserId },
        });
        expect(loser.body.success).toBe(false);
        expect(loser.body.code).toBe('CLOSURE_NOT_FOUND');

        const remaining = await prisma.closure.findUnique({ where: { id: closureId } });
        expect(remaining).toBeNull();

        const deleteAudits = await prisma.auditEvent.count({
          where: {
            entityType: 'CLOSURE',
            entityId: closureId,
            action: 'CLOSURE_DELETED',
          },
        });
        expect(deleteAudits).toBe(1);
      } finally {
        releaseBlocker();
        await Promise.allSettled(pending);
        await prisma.closure.deleteMany({ where: { id: closureId } });
      }
    });

    it('serializes concurrent PATCH and DELETE so CLOSURE_DELETED audit snapshot reflects committed PATCH changes', async () => {
      const initialSlot = futureUtcSlot(47, 2, 4);
      const shiftedSlot = futureUtcSlot(47, 5, 7);
      const initialReason = `${testPrefix} Initial reason`;
      const updatedReason = `${testPrefix} Updated before delete`;

      const createdRes = await request(app)
        .post('/api/v1/admin/closures')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          roomId: testRoomBId,
          startTime: initialSlot.startTime,
          endTime: initialSlot.endTime,
          reason: initialReason,
        });
      expect(createdRes.status).toBe(201);
      const closureId = createdRes.body.data.id as string;

      let releaseRoomBlocker!: () => void;
      const roomGate = new Promise<void>((resolve) => {
        releaseRoomBlocker = resolve;
      });
      let markRoomArmed!: () => void;
      const roomArmed = new Promise<void>((resolve) => {
        markRoomArmed = resolve;
      });
      const pending: Array<Promise<unknown>> = [];

      try {
        const roomBlockerTx = prisma.$transaction(
          async (tx) => {
            await tx.$queryRaw(
              Prisma.sql`SELECT id FROM rooms WHERE id = ${testRoomBId} FOR UPDATE`,
            );
            markRoomArmed();
            await roomGate;
          },
          { timeout: 10000 },
        );
        void roomBlockerTx.catch(() => {});
        pending.push(roomBlockerTx);
        await Promise.race([roomArmed, roomBlockerTx]);

        const patchPromise = request(app)
          .patch(`/api/v1/admin/closures/${closureId}`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send({
            startTime: shiftedSlot.startTime,
            endTime: shiftedSlot.endTime,
            reason: updatedReason,
          })
          .then((res) => res);
        void patchPromise.catch(() => {});
        pending.push(patchPromise);

        await waitForRowLocked(
          () =>
            prisma.$queryRaw(
              Prisma.sql`SELECT id FROM closures WHERE id = ${closureId} FOR UPDATE NOWAIT`,
            ),
          'closure locked by PATCH',
        );
        await waitForBlockedMysqlQueries(
          (info) => info.includes('rooms') && info.includes('for update'),
          1,
          'PATCH blocked on rooms FOR UPDATE',
        );

        const deletePromise = request(app)
          .delete(`/api/v1/admin/closures/${closureId}`)
          .set('Authorization', `Bearer ${adminToken}`)
          .then((res) => res);
        void deletePromise.catch(() => {});
        pending.push(deletePromise);

        await waitForBlockedMysqlQueries(
          (info) =>
            info.includes('closures') && (info.includes('for update') || info.startsWith('delete')),
          1,
          'DELETE blocked on closures lock held by PATCH',
        );

        releaseRoomBlocker();
        const [, patchRes, deleteRes] = await Promise.all([
          roomBlockerTx,
          patchPromise,
          deletePromise,
        ]);

        expect(patchRes.status).toBe(200);
        expect(deleteRes.status).toBe(200);
        expect(deleteRes.body.data.reason).toBe(updatedReason);

        const deleteAudit = await prisma.auditEvent.findFirst({
          where: {
            entityType: 'CLOSURE',
            entityId: closureId,
            action: 'CLOSURE_DELETED',
          },
        });
        expect(deleteAudit).not.toBeNull();
        expect((deleteAudit?.before as { reason?: string } | null)?.reason).toBe(updatedReason);
      } finally {
        releaseRoomBlocker();
        await Promise.allSettled(pending);
        await prisma.closure.deleteMany({ where: { id: closureId } });
      }
    });

    it('returns 404 CLOSURE_NOT_FOUND without deadlock on concurrent DELETE of a non-existent UUID', async () => {
      const missingId = randomUUID();
      const [res1, res2] = await Promise.all([
        request(app)
          .delete(`/api/v1/admin/closures/${missingId}`)
          .set('Authorization', `Bearer ${adminToken}`),
        request(app)
          .delete(`/api/v1/admin/closures/${missingId}`)
          .set('Authorization', `Bearer ${adminToken}`),
      ]);

      expect(res1.status).toBe(404);
      expect(res1.body.code).toBe('CLOSURE_NOT_FOUND');
      expect(res2.status).toBe(404);
      expect(res2.body.code).toBe('CLOSURE_NOT_FOUND');
    });

    it('verifies CWB-122 composite indexes on bookings and rooms and intact bookings_user_id_fkey', async () => {
      type ShowIndexRow = {
        Key_name: string;
        Seq_in_index: number | bigint;
        Column_name: string;
      };
      type RefConstraintRow = {
        CONSTRAINT_NAME: string;
        DELETE_RULE: string;
        UPDATE_RULE: string;
      };
      type KeyColumnUsageRow = {
        CONSTRAINT_NAME: string;
        COLUMN_NAME: string;
        REFERENCED_TABLE_NAME: string | null;
        REFERENCED_COLUMN_NAME: string | null;
      };

      const bookingIndexes = await prisma.$queryRawUnsafe<ShowIndexRow[]>(
        'SHOW INDEX FROM bookings',
      );
      const compositeBookingCols = bookingIndexes
        .filter((row) => row.Key_name === 'bookings_user_id_status_start_time_idx')
        .sort((a, b) => Number(a.Seq_in_index) - Number(b.Seq_in_index))
        .map((row) => row.Column_name);
      expect(compositeBookingCols).toEqual(['user_id', 'status', 'start_time']);
      expect(bookingIndexes.some((row) => row.Key_name === 'bookings_user_id_idx')).toBe(false);

      const roomIndexes = await prisma.$queryRawUnsafe<ShowIndexRow[]>('SHOW INDEX FROM rooms');
      const compositeRoomCols = roomIndexes
        .filter((row) => row.Key_name === 'rooms_status_name_id_idx')
        .sort((a, b) => Number(a.Seq_in_index) - Number(b.Seq_in_index))
        .map((row) => row.Column_name);
      expect(compositeRoomCols).toEqual(['status', 'name', 'id']);

      const fkRows = await prisma.$queryRawUnsafe<RefConstraintRow[]>(
        "SELECT CONSTRAINT_NAME, DELETE_RULE, UPDATE_RULE FROM INFORMATION_SCHEMA.REFERENTIAL_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'bookings' AND CONSTRAINT_NAME = 'bookings_user_id_fkey'",
      );
      expect(fkRows).toHaveLength(1);
      expect(fkRows[0]).toMatchObject({
        CONSTRAINT_NAME: 'bookings_user_id_fkey',
        DELETE_RULE: 'RESTRICT',
        UPDATE_RULE: 'CASCADE',
      });

      const keyColRows = await prisma.$queryRawUnsafe<KeyColumnUsageRow[]>(
        "SELECT CONSTRAINT_NAME, COLUMN_NAME, REFERENCED_TABLE_NAME, REFERENCED_COLUMN_NAME FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'bookings' AND CONSTRAINT_NAME = 'bookings_user_id_fkey'",
      );
      expect(keyColRows).toHaveLength(1);
      expect(keyColRows[0]).toMatchObject({
        CONSTRAINT_NAME: 'bookings_user_id_fkey',
        COLUMN_NAME: 'user_id',
        REFERENCED_TABLE_NAME: 'users',
        REFERENCED_COLUMN_NAME: 'id',
      });
    });

    it('pins facility-wide closure room locking to PRIMARY index without secondary index candidate or filesort (F1)', async () => {
      const slot = futureUtcSlot(48, 2, 4);
      let createdClosureId: string | undefined;

      let releaseRoomBlocker!: () => void;
      const roomGate = new Promise<void>((resolve) => {
        releaseRoomBlocker = resolve;
      });
      let markRoomArmed!: () => void;
      const roomArmed = new Promise<void>((resolve) => {
        markRoomArmed = resolve;
      });
      const pending: Array<Promise<unknown>> = [];

      let liveRoomsLockSql = '';
      try {
        const roomBlockerTx = prisma.$transaction(
          async (tx) => {
            await tx.$queryRaw(
              Prisma.sql`SELECT id FROM rooms WHERE id = ${testRoomAId} FOR UPDATE`,
            );
            markRoomArmed();
            await roomGate;
          },
          { timeout: 10000 },
        );
        void roomBlockerTx.catch(() => {});
        pending.push(roomBlockerTx);
        await Promise.race([roomArmed, roomBlockerTx]);

        const createPromise = request(app)
          .post('/api/v1/admin/closures')
          .set('Authorization', `Bearer ${adminToken}`)
          .send({
            roomId: null,
            startTime: slot.startTime,
            endTime: slot.endTime,
            reason: `${testPrefix} Facility lock order check`,
            acknowledgeConflictingBookings: true,
          })
          .then((res) => res);
        void createPromise.catch(() => {});
        pending.push(createPromise);

        [liveRoomsLockSql] = await waitForBlockedMysqlQueries(
          (info) => info.includes('from rooms') && info.includes('for update'),
          1,
          'facility-wide closure lockTargetRooms query',
        );

        releaseRoomBlocker();
        const [, createRes] = await Promise.all([roomBlockerTx, createPromise]);
        expect(createRes.status).toBe(201);
        createdClosureId = createRes.body.data.id as string;
      } finally {
        releaseRoomBlocker();
        await Promise.allSettled(pending);
        if (createdClosureId) {
          await prisma.closure.deleteMany({ where: { id: createdClosureId } });
        }
      }

      expect(liveRoomsLockSql).toMatch(/^SELECT id, status FROM rooms\b/i);
      expect(liveRoomsLockSql).toContain('FORCE INDEX (PRIMARY)');
      expect(liveRoomsLockSql).toContain('ORDER BY id ASC FOR UPDATE');

      const explainRows = await prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(
        `EXPLAIN FORMAT=JSON ${liveRoomsLockSql}`,
      );
      const plan = JSON.parse(String(Object.values(explainRows[0])[0])) as {
        query_block: {
          ordering_operation: {
            using_filesort: boolean;
            table: {
              key: string;
              possible_keys?: string[];
            };
          };
        };
      };
      expect(plan.query_block.ordering_operation.using_filesort).toBe(false);
      expect(plan.query_block.ordering_operation.table.key).toBe('PRIMARY');
      expect(plan.query_block.ordering_operation.table.possible_keys).toBeUndefined();
    });
  });

  describe('12. Closure Time & Slot Validation (CWB-96)', () => {
    const slotFloorMs = () => Math.floor(Date.now() / (30 * 60 * 1000)) * 30 * 60 * 1000;
    const createIsolatedRoom = (suffix: string, status: RoomStatus = RoomStatus.AVAILABLE) =>
      prisma.room.create({
        data: {
          name: `${testPrefix}_cwb96_${suffix}_${randomUUID().slice(0, 6)}`,
          capacity: 6,
          pricePerHour: new Prisma.Decimal('150.00'),
          status,
        },
      });

    it('rejects POST completely in the past with 400 CLOSURE_ENDED before conflict check, creating 0 closures or audits', async () => {
      const room = await createIsolatedRoom('past_post');
      const floor = slotFloorMs();
      const pastStart = new Date(floor - 48 * 60 * 60 * 1000);
      const pastEnd = new Date(floor - 47 * 60 * 60 * 1000);

      try {
        await prisma.booking.create({
          data: {
            bookingCode: testBookingCode(pastStart.toISOString().slice(0, 10).replace(/-/g, '')),
            userId: testUserId,
            roomId: room.id,
            startTime: pastStart,
            endTime: pastEnd,
            totalAmount: new Prisma.Decimal('150.00'),
            status: BookingStatus.CONFIRMED,
            paymentStatus: PaymentStatus.UNPAID,
          },
        });

        const beforeAudits = await prisma.auditEvent.count({
          where: { entityType: 'CLOSURE', action: 'CLOSURE_CREATED', actorId: adminUserId },
        });

        const res = await request(app)
          .post('/api/v1/admin/closures')
          .set('Authorization', `Bearer ${adminToken}`)
          .send({
            roomId: room.id,
            startTime: pastStart.toISOString(),
            endTime: pastEnd.toISOString(),
            reason: `${testPrefix} Past closure`,
          });

        expect(res.status).toBe(400);
        expect(res.body.code).toBe('CLOSURE_ENDED');
        expect(res.body.details).toEqual([{ field: 'endTime', message: CLOSURE_ENDED_MESSAGE }]);
        expect(await prisma.closure.count({ where: { roomId: room.id } })).toBe(0);
        expect(
          await prisma.auditEvent.count({
            where: { entityType: 'CLOSURE', action: 'CLOSURE_CREATED', actorId: adminUserId },
          }),
        ).toBe(beforeAudits);
      } finally {
        await prisma.closure.deleteMany({ where: { roomId: room.id } });
        await prisma.booking.deleteMany({ where: { roomId: room.id } });
        await prisma.room.deleteMany({ where: { id: room.id } });
      }
    });

    it('allows POST for an ongoing slot-aligned closure (startTime < now < endTime) and records audit', async () => {
      const room = await createIsolatedRoom('ongoing_post');
      const floor = slotFloorMs();
      const start = new Date(floor - 60 * 60 * 1000);
      const end = new Date(floor + 2 * 60 * 60 * 1000);

      try {
        const res = await request(app)
          .post('/api/v1/admin/closures')
          .set('Authorization', `Bearer ${adminToken}`)
          .send({
            roomId: room.id,
            startTime: start.toISOString(),
            endTime: end.toISOString(),
            reason: `${testPrefix} Ongoing closure`,
          });

        expect(res.status).toBe(201);
        const closureId = res.body.data.id as string;
        const audit = await prisma.auditEvent.findFirst({
          where: { entityType: 'CLOSURE', entityId: closureId, action: 'CLOSURE_CREATED' },
        });
        expect(audit).not.toBeNull();
      } finally {
        await prisma.closure.deleteMany({ where: { roomId: room.id } });
        await prisma.room.deleteMany({ where: { id: room.id } });
      }
    });

    it('enforces endTime === now rejection, endTime - 1ms acceptance, and post-lock clock expiry on POST', async () => {
      const room = await createIsolatedRoom('clock_post');
      const start = new Date('2030-06-10T02:00:00.000Z');
      const end = new Date('2030-06-10T04:00:00.000Z');
      const endMs = end.getTime();
      let releaseBlocker: (() => void) | undefined;
      const pending: Array<Promise<unknown>> = [];

      try {
        vi.useFakeTimers({ toFake: ['Date'] });

        // 1. Exactly at endTime -> 400 CLOSURE_ENDED
        vi.setSystemTime(endMs);
        const exactToken = generateToken({ sub: adminUserId, role: Role.ADMIN });
        const beforeExactAudits = await prisma.auditEvent.count({
          where: { entityType: 'CLOSURE', action: 'CLOSURE_CREATED', actorId: adminUserId },
        });
        const exactRes = await request(app)
          .post('/api/v1/admin/closures')
          .set('Authorization', `Bearer ${exactToken}`)
          .send({
            roomId: room.id,
            startTime: start.toISOString(),
            endTime: end.toISOString(),
            reason: `${testPrefix} Exact end boundary`,
          });
        expect(exactRes.status).toBe(400);
        expect(exactRes.body.code).toBe('CLOSURE_ENDED');
        expect(exactRes.body.details).toEqual([
          { field: 'endTime', message: CLOSURE_ENDED_MESSAGE },
        ]);
        expect(await prisma.closure.count({ where: { roomId: room.id } })).toBe(0);
        expect(
          await prisma.auditEvent.count({
            where: { entityType: 'CLOSURE', action: 'CLOSURE_CREATED', actorId: adminUserId },
          }),
        ).toBe(beforeExactAudits);

        // 2. Crosses endTime while waiting on room FOR UPDATE lock -> 400 CLOSURE_ENDED
        vi.setSystemTime(endMs - 1000);
        const lockWaitToken = generateToken({ sub: adminUserId, role: Role.ADMIN });
        const gate = new Promise<void>((resolve) => {
          releaseBlocker = resolve;
        });
        let markArmed!: () => void;
        const armed = new Promise<void>((resolve) => {
          markArmed = resolve;
        });

        const blockerTx = prisma.$transaction(
          async (tx) => {
            await tx.$queryRaw(Prisma.sql`SELECT id FROM rooms WHERE id = ${room.id} FOR UPDATE`);
            markArmed();
            await gate;
          },
          { timeout: 10000 },
        );
        void blockerTx.catch(() => {});
        pending.push(blockerTx);
        await Promise.race([armed, blockerTx]);

        const postPromise = request(app)
          .post('/api/v1/admin/closures')
          .set('Authorization', `Bearer ${lockWaitToken}`)
          .send({
            roomId: room.id,
            startTime: start.toISOString(),
            endTime: end.toISOString(),
            reason: `${testPrefix} Crosses endTime under lock`,
          })
          .then((res) => res);
        void postPromise.catch(() => {});
        pending.push(postPromise);

        await waitForBlockedMysqlQueries(
          (info) => info.includes('from rooms') && info.includes('for update'),
          1,
          'POST closure blocked on room lock',
        );

        vi.setSystemTime(endMs);
        releaseBlocker?.();
        const [, lockedRes] = await Promise.all([blockerTx, postPromise]);
        expect(lockedRes.status).toBe(400);
        expect(lockedRes.body.code).toBe('CLOSURE_ENDED');
        expect(await prisma.closure.count({ where: { roomId: room.id } })).toBe(0);
        expect(
          await prisma.auditEvent.count({
            where: { entityType: 'CLOSURE', action: 'CLOSURE_CREATED', actorId: adminUserId },
          }),
        ).toBe(beforeExactAudits);

        // 3. 1ms before endTime -> 201 Created
        vi.setSystemTime(endMs - 1);
        const beforeEndToken = generateToken({ sub: adminUserId, role: Role.ADMIN });
        const validRes = await request(app)
          .post('/api/v1/admin/closures')
          .set('Authorization', `Bearer ${beforeEndToken}`)
          .send({
            roomId: room.id,
            startTime: start.toISOString(),
            endTime: end.toISOString(),
            reason: `${testPrefix} Valid 1ms before end`,
          });
        expect(validRes.status).toBe(201);
        expect(await prisma.closure.count({ where: { roomId: room.id } })).toBe(1);
      } finally {
        releaseBlocker?.();
        await Promise.allSettled(pending);
        vi.useRealTimers();
        await prisma.closure.deleteMany({ where: { roomId: room.id } });
        await prisma.room.deleteMany({ where: { id: room.id } });
      }
    });

    it('rejects misaligned POST timestamps (10:07-11:13 VN, nonzero seconds/ms) with 400 VALIDATION_ERROR and exact field details', async () => {
      const room = await createIsolatedRoom('misaligned_post');
      const futureDay = vnFutureDate(38);

      try {
        const badMinutesRes = await request(app)
          .post('/api/v1/admin/closures')
          .set('Authorization', `Bearer ${adminToken}`)
          .send({
            roomId: room.id,
            startTime: `${futureDay}T10:07:00.000+07:00`,
            endTime: `${futureDay}T11:13:00.000+07:00`,
            reason: `${testPrefix} Misaligned minutes`,
          });
        expect(badMinutesRes.status).toBe(400);
        expect(badMinutesRes.body.code).toBe('VALIDATION_ERROR');
        expect(badMinutesRes.body.details).toEqual([
          { field: 'startTime', message: CLOSURE_SLOT_ALIGNMENT_MESSAGES.startTime },
          { field: 'endTime', message: CLOSURE_SLOT_ALIGNMENT_MESSAGES.endTime },
        ]);

        const badSecondsRes = await request(app)
          .post('/api/v1/admin/closures')
          .set('Authorization', `Bearer ${adminToken}`)
          .send({
            roomId: room.id,
            startTime: `${futureDay}T10:00:01.000+07:00`,
            endTime: `${futureDay}T11:30:00.500+07:00`,
            reason: `${testPrefix} Nonzero seconds and ms`,
          });
        expect(badSecondsRes.status).toBe(400);
        expect(badSecondsRes.body.code).toBe('VALIDATION_ERROR');
        expect(badSecondsRes.body.details).toEqual([
          { field: 'startTime', message: CLOSURE_SLOT_ALIGNMENT_MESSAGES.startTime },
          { field: 'endTime', message: CLOSURE_SLOT_ALIGNMENT_MESSAGES.endTime },
        ]);
        expect(await prisma.closure.count({ where: { roomId: room.id } })).toBe(0);
      } finally {
        await prisma.closure.deleteMany({ where: { roomId: room.id } });
        await prisma.room.deleteMany({ where: { id: room.id } });
      }
    });

    it('allows reason-only PATCH on historical misaligned closures and archived-room closures while preserving timestamps verbatim', async () => {
      const room = await createIsolatedRoom('hist_reason');
      const archivedRoom = await createIsolatedRoom('hist_archived', RoomStatus.ARCHIVED);
      const legacyStart = new Date('2025-03-10T03:07:12.345Z'); // 10:07:12.345 VN
      const legacyEnd = new Date('2025-03-10T04:13:45.678Z'); // 11:13:45.678 VN

      try {
        const legacyClosure = await prisma.closure.create({
          data: {
            roomId: room.id,
            startTime: legacyStart,
            endTime: legacyEnd,
            reason: `${testPrefix} Historical initial`,
            createdById: adminUserId,
          },
        });
        const archivedClosure = await prisma.closure.create({
          data: {
            roomId: archivedRoom.id,
            startTime: legacyStart,
            endTime: legacyEnd,
            reason: `${testPrefix} Archived initial`,
            createdById: adminUserId,
          },
        });

        // 1. Reason-only payload
        const reasonOnlyRes = await request(app)
          .patch(`/api/v1/admin/closures/${legacyClosure.id}`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ reason: `${testPrefix} Historical updated reason` });
        expect(reasonOnlyRes.status).toBe(200);
        expect(reasonOnlyRes.body.data.startTime).toBe(legacyStart.toISOString());
        expect(reasonOnlyRes.body.data.endTime).toBe(legacyEnd.toISOString());
        expect(reasonOnlyRes.body.data.reason).toBe(`${testPrefix} Historical updated reason`);

        // 2. Echoing unchanged legacy roomId/startTime/endTime + new reason
        const echoRes = await request(app)
          .patch(`/api/v1/admin/closures/${legacyClosure.id}`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send({
            roomId: room.id,
            startTime: legacyStart.toISOString(),
            endTime: legacyEnd.toISOString(),
            reason: `${testPrefix} Historical echoed reason`,
          });
        expect(echoRes.status).toBe(200);
        expect(echoRes.body.data.startTime).toBe(legacyStart.toISOString());
        expect(echoRes.body.data.endTime).toBe(legacyEnd.toISOString());
        expect(echoRes.body.data.reason).toBe(`${testPrefix} Historical echoed reason`);

        // 3. Reason-only on ARCHIVED room historical closure
        const archivedRes = await request(app)
          .patch(`/api/v1/admin/closures/${archivedClosure.id}`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ reason: `${testPrefix} Archived updated reason` });
        expect(archivedRes.status).toBe(200);
        expect(archivedRes.body.data.startTime).toBe(legacyStart.toISOString());
        expect(archivedRes.body.data.endTime).toBe(legacyEnd.toISOString());

        const persistedLegacy = await prisma.closure.findUniqueOrThrow({
          where: { id: legacyClosure.id },
        });
        expect(persistedLegacy.startTime.toISOString()).toBe(legacyStart.toISOString());
        expect(persistedLegacy.endTime.toISOString()).toBe(legacyEnd.toISOString());

        const legacyAudits = await prisma.auditEvent.count({
          where: { entityType: 'CLOSURE', entityId: legacyClosure.id, action: 'CLOSURE_UPDATED' },
        });
        expect(legacyAudits).toBe(2);
      } finally {
        await prisma.closure.deleteMany({ where: { roomId: { in: [room.id, archivedRoom.id] } } });
        await prisma.room.deleteMany({ where: { id: { in: [room.id, archivedRoom.id] } } });
      }
    });

    it('enforces endTime > now and both-bound slot alignment whenever PATCH changes schedule or scope', async () => {
      const room = await createIsolatedRoom('patch_rules');
      const otherRoom = await createIsolatedRoom('patch_other');
      const floor = slotFloorMs();
      const futureStart = new Date(floor + 24 * 60 * 60 * 1000);
      const futureEnd = new Date(floor + 26 * 60 * 60 * 1000);
      const pastStart = new Date(floor - 48 * 60 * 60 * 1000);
      const pastEnd = new Date(floor - 46 * 60 * 60 * 1000);
      const legacyStart = new Date(floor + 48 * 60 * 60 * 1000 + 7 * 60 * 1000);
      const legacyEnd = new Date(floor + 48 * 60 * 60 * 1000 + 73 * 60 * 1000);

      try {
        const futureClosure = await prisma.closure.create({
          data: {
            roomId: room.id,
            startTime: futureStart,
            endTime: futureEnd,
            reason: `${testPrefix} Future aligned`,
            createdById: adminUserId,
          },
        });
        const endedAlignedClosure = await prisma.closure.create({
          data: {
            roomId: room.id,
            startTime: pastStart,
            endTime: pastEnd,
            reason: `${testPrefix} Ended aligned`,
            createdById: adminUserId,
          },
        });
        const futureLegacyClosure = await prisma.closure.create({
          data: {
            roomId: room.id,
            startTime: legacyStart,
            endTime: legacyEnd,
            reason: `${testPrefix} Future legacy misaligned`,
            createdById: adminUserId,
          },
        });

        // 1. Moving future closure's endTime into past -> 400 CLOSURE_ENDED
        const movePastRes = await request(app)
          .patch(`/api/v1/admin/closures/${futureClosure.id}`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send({
            startTime: pastStart.toISOString(),
            endTime: pastEnd.toISOString(),
          });
        expect(movePastRes.status).toBe(400);
        expect(movePastRes.body.code).toBe('CLOSURE_ENDED');
        expect(movePastRes.body.details).toEqual([
          { field: 'endTime', message: CLOSURE_ENDED_MESSAGE },
        ]);

        // 2. Partial startTime change or roomId scope change on ended aligned closure (effective endTime <= now) -> 400 CLOSURE_ENDED
        const partialStartEnded = await request(app)
          .patch(`/api/v1/admin/closures/${endedAlignedClosure.id}`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ startTime: new Date(pastStart.getTime() + 30 * 60 * 1000).toISOString() });
        expect(partialStartEnded.status).toBe(400);
        expect(partialStartEnded.body.code).toBe('CLOSURE_ENDED');
        expect(partialStartEnded.body.details).toEqual([
          { field: 'endTime', message: CLOSURE_ENDED_MESSAGE },
        ]);

        const scopeChangeEnded = await request(app)
          .patch(`/api/v1/admin/closures/${endedAlignedClosure.id}`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ roomId: otherRoom.id });
        expect(scopeChangeEnded.status).toBe(400);
        expect(scopeChangeEnded.body.code).toBe('CLOSURE_ENDED');
        expect(scopeChangeEnded.body.details).toEqual([
          { field: 'endTime', message: CLOSURE_ENDED_MESSAGE },
        ]);

        // 3. Partial PATCH changing only endTime on legacy misaligned closure catches retained misaligned startTime
        const alignedFutureEnd = new Date(
          Math.ceil((legacyEnd.getTime() + 60 * 60 * 1000) / (30 * 60 * 1000)) * 30 * 60 * 1000,
        );
        const partialLegacyRes = await request(app)
          .patch(`/api/v1/admin/closures/${futureLegacyClosure.id}`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ endTime: alignedFutureEnd.toISOString() });
        expect(partialLegacyRes.status).toBe(400);
        expect(partialLegacyRes.body.code).toBe('VALIDATION_ERROR');
        expect(partialLegacyRes.body.details).toEqual([
          { field: 'startTime', message: CLOSURE_SLOT_ALIGNMENT_MESSAGES.startTime },
        ]);

        // 4. Scope change on future legacy misaligned closure catches BOTH misaligned bounds
        const scopeLegacyRes = await request(app)
          .patch(`/api/v1/admin/closures/${futureLegacyClosure.id}`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ roomId: otherRoom.id });
        expect(scopeLegacyRes.status).toBe(400);
        expect(scopeLegacyRes.body.code).toBe('VALIDATION_ERROR');
        expect(scopeLegacyRes.body.details).toEqual([
          { field: 'startTime', message: CLOSURE_SLOT_ALIGNMENT_MESSAGES.startTime },
          { field: 'endTime', message: CLOSURE_SLOT_ALIGNMENT_MESSAGES.endTime },
        ]);

        // 5. Changing future closure to misaligned startTime / endTime -> 400 VALIDATION_ERROR
        const misalignedPatchRes = await request(app)
          .patch(`/api/v1/admin/closures/${futureClosure.id}`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send({
            startTime: new Date(futureStart.getTime() + 7 * 60 * 1000).toISOString(),
            endTime: new Date(futureEnd.getTime() + 13 * 60 * 1000).toISOString(),
          });
        expect(misalignedPatchRes.status).toBe(400);
        expect(misalignedPatchRes.body.code).toBe('VALIDATION_ERROR');
        expect(misalignedPatchRes.body.details).toEqual([
          { field: 'startTime', message: CLOSURE_SLOT_ALIGNMENT_MESSAGES.startTime },
          { field: 'endTime', message: CLOSURE_SLOT_ALIGNMENT_MESSAGES.endTime },
        ]);

        // 6. Single-bound order violation on PATCH preserves VALIDATION_ERROR message
        const badOrderRes = await request(app)
          .patch(`/api/v1/admin/closures/${futureClosure.id}`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ endTime: new Date(futureStart.getTime() - 30 * 60 * 1000).toISOString() });
        expect(badOrderRes.status).toBe(400);
        expect(badOrderRes.body.code).toBe('VALIDATION_ERROR');
        expect(badOrderRes.body.details).toEqual([
          { field: 'endTime', message: CLOSURE_RANGE_ORDER_MESSAGE },
        ]);

        // Verify 0 CLOSURE_UPDATED audits & untouched DB rows across all rejected PATCHes
        expect(
          await prisma.auditEvent.count({
            where: {
              entityType: 'CLOSURE',
              entityId: { in: [futureClosure.id, endedAlignedClosure.id, futureLegacyClosure.id] },
              action: 'CLOSURE_UPDATED',
            },
          }),
        ).toBe(0);
        const reloadedFuture = await prisma.closure.findUniqueOrThrow({
          where: { id: futureClosure.id },
        });
        expect(reloadedFuture.startTime.toISOString()).toBe(futureStart.toISOString());
        expect(reloadedFuture.endTime.toISOString()).toBe(futureEnd.toISOString());

        // 7. Controlled fake clock: PATCH setting endTime === now -> 400 CLOSURE_ENDED
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(futureEnd.getTime());
        const frozenToken = generateToken({ sub: adminUserId, role: Role.ADMIN });
        const exactBoundaryPatch = await request(app)
          .patch(`/api/v1/admin/closures/${futureClosure.id}`)
          .set('Authorization', `Bearer ${frozenToken}`)
          .send({ roomId: null });
        expect(exactBoundaryPatch.status).toBe(400);
        expect(exactBoundaryPatch.body.code).toBe('CLOSURE_ENDED');
        expect(exactBoundaryPatch.body.details).toEqual([
          { field: 'endTime', message: CLOSURE_ENDED_MESSAGE },
        ]);
      } finally {
        vi.useRealTimers();
        await prisma.closure.deleteMany({
          where: { roomId: { in: [room.id, otherRoom.id] } },
        });
        await prisma.room.deleteMany({ where: { id: { in: [room.id, otherRoom.id] } } });
      }
    });
  });
});
