import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import {
  BookingStatus,
  PaymentIntentStatus,
  PaymentMethod,
  PaymentStatus,
  Prisma,
  Role,
  RoomStatus,
} from '@prisma/client';
import app from '../app.js';
import prisma from '../utils/prisma.util.js';
import { generateToken } from '../utils/jwt.util.js';
import { hashPassword } from '../utils/password.util.js';
import { ENV } from '../config/env.config.js';
import { bookingSeriesRepository } from '../repositories/booking-series.repository.js';
import { EmailOutboxService } from '../services/email-outbox.service.js';
import type { NotificationService } from '../services/notification.service.js';
import { testBookingCode } from './support/test-booking-code.js';

const HOUR_MS = 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

function vnDateSlot(
  daysFromToday: number,
  startHour: number,
  endHour: number,
  startMinute = 0,
  endMinute = 0,
) {
  const vnNow = new Date(Date.now() + 7 * HOUR_MS + daysFromToday * DAY_MS);
  const ymd = vnNow.toISOString().slice(0, 10);
  const start = new Date(
    `${ymd}T${String(startHour).padStart(2, '0')}:${String(startMinute).padStart(2, '0')}:00+07:00`,
  );
  const end = new Date(
    `${ymd}T${String(endHour).padStart(2, '0')}:${String(endMinute).padStart(2, '0')}:00+07:00`,
  );
  return { startTime: start.toISOString(), endTime: end.toISOString(), start, end, ymd };
}

describe('Booking Series Integration Tests (CWB-107 — Real MySQL)', () => {
  const prefix = `cwb107_${randomUUID()}`;
  const createdUserIds: string[] = [];
  const createdRoomIds: string[] = [];

  let adminId: string;
  let adminToken: string;
  let roomAId: string;
  let roomBId: string;
  let maintenanceRoomId: string;

  async function createTestUser(
    role: Role,
    label: string,
    verified = true,
    passwordHash = '$2a$10$abcdefghijklmnopqrstuu',
  ) {
    const user = await prisma.user.create({
      data: {
        email: `${prefix}_${label}_${createdUserIds.length}@example.com`,
        passwordHash,
        fullName: `User ${label}`,
        phoneNumber: '0901234567',
        role,
        emailVerifiedAt: verified ? new Date() : null,
      },
    });
    createdUserIds.push(user.id);
    return {
      user,
      token: generateToken({ sub: user.id, role }),
    };
  }

  async function createTestRoom(
    label: string,
    pricePerHour = '100000.00',
    status: RoomStatus = RoomStatus.AVAILABLE,
  ) {
    const room = await prisma.room.create({
      data: {
        name: `${prefix}_${label}_${createdRoomIds.length}`,
        capacity: 8,
        pricePerHour: new Prisma.Decimal(pricePerHour),
        status,
      },
    });
    createdRoomIds.push(room.id);
    return room;
  }

  beforeAll(async () => {
    const admin = await createTestUser(Role.ADMIN, 'admin');
    adminId = admin.user.id;
    adminToken = admin.token;

    const roomA = await createTestRoom('RoomA', '100000.00', RoomStatus.AVAILABLE);
    roomAId = roomA.id;
    const roomB = await createTestRoom('RoomB', '200000.00', RoomStatus.AVAILABLE);
    roomBId = roomB.id;
    const maint = await createTestRoom('RoomMaint', '150000.00', RoomStatus.MAINTENANCE);
    maintenanceRoomId = maint.id;
  });

  afterAll(async () => {
    const bookingRows = await prisma.booking.findMany({
      where: { OR: [{ roomId: { in: createdRoomIds } }, { userId: { in: createdUserIds } }] },
      select: { id: true },
    });
    const bookingIds = bookingRows.map((b) => b.id);
    const seriesRows = await prisma.bookingSeries.findMany({
      where: { OR: [{ roomId: { in: createdRoomIds } }, { userId: { in: createdUserIds } }] },
      select: { id: true },
    });
    const seriesIds = seriesRows.map((s) => s.id);

    await prisma.emailOutbox.deleteMany({
      where: {
        OR: [
          ...(bookingIds.length > 0 ? [{ bookingId: { in: bookingIds } }] : []),
          ...(seriesIds.length > 0 ? [{ seriesId: { in: seriesIds } }] : []),
          { userId: { in: createdUserIds } },
        ],
      },
    });
    if (bookingIds.length > 0) {
      await prisma.paymentIntent.deleteMany({ where: { bookingId: { in: bookingIds } } });
      await prisma.refund.deleteMany({ where: { bookingId: { in: bookingIds } } });
    }
    await prisma.booking.deleteMany({
      where: { OR: [{ roomId: { in: createdRoomIds } }, { userId: { in: createdUserIds } }] },
    });
    await prisma.bookingSeries.deleteMany({
      where: { OR: [{ roomId: { in: createdRoomIds } }, { userId: { in: createdUserIds } }] },
    });
    await prisma.closure.deleteMany({
      where: { OR: [{ roomId: { in: createdRoomIds } }, { createdById: { in: createdUserIds } }] },
    });
    if (seriesIds.length > 0 || bookingIds.length > 0 || createdUserIds.length > 0) {
      await prisma.auditEvent.deleteMany({
        where: {
          OR: [
            ...(seriesIds.length > 0 ? [{ entityId: { in: seriesIds } }] : []),
            ...(bookingIds.length > 0 ? [{ entityId: { in: bookingIds } }] : []),
            { entityId: { in: createdUserIds } },
            { actorId: { in: createdUserIds } },
          ],
        },
      });
    }
    await prisma.room.deleteMany({ where: { id: { in: createdRoomIds } } });
    await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    await prisma.$disconnect();
  });

  describe('AC1 & AC2: Validation, Horizon 60d, CWB-78 Quota, Preview, Create & Idempotency', () => {
    it('previews conflicts/closures/horizon accurately, enforces ALL_OR_NOTHING vs SKIP_CONFLICTS, and creates sessions with unique codes & seriesId', async () => {
      const { user, token } = await createTestUser(Role.CUSTOMER, 'preview_create');
      const room = await createTestRoom('PreviewRoom', '120000.00');
      const slot = vnDateSlot(3, 9, 11); // 2h = 240,000 VND/session

      // Place an existing booking on week 2 and a closure on week 3.
      const week2Start = new Date(slot.start.getTime() + 7 * DAY_MS);
      const week2End = new Date(slot.end.getTime() + 7 * DAY_MS);
      const blocker = await createTestUser(Role.CUSTOMER, 'blocker');
      await prisma.booking.create({
        data: {
          bookingCode: testBookingCode(),
          userId: blocker.user.id,
          roomId: room.id,
          startTime: week2Start,
          endTime: week2End,
          totalAmount: new Prisma.Decimal('240000.00'),
          status: BookingStatus.CONFIRMED,
        },
      });

      const week3Start = new Date(slot.start.getTime() + 14 * DAY_MS);
      const week3End = new Date(slot.end.getTime() + 14 * DAY_MS);
      await prisma.closure.create({
        data: {
          roomId: room.id,
          startTime: week3Start,
          endTime: week3End,
          reason: 'Bảo trì hệ thống điện',
          createdById: adminId,
        },
      });

      // Preview 4 weekly sessions: 1 AVAILABLE, 2 BOOKING_CONFLICT, 3 ROOM_CLOSED, 4 AVAILABLE
      const previewRes = await request(app)
        .post('/api/v1/bookings/series/preview')
        .set('Authorization', `Bearer ${token}`)
        .send({
          roomId: room.id,
          startTime: slot.startTime,
          endTime: slot.endTime,
          intervalWeeks: 1,
          occurrences: 4,
        });

      expect(previewRes.status).toBe(200);
      expect(previewRes.body.data.occurrences.map((o: any) => o.status)).toEqual([
        'AVAILABLE',
        'BOOKING_CONFLICT',
        'ROOM_CLOSED',
        'AVAILABLE',
      ]);
      expect(previewRes.body.data.summary).toMatchObject({
        totalRequested: 4,
        availableCount: 2,
        conflictCount: 2,
        outOfHorizonCount: 0,
        canCreateAllOrNothing: false,
        canCreateSkipConflicts: true,
        estimatedTotalAmount: '480000.00',
      });

      // Default ALL_OR_NOTHING rejects with 409 SERIES_CONFLICT and detailed conflicts[], rolling back DB
      const conflictRes = await request(app)
        .post('/api/v1/bookings/series')
        .set('Authorization', `Bearer ${token}`)
        .send({
          roomId: room.id,
          startTime: slot.startTime,
          endTime: slot.endTime,
          intervalWeeks: 1,
          occurrences: 4,
          conflictMode: 'ALL_OR_NOTHING',
        });
      expect(conflictRes.status).toBe(409);
      expect(conflictRes.body.code).toBe('SERIES_CONFLICT');
      expect(conflictRes.body.details.conflicts).toHaveLength(2);
      expect(await prisma.bookingSeries.count({ where: { roomId: room.id } })).toBe(0);
      expect(await prisma.booking.count({ where: { roomId: room.id, userId: user.id } })).toBe(0);

      // SKIP_CONFLICTS with only 1 available out of 2 requested -> 409 SERIES_INSUFFICIENT_OCCURRENCES, rolling back DB
      const insufficientRes = await request(app)
        .post('/api/v1/bookings/series')
        .set('Authorization', `Bearer ${token}`)
        .send({
          roomId: room.id,
          startTime: slot.startTime,
          endTime: slot.endTime,
          intervalWeeks: 1,
          occurrences: 2,
          conflictMode: 'SKIP_CONFLICTS',
        });
      expect(insufficientRes.status).toBe(409);
      expect(insufficientRes.body.code).toBe('SERIES_INSUFFICIENT_OCCURRENCES');
      expect(await prisma.bookingSeries.count({ where: { roomId: room.id } })).toBe(0);
      expect(await prisma.booking.count({ where: { roomId: room.id, userId: user.id } })).toBe(0);

      // SKIP_CONFLICTS with 4 requested (2 available: index 1 & 4) succeeds with Idempotency-Key
      const idempotencyKey = `series-idem-${randomUUID().slice(0, 12)}`;
      const createPayload = {
        roomId: room.id,
        startTime: slot.startTime,
        endTime: slot.endTime,
        intervalWeeks: 1,
        occurrences: 4,
        conflictMode: 'SKIP_CONFLICTS',
        note: 'Họp nhóm thứ 3',
      };
      const createRes = await request(app)
        .post('/api/v1/bookings/series')
        .set('Authorization', `Bearer ${token}`)
        .set('Idempotency-Key', idempotencyKey)
        .send(createPayload);

      expect(createRes.status).toBe(201);
      const series = createRes.body.data;
      expect(series.bookings).toHaveLength(2);
      expect(series.bookings.map((b: any) => b.seriesIndex)).toEqual([1, 4]);
      expect(series.bookings[0].bookingCode).toMatch(/^CS-\d{8}-[A-Z0-9]{4}$/);
      expect(series.bookings[1].bookingCode).toMatch(/^CS-\d{8}-[A-Z0-9]{4}$/);
      expect(series.bookings[0].bookingCode).not.toBe(series.bookings[1].bookingCode);
      expect(series.bookings[0].totalAmount).toBe('240000.00');
      expect(series.summary.totalAmount).toBe('480000.00');

      // Replay with same Idempotency-Key -> 200 + Idempotent-Replayed: true
      const replayRes = await request(app)
        .post('/api/v1/bookings/series')
        .set('Authorization', `Bearer ${token}`)
        .set('Idempotency-Key', idempotencyKey)
        .send(createPayload);
      expect(replayRes.status).toBe(200);
      expect(replayRes.headers['idempotent-replayed']).toBe('true');
      expect(replayRes.body.data.id).toBe(series.id);

      // Reused Idempotency-Key with different payload -> 409 IDEMPOTENCY_KEY_REUSED
      const reuseConflictRes = await request(app)
        .post('/api/v1/bookings/series')
        .set('Authorization', `Bearer ${token}`)
        .set('Idempotency-Key', idempotencyKey)
        .send({ ...createPayload, note: 'Different note' });
      expect(reuseConflictRes.status).toBe(409);
      expect(reuseConflictRes.body.code).toBe('IDEMPOTENCY_KEY_REUSED');

      // Verify summary email outbox enqueued once for the series (AC4)
      const outboxRows = await prisma.emailOutbox.findMany({
        where: { seriesId: series.id, kind: 'BOOKING_SERIES_CONFIRMATION' },
      });
      expect(outboxRows).toHaveLength(1);

      // R1-02: flat customer & admin booking lists report requestedOccurrences (4) as seriesCount, not 2
      const customerList = await request(app)
        .get('/api/v1/bookings')
        .set('Authorization', `Bearer ${token}`);
      expect(customerList.status).toBe(200);
      const customerItems = customerList.body.data.items.filter(
        (b: any) => b.seriesId === series.id,
      );
      expect(customerItems).toHaveLength(2);
      expect(customerItems.map((b: any) => b.seriesIndex).sort()).toEqual([1, 4]);
      expect(customerItems.every((b: any) => b.seriesCount === 4)).toBe(true);

      const adminList = await request(app)
        .get('/api/v1/admin/bookings')
        .set('Authorization', `Bearer ${adminToken}`)
        .query({ roomId: room.id, limit: 20 });
      expect(adminList.status).toBe(200);
      const adminSeriesItems = adminList.body.data.items.filter(
        (b: any) => b.seriesId === series.id,
      );
      expect(adminSeriesItems).toHaveLength(2);
      expect(adminSeriesItems.every((b: any) => b.seriesCount === 4)).toBe(true);
      expect(user.id).toBeTruthy();
    });

    it('rejects occurrences exceeding 60-day horizon even in SKIP_CONFLICTS and flags OUT_OF_HORIZON in preview', async () => {
      const { token } = await createTestUser(Role.CUSTOMER, 'horizon_check');
      const slot = vnDateSlot(2, 10, 12);

      // 6 biweekly sessions = day 2 + 5 * 14 = day 72 > 60d!
      const previewRes = await request(app)
        .post('/api/v1/bookings/series/preview')
        .set('Authorization', `Bearer ${token}`)
        .send({
          roomId: roomAId,
          startTime: slot.startTime,
          endTime: slot.endTime,
          intervalWeeks: 2,
          occurrences: 6,
        });
      expect(previewRes.status).toBe(200);
      expect(previewRes.body.data.hasOutOfHorizon).toBe(true);
      expect(previewRes.body.data.occurrences[5].status).toBe('OUT_OF_HORIZON');
      expect(previewRes.body.data.summary.canCreateSkipConflicts).toBe(false);

      const createRes = await request(app)
        .post('/api/v1/bookings/series')
        .set('Authorization', `Bearer ${token}`)
        .send({
          roomId: roomAId,
          startTime: slot.startTime,
          endTime: slot.endTime,
          intervalWeeks: 2,
          occurrences: 6,
          conflictMode: 'SKIP_CONFLICTS',
        });
      expect(createRes.status).toBe(400);
      expect(createRes.body.code).toBe('BOOKING_HORIZON');
    });

    it('rejects maintenance rooms, invalid time rules, and unauthenticated/RBAC calls', async () => {
      const { token } = await createTestUser(Role.CUSTOMER, 'validation_rules');
      const slot = vnDateSlot(3, 14, 16);

      // Unauthenticated -> 401
      const unauth = await request(app).post('/api/v1/bookings/series/preview').send({
        roomId: roomAId,
        startTime: slot.startTime,
        endTime: slot.endTime,
        intervalWeeks: 1,
        occurrences: 2,
      });
      expect(unauth.status).toBe(401);

      // Customer calling admin series endpoint -> 403
      const forbidden = await request(app)
        .post('/api/v1/admin/bookings/series')
        .set('Authorization', `Bearer ${token}`)
        .send({
          customerId: randomUUID(),
          roomId: roomAId,
          startTime: slot.startTime,
          endTime: slot.endTime,
          intervalWeeks: 1,
          occurrences: 2,
          conflictMode: 'ALL_OR_NOTHING',
        });
      expect(forbidden.status).toBe(403);

      // Maintenance room -> 409 ROOM_NOT_AVAILABLE
      const maintRes = await request(app)
        .post('/api/v1/bookings/series')
        .set('Authorization', `Bearer ${token}`)
        .send({
          roomId: maintenanceRoomId,
          startTime: slot.startTime,
          endTime: slot.endTime,
          intervalWeeks: 1,
          occurrences: 2,
          conflictMode: 'ALL_OR_NOTHING',
        });
      expect(maintRes.status).toBe(409);
      expect(maintRes.body.code).toBe('ROOM_NOT_AVAILABLE');

      // Invalid intervalWeeks=3 -> 400 VALIDATION_ERROR
      const badInterval = await request(app)
        .post('/api/v1/bookings/series')
        .set('Authorization', `Bearer ${token}`)
        .send({
          roomId: roomAId,
          startTime: slot.startTime,
          endTime: slot.endTime,
          intervalWeeks: 3,
          occurrences: 2,
        });
      expect(badInterval.status).toBe(400);

      // Every validateBookingTime rule enforced on series creation (R1-07)
      const misaligned = vnDateSlot(3, 9, 11, 15, 15);
      const misalignedRes = await request(app)
        .post('/api/v1/bookings/series')
        .set('Authorization', `Bearer ${token}`)
        .send({
          roomId: roomAId,
          startTime: misaligned.startTime,
          endTime: misaligned.endTime,
          intervalWeeks: 1,
          occurrences: 2,
        });
      expect(misalignedRes.status).toBe(400);
      expect(misalignedRes.body.code).toBe('INVALID_SLOT');

      const shortSlot = vnDateSlot(3, 9, 9, 0, 30);
      const shortRes = await request(app)
        .post('/api/v1/bookings/series')
        .set('Authorization', `Bearer ${token}`)
        .send({
          roomId: roomAId,
          startTime: shortSlot.startTime,
          endTime: shortSlot.endTime,
          intervalWeeks: 1,
          occurrences: 2,
        });
      expect(shortRes.status).toBe(400);
      expect(shortRes.body.code).toBe('MIN_DURATION');

      const longSlot = vnDateSlot(3, 8, 16, 0, 30);
      const longRes = await request(app)
        .post('/api/v1/bookings/series')
        .set('Authorization', `Bearer ${token}`)
        .send({
          roomId: roomAId,
          startTime: longSlot.startTime,
          endTime: longSlot.endTime,
          intervalWeeks: 1,
          occurrences: 2,
        });
      expect(longRes.status).toBe(400);
      expect(longRes.body.code).toBe('MAX_DURATION');

      const reversedRes = await request(app)
        .post('/api/v1/bookings/series')
        .set('Authorization', `Bearer ${token}`)
        .send({
          roomId: roomAId,
          startTime: slot.endTime,
          endTime: slot.startTime,
          intervalWeeks: 1,
          occurrences: 2,
        });
      expect(reversedRes.status).toBe(400);
      expect(reversedRes.body.code).toBe('INVALID_SLOT');

      const outsideHours = vnDateSlot(3, 6, 8);
      const outsideRes = await request(app)
        .post('/api/v1/bookings/series')
        .set('Authorization', `Bearer ${token}`)
        .send({
          roomId: roomAId,
          startTime: outsideHours.startTime,
          endTime: outsideHours.endTime,
          intervalWeeks: 1,
          occurrences: 2,
        });
      expect(outsideRes.status).toBe(400);
      expect(outsideRes.body.code).toBe('OUTSIDE_OPERATING_HOURS');

      // Past start & <30m advance notice using aligned 30m bounds + repository clock
      const fixedNow = new Date('2030-01-10T02:00:00.000Z'); // 09:00 VN
      const { user: timeUser } = await createTestUser(Role.CUSTOMER, 'time_clock_rules');
      await expect(
        bookingSeriesRepository.createSeriesForUser({
          userId: timeUser.id,
          roomId: roomAId,
          startTime: '2030-01-10T01:30:00.000Z',
          endTime: '2030-01-10T03:00:00.000Z',
          intervalWeeks: 1,
          occurrences: 2,
          conflictMode: 'ALL_OR_NOTHING',
          clock: fixedNow,
        }),
      ).rejects.toMatchObject({ code: 'PAST_TIME' });

      await expect(
        bookingSeriesRepository.createSeriesForUser({
          userId: timeUser.id,
          roomId: roomAId,
          startTime: '2030-01-10T02:15:00.000Z', // non-aligned caught first; test 09:30 when now=09:10
          endTime: '2030-01-10T04:00:00.000Z',
          intervalWeeks: 1,
          occurrences: 2,
          conflictMode: 'ALL_OR_NOTHING',
          clock: fixedNow,
        }),
      ).rejects.toMatchObject({ code: 'INVALID_SLOT' });

      await expect(
        bookingSeriesRepository.createSeriesForUser({
          userId: timeUser.id,
          roomId: roomAId,
          startTime: '2030-01-10T02:30:00.000Z', // 09:30 VN, 20m after 09:10 VN
          endTime: '2030-01-10T04:00:00.000Z',
          intervalWeeks: 1,
          occurrences: 2,
          conflictMode: 'ALL_OR_NOTHING',
          clock: new Date('2030-01-10T02:10:00.000Z'),
        }),
      ).rejects.toMatchObject({ code: 'ADVANCE_NOTICE' });
    });

    it('rejects partial and contained overlaps while allowing boundary-touching series (R1-07)', async () => {
      const { token } = await createTestUser(Role.CUSTOMER, 'overlap_geometry');
      const blocker = await createTestUser(Role.CUSTOMER, 'overlap_blocker');
      const room = await createTestRoom('OverlapRoom', '100000.00');
      const day2 = vnDateSlot(4, 8, 12); // existing 08:00-12:00 on week 2 (day4 + 7d)
      await prisma.booking.create({
        data: {
          bookingCode: testBookingCode(),
          userId: blocker.user.id,
          roomId: room.id,
          startTime: new Date(day2.start.getTime() + 7 * DAY_MS),
          endTime: new Date(day2.end.getTime() + 7 * DAY_MS),
          totalAmount: new Prisma.Decimal('400000.00'),
          status: BookingStatus.CONFIRMED,
        },
      });

      // Partial overlap: 11:00-13:00 overlaps 08:00-12:00 -> 409 SERIES_CONFLICT
      const partialSlot = vnDateSlot(4, 11, 13);
      const partialRes = await request(app)
        .post('/api/v1/bookings/series')
        .set('Authorization', `Bearer ${token}`)
        .send({
          roomId: room.id,
          startTime: partialSlot.startTime,
          endTime: partialSlot.endTime,
          intervalWeeks: 1,
          occurrences: 2,
        });
      expect(partialRes.status).toBe(409);
      expect(partialRes.body.code).toBe('SERIES_CONFLICT');

      // Contained inside existing: 09:00-11:00 inside 08:00-12:00 -> 409 SERIES_CONFLICT
      const insideSlot = vnDateSlot(4, 9, 11);
      const insideRes = await request(app)
        .post('/api/v1/bookings/series')
        .set('Authorization', `Bearer ${token}`)
        .send({
          roomId: room.id,
          startTime: insideSlot.startTime,
          endTime: insideSlot.endTime,
          intervalWeeks: 1,
          occurrences: 2,
        });
      expect(insideRes.status).toBe(409);
      expect(insideRes.body.code).toBe('SERIES_CONFLICT');

      // Boundary touching: 12:00-14:00 touches existing end 12:00 -> 201 allowed!
      const touchSlot = vnDateSlot(4, 12, 14);
      const touchRes = await request(app)
        .post('/api/v1/bookings/series')
        .set('Authorization', `Bearer ${token}`)
        .send({
          roomId: room.id,
          startTime: touchSlot.startTime,
          endTime: touchSlot.endTime,
          intervalWeeks: 1,
          occurrences: 2,
        });
      expect(touchRes.status).toBe(201);
      expect(touchRes.body.data.bookings).toHaveLength(2);
    });

    it('enforces CWB-78 quota: 1 active series = 1/5 slots, max 2 active series/customer, and guest series exempt', async () => {
      const { user, token } = await createTestUser(Role.CUSTOMER, 'quota_user');
      const room = await createTestRoom('QuotaRoom', '100000.00');

      // Create 3 standalone bookings -> 3/5 slots used
      for (let i = 0; i < 3; i += 1) {
        const s = vnDateSlot(2 + i, 7, 8);
        const res = await request(app)
          .post('/api/v1/bookings')
          .set('Authorization', `Bearer ${token}`)
          .send({ roomId: room.id, startTime: s.startTime, endTime: s.endTime });
        expect(res.status).toBe(201);
      }

      // Series 1 (4 weekly sessions) -> 4/5 slots used, 1/2 series used
      const s1 = vnDateSlot(2, 9, 10);
      const res1 = await request(app)
        .post('/api/v1/bookings/series')
        .set('Authorization', `Bearer ${token}`)
        .send({
          roomId: room.id,
          startTime: s1.startTime,
          endTime: s1.endTime,
          intervalWeeks: 1,
          occurrences: 4,
          conflictMode: 'ALL_OR_NOTHING',
        });
      expect(res1.status).toBe(201);

      // Series 2 (3 weekly sessions) -> 5/5 slots used, 2/2 series used
      const s2 = vnDateSlot(2, 11, 12);
      const res2 = await request(app)
        .post('/api/v1/bookings/series')
        .set('Authorization', `Bearer ${token}`)
        .send({
          roomId: room.id,
          startTime: s2.startTime,
          endTime: s2.endTime,
          intervalWeeks: 1,
          occurrences: 3,
          conflictMode: 'ALL_OR_NOTHING',
        });
      expect(res2.status).toBe(201);

      // Series 3 -> 409 ACTIVE_SERIES_LIMIT (2/2 series already active)
      const s3 = vnDateSlot(2, 13, 14);
      const res3 = await request(app)
        .post('/api/v1/bookings/series')
        .set('Authorization', `Bearer ${token}`)
        .send({
          roomId: room.id,
          startTime: s3.startTime,
          endTime: s3.endTime,
          intervalWeeks: 1,
          occurrences: 2,
          conflictMode: 'ALL_OR_NOTHING',
        });
      expect(res3.status).toBe(409);
      expect(res3.body.code).toBe('ACTIVE_SERIES_LIMIT');

      // Single booking now -> 409 ACTIVE_BOOKING_LIMIT (3 single + 2 series = 5/5 slots)
      const s4 = vnDateSlot(5, 15, 16);
      const singleBlocked = await request(app)
        .post('/api/v1/bookings')
        .set('Authorization', `Bearer ${token}`)
        .send({ roomId: room.id, startTime: s4.startTime, endTime: s4.endTime });
      expect(singleBlocked.status).toBe(409);
      expect(singleBlocked.body.code).toBe('ACTIVE_BOOKING_LIMIT');

      // Admin creating a series for the same full customer also respects ACTIVE_SERIES_LIMIT
      const adminUserSeries = await request(app)
        .post('/api/v1/admin/bookings/series')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          customerId: user.id,
          roomId: room.id,
          startTime: s3.startTime,
          endTime: s3.endTime,
          intervalWeeks: 1,
          occurrences: 2,
          conflictMode: 'ALL_OR_NOTHING',
        });
      expect(adminUserSeries.status).toBe(409);
      expect(adminUserSeries.body.code).toBe('ACTIVE_SERIES_LIMIT');

      // Admin creating 3 guest series is exempt from customer caps and skips email outbox
      for (let g = 0; g < 3; g += 1) {
        const gs = vnDateSlot(2, 15 + g * 2, 16 + g * 2);
        const guestRes = await request(app)
          .post('/api/v1/admin/bookings/guest/series')
          .set('Authorization', `Bearer ${adminToken}`)
          .send({
            roomId: room.id,
            startTime: gs.startTime,
            endTime: gs.endTime,
            guestName: `Guest Series ${g}`,
            guestPhone: '0912345678',
            intervalWeeks: 1,
            occurrences: 2,
            conflictMode: 'ALL_OR_NOTHING',
          });
        expect(guestRes.status).toBe(201);
        const guestOutbox = await prisma.emailOutbox.count({
          where: { seriesId: guestRes.body.data.id },
        });
        expect(guestOutbox).toBe(0);
      }
    });
  });

  describe('AC2 Concurrency: Simultaneous Overlapping Series Creation', () => {
    it('allows only one of two concurrent overlapping series on the same room (no double-booking)', async () => {
      const c1 = await createTestUser(Role.CUSTOMER, 'conc1');
      const c2 = await createTestUser(Role.CUSTOMER, 'conc2');
      const room = await createTestRoom('ConcurrencyRoom', '100000.00');
      const slot = vnDateSlot(4, 14, 16);

      const payload = {
        roomId: room.id,
        startTime: slot.startTime,
        endTime: slot.endTime,
        intervalWeeks: 1,
        occurrences: 4,
        conflictMode: 'ALL_OR_NOTHING',
      };

      const [r1, r2] = await Promise.all([
        request(app)
          .post('/api/v1/bookings/series')
          .set('Authorization', `Bearer ${c1.token}`)
          .send(payload),
        request(app)
          .post('/api/v1/bookings/series')
          .set('Authorization', `Bearer ${c2.token}`)
          .send(payload),
      ]);

      const statuses = [r1.status, r2.status].sort((a, b) => a - b);
      expect(statuses).toEqual([201, 409]);

      const persisted = await prisma.booking.findMany({
        where: { roomId: room.id, status: BookingStatus.CONFIRMED },
      });
      expect(persisted).toHaveLength(4);
    });

    it('handles concurrent guest series retries with the same Idempotency-Key without gap-lock deadlock (R1-01)', async () => {
      const room = await createTestRoom('GuestIdemConcRoom', '100000.00');
      const slot = vnDateSlot(6, 9, 11);
      const idemKey = `guest-idem-${randomUUID().slice(0, 12)}`;
      const payload = {
        roomId: room.id,
        startTime: slot.startTime,
        endTime: slot.endTime,
        guestName: 'Khách Retry Đồng Thời',
        guestPhone: '0909888777',
        intervalWeeks: 1,
        occurrences: 3,
        conflictMode: 'ALL_OR_NOTHING',
      };

      const responses = await Promise.all(
        Array.from({ length: 4 }, () =>
          request(app)
            .post('/api/v1/admin/bookings/guest/series')
            .set('Authorization', `Bearer ${adminToken}`)
            .set('Idempotency-Key', idemKey)
            .send(payload),
        ),
      );

      for (const res of responses) {
        expect([200, 201]).toContain(res.status);
      }
      const seriesIds = new Set(responses.map((r) => r.body.data.id));
      expect(seriesIds.size).toBe(1);

      const persistedSeries = await prisma.bookingSeries.findMany({
        where: { roomId: room.id },
      });
      expect(persistedSeries).toHaveLength(1);
    });

    it('handles concurrent customer series retries with the same Idempotency-Key cleanly (R1-01 / R1-07)', async () => {
      const { token } = await createTestUser(Role.CUSTOMER, 'cust_idem_conc');
      const room = await createTestRoom('CustIdemConcRoom', '100000.00');
      const slot = vnDateSlot(6, 14, 16);
      const idemKey = `cust-idem-${randomUUID().slice(0, 12)}`;
      const payload = {
        roomId: room.id,
        startTime: slot.startTime,
        endTime: slot.endTime,
        intervalWeeks: 1,
        occurrences: 2,
        conflictMode: 'ALL_OR_NOTHING',
      };

      const responses = await Promise.all(
        Array.from({ length: 3 }, () =>
          request(app)
            .post('/api/v1/bookings/series')
            .set('Authorization', `Bearer ${token}`)
            .set('Idempotency-Key', idemKey)
            .send(payload),
        ),
      );

      for (const res of responses) {
        expect([200, 201]).toContain(res.status);
      }
      expect(new Set(responses.map((r) => r.body.data.id)).size).toBe(1);
      expect(await prisma.bookingSeries.count({ where: { roomId: room.id } })).toBe(1);
    });
  });

  describe('AC3 & AC4: Series Cancel, Reschedule, VNPay Intent Guard, ICS & Outbox Fault Isolation', () => {
    it('cancels only >=1h sessions for customer, closes PENDING VNPay intents, keeps <1h sessions, and reports skipped', async () => {
      const { user, token } = await createTestUser(Role.CUSTOMER, 'cancel_series');
      const room = await createTestRoom('CancelSeriesRoom', '100000.00');
      const now = Date.now();
      const s1Start = new Date(now + 20 * 60_000); // < 1h from now
      const s1End = new Date(s1Start.getTime() + HOUR_MS);
      const s2Start = new Date(s1Start.getTime() + 7 * DAY_MS);
      const s2End = new Date(s2Start.getTime() + HOUR_MS);
      const s3Start = new Date(s1Start.getTime() + 14 * DAY_MS);
      const s3End = new Date(s3Start.getTime() + HOUR_MS);

      const series = await prisma.bookingSeries.create({
        data: {
          userId: user.id,
          roomId: room.id,
          intervalWeeks: 1,
          requestedOccurrences: 3,
          anchorStartTime: s1Start,
          anchorEndTime: s1End,
        },
      });
      const [b1, b2, b3] = await Promise.all([
        prisma.booking.create({
          data: {
            bookingCode: testBookingCode(),
            userId: user.id,
            roomId: room.id,
            seriesId: series.id,
            seriesIndex: 1,
            startTime: s1Start,
            endTime: s1End,
            totalAmount: new Prisma.Decimal('100000.00'),
          },
        }),
        prisma.booking.create({
          data: {
            bookingCode: testBookingCode(),
            userId: user.id,
            roomId: room.id,
            seriesId: series.id,
            seriesIndex: 2,
            startTime: s2Start,
            endTime: s2End,
            totalAmount: new Prisma.Decimal('100000.00'),
          },
        }),
        prisma.booking.create({
          data: {
            bookingCode: testBookingCode(),
            userId: user.id,
            roomId: room.id,
            seriesId: series.id,
            seriesIndex: 3,
            startTime: s3Start,
            endTime: s3End,
            totalAmount: new Prisma.Decimal('100000.00'),
          },
        }),
      ]);

      // Attach a PENDING VNPay PaymentIntent to b2
      const intent = await prisma.paymentIntent.create({
        data: {
          bookingId: b2.id,
          txnRef: `VNPAY-${randomUUID().slice(0, 12)}`,
          amount: new Prisma.Decimal('100000.00'),
          status: PaymentIntentStatus.PENDING,
          expiresAt: new Date(now + 15 * 60_000),
        },
      });

      const cancelRes = await request(app)
        .patch(`/api/v1/bookings/series/${series.id}/cancel`)
        .set('Authorization', `Bearer ${token}`)
        .send({});

      expect(cancelRes.status).toBe(200);
      expect(cancelRes.body.data.cancelledBookings).toHaveLength(2);
      expect(cancelRes.body.data.skippedBookings).toHaveLength(1);
      expect(cancelRes.body.data.skippedBookings[0].bookingId).toBe(b1.id);

      const refreshedIntent = await prisma.paymentIntent.findUniqueOrThrow({
        where: { id: intent.id },
      });
      expect(refreshedIntent.status).toBe(PaymentIntentStatus.CANCELLED);

      const b3Row = await prisma.booking.findUniqueOrThrow({ where: { id: b3.id } });
      expect(b3Row.status).toBe(BookingStatus.CANCELLED);

      // Calling cancel again when only <1h b1 remains -> 409 SERIES_NO_ELIGIBLE_BOOKINGS
      const secondCancel = await request(app)
        .patch(`/api/v1/bookings/series/${series.id}/cancel`)
        .set('Authorization', `Bearer ${token}`)
        .send({});
      expect(secondCancel.status).toBe(409);
      expect(secondCancel.body.code).toBe('SERIES_NO_ELIGIBLE_BOOKINGS');

      // Admin cancels remaining b1 with reason
      const adminCancel = await request(app)
        .patch(`/api/v1/admin/bookings/series/${series.id}/cancel`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ reason: 'Khách yêu cầu đóng chuỗi' });
      expect(adminCancel.status).toBe(200);
      expect(adminCancel.body.data.cancelledBookings).toHaveLength(1);
      expect(adminCancel.body.data.cancelledBookings[0].cancellationReason).toBe(
        'Khách yêu cầu đóng chuỗi',
      );
    });

    it('reschedules eligible sessions (skipping PAID for customer), prevents self-conflict across chain, and exports RRULE/EXDATE/RECURRENCE-ID .ics', async () => {
      const { user, token } = await createTestUser(Role.CUSTOMER, 'reschedule_series');
      const room1 = await createTestRoom('ReschRoom1', '100000.00');
      const slot = vnDateSlot(5, 9, 11);

      // Create 3 weekly sessions
      const createRes = await request(app)
        .post('/api/v1/bookings/series')
        .set('Authorization', `Bearer ${token}`)
        .send({
          roomId: room1.id,
          startTime: slot.startTime,
          endTime: slot.endTime,
          intervalWeeks: 1,
          occurrences: 3,
          conflictMode: 'ALL_OR_NOTHING',
        });
      expect(createRes.status).toBe(201);
      const series = createRes.body.data;
      const [s1, , s3] = series.bookings;

      // Mark session 1 as PAID -> customer series reschedule must skip s1 and reschedule s2 & s3!
      await prisma.booking.update({
        where: { id: s1.id },
        data: {
          paymentStatus: PaymentStatus.PAID,
          paymentMethod: PaymentMethod.CASH,
          paidAt: new Date(),
        },
      });

      // Shift s2 & s3 by +7 days (s2 moves into s3's prior slot without self-conflict!) and to roomB
      const reschRes = await request(app)
        .patch(`/api/v1/bookings/series/${series.id}`)
        .set('Authorization', `Bearer ${token}`)
        .send({
          dayOffset: 7,
          startTimeOfDay: '14:00',
          endTimeOfDay: '16:00',
          roomId: roomBId,
        });
      expect(reschRes.status).toBe(200);
      expect(reschRes.body.data.rescheduledBookings).toHaveLength(2);
      expect(reschRes.body.data.skippedBookings).toHaveLength(1);
      expect(reschRes.body.data.skippedBookings[0].bookingId).toBe(s1.id);
      // Price recalculated on roomB (200k/hr * 2h = 400k)
      expect(reschRes.body.data.rescheduledBookings[0].totalAmount).toBe('400000.00');

      // Admin reschedules entire series (including PAID s1!) back to room1 -> requires acknowledgePriceDelta
      const mismatchRes = await request(app)
        .patch(`/api/v1/admin/bookings/series/${series.id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          dayOffset: 0,
          startTimeOfDay: '09:00',
          endTimeOfDay: '12:00', // 3h -> changes PAID s1 from 200k to 300k
          roomId: room1.id,
          reason: 'Mở rộng thời lượng họp',
        });
      expect(mismatchRes.status).toBe(409);
      expect(mismatchRes.body.code).toBe('PAID_BOOKING_PRICE_MISMATCH');

      const adminResch = await request(app)
        .patch(`/api/v1/admin/bookings/series/${series.id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          dayOffset: 0,
          startTimeOfDay: '09:00',
          endTimeOfDay: '12:00',
          roomId: room1.id,
          reason: 'Mở rộng thời lượng họp',
          acknowledgePriceDelta: true,
        });
      expect(adminResch.status).toBe(200);
      expect(adminResch.body.data.rescheduledBookings).toHaveLength(3);

      // Download series .ics -> contains RRULE & RECURRENCE-ID overrides (since s2/s3 shifted +7d earlier!)
      const icsRes = await request(app)
        .get(`/api/v1/bookings/series/${series.id}/calendar.ics`)
        .set('Authorization', `Bearer ${token}`);
      expect(icsRes.status).toBe(200);
      expect(icsRes.headers['content-type']).toContain('text/calendar');
      const unfolded = icsRes.text.replace(/\r\n /g, '');
      expect(unfolded).toContain('RRULE:FREQ=WEEKLY;INTERVAL=1;COUNT=3');
      expect(unfolded).toContain('RECURRENCE-ID;TZID=Asia/Ho_Chi_Minh:');
      expect(s3.id).toBeTruthy();

      // Outbox & SMTP fault isolation: assert on the exact EmailOutbox rows for this seriesId (R1-07)
      const failingNotification = {
        canDeliver: vi.fn().mockReturnValue(true),
        sendBookingSeriesConfirmation: vi.fn().mockResolvedValue(false),
        sendBookingSeriesCancellation: vi.fn().mockResolvedValue(false),
        sendBookingSeriesRescheduled: vi.fn().mockRejectedValue(new Error('SMTP down')),
      };
      const outboxService = new EmailOutboxService(
        failingNotification as unknown as NotificationService,
        prisma,
      );
      for (let i = 0; i < 5; i += 1) {
        const remaining = await prisma.emailOutbox.count({
          where: { seriesId: series.id, attempts: 0 },
        });
        if (remaining === 0) break;
        await outboxService.processDue(new Date(Date.now() + 60_000), 100);
      }

      const seriesOutboxRows = await prisma.emailOutbox.findMany({
        where: { seriesId: series.id },
      });
      expect(seriesOutboxRows.length).toBeGreaterThanOrEqual(2);
      for (const row of seriesOutboxRows) {
        expect(row.attempts).toBeGreaterThanOrEqual(1);
        expect(row.lastError).toBe('SMTP_ERROR');
      }

      // Series bookings remain CONFIRMED in DB despite SMTP failure
      const liveSeriesBookings = await prisma.booking.findMany({
        where: { seriesId: series.id },
      });
      expect(liveSeriesBookings.every((b) => b.status === BookingStatus.CONFIRMED)).toBe(true);
      expect(user.id).toBeTruthy();
    });

    it('skips sessions with unexpired PENDING VNPay intent during series reschedule and throws 409 when none remain (R1-13 / R1-07)', async () => {
      const { token } = await createTestUser(Role.CUSTOMER, 'vnpay_skip');
      const room = await createTestRoom('VnpSkipRoom', '100000.00');
      const slot = vnDateSlot(6, 9, 11);

      const createRes = await request(app)
        .post('/api/v1/bookings/series')
        .set('Authorization', `Bearer ${token}`)
        .send({
          roomId: room.id,
          startTime: slot.startTime,
          endTime: slot.endTime,
          intervalWeeks: 1,
          occurrences: 3,
        });
      expect(createRes.status).toBe(201);
      const series = createRes.body.data;
      const [s1, s2, s3] = series.bookings;

      await prisma.paymentIntent.create({
        data: {
          bookingId: s2.id,
          txnRef: `VNP-SKIP-${randomUUID().slice(0, 12)}`,
          amount: new Prisma.Decimal('200000.00'),
          status: PaymentIntentStatus.PENDING,
          expiresAt: new Date(Date.now() + 15 * 60_000),
        },
      });

      const resch = await request(app)
        .patch(`/api/v1/bookings/series/${series.id}`)
        .set('Authorization', `Bearer ${token}`)
        .send({
          dayOffset: 1,
          startTimeOfDay: '13:00',
          endTimeOfDay: '15:00',
        });
      expect(resch.status).toBe(200);
      expect(resch.body.data.rescheduledBookings.map((b: any) => b.id)).toEqual([s1.id, s3.id]);
      expect(resch.body.data.skippedBookings).toHaveLength(1);
      expect(resch.body.data.skippedBookings[0]).toMatchObject({
        bookingId: s2.id,
        reason: 'Đang có phiên thanh toán VNPay chờ xử lý',
      });

      const s2Row = await prisma.booking.findUniqueOrThrow({ where: { id: s2.id } });
      expect(s2Row.startTime.toISOString()).toBe(new Date(s2.startTime).toISOString());

      // When every remaining eligible session has a PENDING intent -> 409 SERIES_NO_ELIGIBLE_BOOKINGS
      await Promise.all(
        [s1.id, s3.id].map((bid) =>
          prisma.paymentIntent.create({
            data: {
              bookingId: bid,
              txnRef: `VNP-ALL-${randomUUID().slice(0, 12)}`,
              amount: new Prisma.Decimal('200000.00'),
              status: PaymentIntentStatus.PENDING,
              expiresAt: new Date(Date.now() + 15 * 60_000),
            },
          }),
        ),
      );
      const allPendingRes = await request(app)
        .patch(`/api/v1/bookings/series/${series.id}`)
        .set('Authorization', `Bearer ${token}`)
        .send({
          dayOffset: 2,
          startTimeOfDay: '10:00',
          endTimeOfDay: '12:00',
        });
      expect(allPendingRes.status).toBe(409);
      expect(allPendingRes.body.code).toBe('SERIES_NO_ELIGIBLE_BOOKINGS');
      expect(allPendingRes.body.details.skippedBookings).toHaveLength(3);
    });

    it('rejects IDOR access across all series endpoints with 404 (R1-07)', async () => {
      const owner = await createTestUser(Role.CUSTOMER, 'idor_owner');
      const other = await createTestUser(Role.CUSTOMER, 'idor_other');
      const room = await createTestRoom('IdorSeriesRoom', '100000.00');
      const slot = vnDateSlot(5, 10, 12);

      const created = await request(app)
        .post('/api/v1/bookings/series')
        .set('Authorization', `Bearer ${owner.token}`)
        .send({
          roomId: room.id,
          startTime: slot.startTime,
          endTime: slot.endTime,
          intervalWeeks: 1,
          occurrences: 2,
        });
      expect(created.status).toBe(201);
      const sid = created.body.data.id;

      const getRes = await request(app)
        .get(`/api/v1/bookings/series/${sid}`)
        .set('Authorization', `Bearer ${other.token}`);
      expect(getRes.status).toBe(404);

      const icsRes = await request(app)
        .get(`/api/v1/bookings/series/${sid}/calendar.ics`)
        .set('Authorization', `Bearer ${other.token}`);
      expect(icsRes.status).toBe(404);

      const patchRes = await request(app)
        .patch(`/api/v1/bookings/series/${sid}`)
        .set('Authorization', `Bearer ${other.token}`)
        .send({ dayOffset: 1, startTimeOfDay: '14:00', endTimeOfDay: '16:00' });
      expect(patchRes.status).toBe(404);

      const cancelRes = await request(app)
        .patch(`/api/v1/bookings/series/${sid}/cancel`)
        .set('Authorization', `Bearer ${other.token}`)
        .send({});
      expect(cancelRes.status).toBe(404);
    });

    it('rejects SERIES_RESCHEDULE_CONFLICT for external overlap, closure, horizon, and sibling collision with full DB rollback (R1-07)', async () => {
      const { token } = await createTestUser(Role.CUSTOMER, 'resch_conflict_owner');
      const blocker = await createTestUser(Role.CUSTOMER, 'resch_conflict_blocker');
      const room = await createTestRoom('ReschConflictRoom', '100000.00');
      const slot = vnDateSlot(5, 9, 11);

      const created = await request(app)
        .post('/api/v1/bookings/series')
        .set('Authorization', `Bearer ${token}`)
        .send({
          roomId: room.id,
          startTime: slot.startTime,
          endTime: slot.endTime,
          intervalWeeks: 1,
          occurrences: 2,
        });
      expect(created.status).toBe(201);
      const sid = created.body.data.id;
      const [s1, s2] = created.body.data.bookings;

      // External booking on s1 + 1 day at 14:00-16:00
      const extDay = vnDateSlot(6, 14, 16);
      await prisma.booking.create({
        data: {
          bookingCode: testBookingCode(),
          userId: blocker.user.id,
          roomId: room.id,
          startTime: extDay.start,
          endTime: extDay.end,
          totalAmount: new Prisma.Decimal('200000.00'),
          status: BookingStatus.CONFIRMED,
        },
      });
      const extConflict = await request(app)
        .patch(`/api/v1/bookings/series/${sid}`)
        .set('Authorization', `Bearer ${token}`)
        .send({ dayOffset: 1, startTimeOfDay: '14:00', endTimeOfDay: '16:00' });
      expect(extConflict.status).toBe(409);
      expect(extConflict.body.code).toBe('SERIES_RESCHEDULE_CONFLICT');
      expect(extConflict.body.details.conflicts[0].status).toBe('BOOKING_CONFLICT');

      // Closure on s2 + 2 days at 14:00-16:00
      const closureStart = new Date(new Date(s2.startTime).getTime() + 2 * DAY_MS + 5 * HOUR_MS);
      await prisma.closure.create({
        data: {
          roomId: room.id,
          startTime: closureStart,
          endTime: new Date(closureStart.getTime() + 2 * HOUR_MS),
          reason: 'Bảo trì định kỳ',
          createdById: adminId,
        },
      });
      const closureConflict = await request(app)
        .patch(`/api/v1/bookings/series/${sid}`)
        .set('Authorization', `Bearer ${token}`)
        .send({ dayOffset: 2, startTimeOfDay: '14:00', endTimeOfDay: '16:00' });
      expect(closureConflict.status).toBe(409);
      expect(closureConflict.body.code).toBe('SERIES_RESCHEDULE_CONFLICT');
      expect(closureConflict.body.details.conflicts[0].status).toBe('ROOM_CLOSED');

      // Horizon conflict: shift 2-session series near 60d edge by +30d -> s2 exceeds horizon
      const nearEdge = vnDateSlot(45, 9, 11);
      const edgeSeries = await request(app)
        .post('/api/v1/bookings/series')
        .set('Authorization', `Bearer ${token}`)
        .send({
          roomId: room.id,
          startTime: nearEdge.startTime,
          endTime: nearEdge.endTime,
          intervalWeeks: 1,
          occurrences: 2,
        });
      expect(edgeSeries.status).toBe(201);
      const horizonRes = await request(app)
        .patch(`/api/v1/bookings/series/${edgeSeries.body.data.id}`)
        .set('Authorization', `Bearer ${token}`)
        .send({ dayOffset: 20, startTimeOfDay: '09:00', endTimeOfDay: '11:00' });
      expect(horizonRes.status).toBe(409);
      expect(horizonRes.body.code).toBe('SERIES_RESCHEDULE_CONFLICT');
      expect(horizonRes.body.details.conflicts[0].status).toBe('OUT_OF_HORIZON');

      // Sibling self-conflict: move s2 individually onto s1's Vietnam day at 17:00-19:00, then reschedule series to 10:00-12:00
      const sameDayAlt = vnDateSlot(5, 17, 19);
      const singleMove = await request(app)
        .patch(`/api/v1/bookings/${s2.id}`)
        .set('Authorization', `Bearer ${token}`)
        .send({ startTime: sameDayAlt.startTime, endTime: sameDayAlt.endTime });
      expect(singleMove.status).toBe(200);

      const siblingConflict = await request(app)
        .patch(`/api/v1/bookings/series/${sid}`)
        .set('Authorization', `Bearer ${token}`)
        .send({ dayOffset: 3, startTimeOfDay: '10:00', endTimeOfDay: '12:00' });
      expect(siblingConflict.status).toBe(409);
      expect(siblingConflict.body.code).toBe('SERIES_RESCHEDULE_CONFLICT');
      expect(siblingConflict.body.details.conflicts[0].status).toBe('BOOKING_CONFLICT');

      // Verify DB rolled back completely for s1 and s2
      const dbS1 = await prisma.booking.findUniqueOrThrow({ where: { id: s1.id } });
      const dbS2 = await prisma.booking.findUniqueOrThrow({ where: { id: s2.id } });
      expect(dbS1.startTime.toISOString()).toBe(new Date(s1.startTime).toISOString());
      expect(dbS2.startTime.toISOString()).toBe(sameDayAlt.startTime);
    });

    it('enforces exact 59-minute vs 60-minute customer boundary on series cancel and reschedule (R1-07)', async () => {
      const { user } = await createTestUser(Role.CUSTOMER, 'boundary_59_60');
      const room = await createTestRoom('BoundaryRoom', '100000.00');
      const s1Start = new Date('2031-05-10T02:00:00.000Z'); // 09:00 VN
      const s1End = new Date('2031-05-10T04:00:00.000Z'); // 11:00 VN

      const created = await bookingSeriesRepository.createSeriesForUser({
        userId: user.id,
        roomId: room.id,
        startTime: s1Start.toISOString(),
        endTime: s1End.toISOString(),
        intervalWeeks: 1,
        occurrences: 2,
        conflictMode: 'ALL_OR_NOTHING',
        clock: new Date('2031-05-01T00:00:00.000Z'),
      });
      const [s1, s2] = created.bookings;

      // At 59m before s1Start -> s1 is skipped on reschedule, only s2 rescheduled
      const clock59m = new Date(s1Start.getTime() - 59 * MINUTE_MS);
      const resch59 = await bookingSeriesRepository.rescheduleSeriesForUser(
        user.id,
        created.id,
        { dayOffset: 0, startTimeOfDay: '13:00', endTimeOfDay: '15:00' },
        clock59m,
      );
      expect(resch59.rescheduledBookings.map((b) => b.id)).toEqual([s2.id]);
      expect(resch59.skippedBookings.map((b) => b.bookingId)).toEqual([s1.id]);

      // At 59m before s1Start -> cancel skips s1, cancels s2
      const cancel59 = await bookingSeriesRepository.cancelSeriesForUser(
        user.id,
        created.id,
        clock59m,
      );
      expect(cancel59.cancelledBookings.map((b) => b.id)).toEqual([s2.id]);
      expect(cancel59.skippedBookings.map((b) => b.bookingId)).toEqual([s1.id]);

      // Second series to test exact 60m boundary (both reschedule & cancel include s1)
      const created2 = await bookingSeriesRepository.createSeriesForUser({
        userId: user.id,
        roomId: room.id,
        startTime: '2031-06-10T02:00:00.000Z',
        endTime: '2031-06-10T04:00:00.000Z',
        intervalWeeks: 1,
        occurrences: 2,
        conflictMode: 'ALL_OR_NOTHING',
        clock: new Date('2031-06-01T00:00:00.000Z'),
      });
      const clock60m = new Date(new Date('2031-06-10T02:00:00.000Z').getTime() - 60 * MINUTE_MS);
      const resch60 = await bookingSeriesRepository.rescheduleSeriesForUser(
        user.id,
        created2.id,
        { dayOffset: 1, startTimeOfDay: '10:00', endTimeOfDay: '12:00' },
        clock60m,
      );
      expect(resch60.rescheduledBookings).toHaveLength(2);
      const cancel60 = await bookingSeriesRepository.cancelSeriesForUser(
        user.id,
        created2.id,
        clock60m,
      );
      expect(cancel60.cancelledBookings).toHaveLength(2);
    });

    it('marks queued series EmailOutbox rows SKIPPED on account deletion and counts 6-session series as 1 upcoming slot in admin users stats (R1-14 / R1-07)', async () => {
      const pw = 'DeletePass123!';
      const pwHash = await hashPassword(pw);
      const { user, token } = await createTestUser(Role.CUSTOMER, 'r1_14_stats', true, pwHash);
      const room = await createTestRoom('R114StatsRoom', '100000.00');
      const slot = vnDateSlot(4, 9, 11);

      // 1) Create a 6-session series + 2 standalone future bookings -> admin upcomingBookingCount must be 3 (1 series + 2 singles)
      const seriesRes = await request(app)
        .post('/api/v1/bookings/series')
        .set('Authorization', `Bearer ${token}`)
        .send({
          roomId: room.id,
          startTime: slot.startTime,
          endTime: slot.endTime,
          intervalWeeks: 1,
          occurrences: 6,
        });
      expect(seriesRes.status).toBe(201);
      const seriesId = seriesRes.body.data.id;

      for (const h of [13, 16]) {
        const s = vnDateSlot(4, h, h + 1);
        const singleRes = await request(app)
          .post('/api/v1/bookings')
          .set('Authorization', `Bearer ${token}`)
          .send({ roomId: room.id, startTime: s.startTime, endTime: s.endTime });
        expect(singleRes.status).toBe(201);
      }

      const adminUsersRes = await request(app)
        .get('/api/v1/admin/users')
        .set('Authorization', `Bearer ${adminToken}`)
        .query({ q: user.email });
      expect(adminUsersRes.status).toBe(200);
      expect(adminUsersRes.body.data.items).toHaveLength(1);
      expect(adminUsersRes.body.data.items[0].upcomingBookingCount).toBe(3);

      // 2) Cancel all active bookings so account deletion is allowed, leaving QUEUED series outbox rows
      await request(app)
        .patch(`/api/v1/bookings/series/${seriesId}/cancel`)
        .set('Authorization', `Bearer ${token}`)
        .send({});
      const myList = await request(app)
        .get('/api/v1/bookings')
        .set('Authorization', `Bearer ${token}`);
      for (const b of myList.body.data.items) {
        if (b.status === 'CONFIRMED') {
          await request(app)
            .patch(`/api/v1/bookings/${b.id}/cancel`)
            .set('Authorization', `Bearer ${token}`)
            .send({});
        }
      }

      // Ensure at least one QUEUED series outbox row (with userId: null, bookingId: null) exists before deletion
      const queuedBefore = await prisma.emailOutbox.findMany({
        where: { seriesId, status: 'QUEUED' },
      });
      expect(queuedBefore.length).toBeGreaterThanOrEqual(1);

      const delRes = await request(app)
        .post('/api/v1/me/deletion')
        .set('Authorization', `Bearer ${token}`)
        .send({ currentPassword: pw });
      expect(delRes.status).toBe(200);

      const outboxAfter = await prisma.emailOutbox.findMany({
        where: { seriesId },
      });
      expect(outboxAfter.every((row) => row.status === 'SKIPPED')).toBe(true);
      expect(outboxAfter.some((row) => row.lastError === 'ACCOUNT_DELETED')).toBe(true);
    });

    it('counts 6-session series as 1 upcoming slot in PATCH /admin/users/:id/status LOCKED response', async () => {
      const { user, token } = await createTestUser(Role.CUSTOMER, 'f1_03_lock_stats', true);
      const room = await createTestRoom('F103LockStatsRoom', '100000.00');
      const slot = vnDateSlot(5, 9, 11);

      const seriesRes = await request(app)
        .post('/api/v1/bookings/series')
        .set('Authorization', `Bearer ${token}`)
        .send({
          roomId: room.id,
          startTime: slot.startTime,
          endTime: slot.endTime,
          intervalWeeks: 1,
          occurrences: 6,
        });
      expect(seriesRes.status).toBe(201);

      const lockRes = await request(app)
        .patch(`/api/v1/admin/users/${user.id}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: 'LOCKED', reason: 'Kiểm tra đếm slot chuỗi khi khóa tài khoản' });
      expect(lockRes.status).toBe(200);
      expect(lockRes.body.data.affectedBookings).toHaveLength(6);
      expect(lockRes.body.data.user.upcomingBookingCount).toBe(1);
    });

    it('correlates BOOKING_SERIES_CANCELLATION reason via AuditEvent so customer-after-admin omits reason and admin-after-admin uses series reason (A01-01)', async () => {
      const custA = await createTestUser(Role.CUSTOMER, 'a01_01_cust');
      const custB = await createTestUser(Role.CUSTOMER, 'a01_01_admin');
      const room = await createTestRoom('A0101SeriesRoom', '100000.00');
      const slotA = vnDateSlot(5, 9, 11);
      const slotB = vnDateSlot(6, 9, 11);

      // Case A: Admin cancels session 1 with reason, then customer self-cancels remaining series -> reason must be null
      const createA = await request(app)
        .post('/api/v1/bookings/series')
        .set('Authorization', `Bearer ${custA.token}`)
        .send({
          roomId: room.id,
          startTime: slotA.startTime,
          endTime: slotA.endTime,
          intervalWeeks: 1,
          occurrences: 3,
        });
      expect(createA.status).toBe(201);
      const seriesAId = createA.body.data.id as string;
      const sessionA1Id = createA.body.data.bookings[0].id as string;

      const adminCancelA1 = await request(app)
        .patch(`/api/v1/admin/bookings/${sessionA1Id}/cancel`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ reason: 'Bảo trì điện tầng 3' });
      expect(adminCancelA1.status).toBe(200);

      const custCancelSeriesA = await request(app)
        .patch(`/api/v1/bookings/series/${seriesAId}/cancel`)
        .set('Authorization', `Bearer ${custA.token}`)
        .send({});
      expect(custCancelSeriesA.status).toBe(200);

      // Case B: Admin cancels session 1 with reason 1, then admin cancels remaining series with reason 2 -> reason must be reason 2
      const createB = await request(app)
        .post('/api/v1/bookings/series')
        .set('Authorization', `Bearer ${custB.token}`)
        .send({
          roomId: room.id,
          startTime: slotB.startTime,
          endTime: slotB.endTime,
          intervalWeeks: 1,
          occurrences: 3,
        });
      expect(createB.status).toBe(201);
      const seriesBId = createB.body.data.id as string;
      const sessionB1Id = createB.body.data.bookings[0].id as string;

      const adminCancelB1 = await request(app)
        .patch(`/api/v1/admin/bookings/${sessionB1Id}/cancel`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ reason: 'Khách xin hủy lẻ buổi 1' });
      expect(adminCancelB1.status).toBe(200);

      const adminCancelSeriesB = await request(app)
        .patch(`/api/v1/admin/bookings/series/${seriesBId}/cancel`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ reason: 'Đóng cửa khẩn cấp' });
      expect(adminCancelSeriesB.status).toBe(200);

      const mockNotification = {
        canDeliver: vi.fn().mockReturnValue(true),
        sendBookingConfirmation: vi.fn().mockResolvedValue(true),
        sendBookingReminder: vi.fn().mockResolvedValue(true),
        sendBookingRescheduled: vi.fn().mockResolvedValue(true),
        sendBookingCancellation: vi.fn().mockResolvedValue(true),
        sendPaymentReceipt: vi.fn().mockResolvedValue(true),
        sendBookingRoomUnavailable: vi.fn().mockResolvedValue(true),
        sendEmailVerification: vi.fn().mockResolvedValue(true),
        sendBookingSeriesConfirmation: vi.fn().mockResolvedValue(true),
        sendBookingSeriesCancellation: vi.fn().mockResolvedValue(true),
        sendBookingSeriesRescheduled: vi.fn().mockResolvedValue(true),
      };
      const outboxService = new EmailOutboxService(
        mockNotification as unknown as NotificationService,
        prisma,
      );

      for (let i = 0; i < 10; i += 1) {
        const pending = await prisma.emailOutbox.count({
          where: {
            seriesId: { in: [seriesAId, seriesBId] },
            kind: 'BOOKING_SERIES_CANCELLATION',
            status: 'QUEUED',
          },
        });
        if (pending === 0) break;
        await outboxService.processDue(new Date(Date.now() + 60_000), 100);
      }

      const calls = mockNotification.sendBookingSeriesCancellation.mock.calls.map((c) => c[0]);
      const callA = calls.find((payload) => payload.seriesId === seriesAId);
      const callB = calls.find((payload) => payload.seriesId === seriesBId);

      expect(callA).toBeDefined();
      expect(callA.reason).toBeNull();
      expect(callB).toBeDefined();
      expect(callB.reason).toBe('Đóng cửa khẩn cấp');
    });
  });
});
