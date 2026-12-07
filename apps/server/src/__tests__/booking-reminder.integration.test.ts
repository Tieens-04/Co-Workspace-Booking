import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { BookingStatus, PaymentStatus, Prisma, Role, RoomStatus } from '@prisma/client';
import prisma from '../utils/prisma.util.js';
import { ENV } from '../config/env.config.js';
import { bookingRepository } from '../repositories/booking.repository.js';
import { EmailOutboxService } from '../services/email-outbox.service.js';
import { NotificationService } from '../services/notification.service.js';

const HOUR = 3_600_000;

/**
 * CWB-80: reminder emails. A fixed `now` far in the future keeps this suite's window free of
 * bookings left by other suites, so counts below are exact.
 */
describe('Booking reminder emails (CWB-80, real MySQL)', () => {
  const defaultReminderHours = ENV.BOOKING_REMINDER_HOURS;
  const tag = randomUUID().slice(0, 8);
  const now = new Date('2031-03-03T01:00:00.000Z'); // 08:00 Vietnam
  let customerId: string;
  let adminId: string;
  let roomId: string;
  let seq = 0;

  const fakeNotifier = (outcome: () => Promise<boolean> = async () => true) => {
    const reminder = vi.fn(outcome);
    const rescheduled = vi.fn(outcome);
    const notifier = {
      canDeliver: () => true,
      sendBookingConfirmation: vi.fn(async () => true),
      sendBookingCancellation: vi.fn(async () => true),
      sendBookingRescheduled: rescheduled,
      sendBookingReminder: reminder,
    } as unknown as NotificationService;
    return { notifier, reminder, rescheduled };
  };

  const booking = (
    startOffsetMs: number,
    overrides: Partial<Prisma.BookingUncheckedCreateInput> = {},
  ) => {
    const start = new Date(now.getTime() + startOffsetMs);
    return prisma.booking.create({
      data: {
        bookingCode: `REM-${tag}-${++seq}`,
        userId: customerId,
        roomId,
        startTime: start,
        endTime: new Date(start.getTime() + HOUR),
        totalAmount: new Prisma.Decimal('150000.00'),
        status: BookingStatus.CONFIRMED,
        // Booked well before the reminder window opened.
        createdAt: new Date(now.getTime() - 3 * 24 * HOUR),
        ...overrides,
      },
    });
  };

  const reminderRows = (bookingId: string) =>
    prisma.emailOutbox.findMany({ where: { bookingId, kind: 'BOOKING_REMINDER' } });

  /** Only this suite's reminders may be due while it drives the worker directly. */
  const isolateQueue = () =>
    prisma.emailOutbox.updateMany({
      where: { status: 'QUEUED', booking: { roomId: { not: roomId } } },
      data: { status: 'SKIPPED', lastError: 'TEST_ISOLATION' },
    });

  beforeAll(async () => {
    ENV.BOOKING_REMINDER_HOURS = 2;
    const customer = await prisma.user.create({
      data: {
        email: `reminder_${tag}@example.com`,
        passwordHash: '!integration-test-account',
        fullName: 'Khách <b>Nhắc</b>',
        emailVerifiedAt: new Date(),
      },
    });
    customerId = customer.id;
    const admin = await prisma.user.create({
      data: {
        email: `reminder_admin_${tag}@example.com`,
        passwordHash: '!integration-test-account',
        fullName: 'Admin Nhắc',
        role: Role.ADMIN,
        emailVerifiedAt: new Date(),
      },
    });
    adminId = admin.id;
    const room = await prisma.room.create({
      data: {
        name: `Reminder ${tag}`,
        capacity: 4,
        pricePerHour: new Prisma.Decimal('150000.00'),
        status: RoomStatus.AVAILABLE,
      },
    });
    roomId = room.id;
  });

  afterAll(async () => {
    ENV.BOOKING_REMINDER_HOURS = defaultReminderHours;
    await prisma.auditEvent.deleteMany({ where: { actorId: { in: [customerId, adminId] } } });
    await prisma.booking.deleteMany({ where: { roomId } }); // cascades outbox rows
    await prisma.room.deleteMany({ where: { id: roomId } });
    await prisma.user.deleteMany({ where: { id: { in: [customerId, adminId] } } });
  });

  it('queues exactly the CONFIRMED customer bookings starting within the window', async () => {
    const inside = await booking(2 * HOUR); // boundary: exactly X hours ahead
    const soon = await booking(30 * 60_000);
    const tooEarly = await booking(2 * HOUR + 30 * 60_000);
    const started = await booking(-30 * 60_000);
    const cancelled = await booking(HOUR, { status: BookingStatus.CANCELLED });
    const completed = await booking(HOUR, { status: BookingStatus.COMPLETED });
    const guest = await booking(HOUR, {
      userId: null,
      guestName: 'Vãng lai',
      guestPhone: '0901234567',
    });
    // Booked 1h40m before its start, i.e. inside the 2-hour window: the confirmation is the reminder.
    const lastMinute = await booking(90 * 60_000, {
      createdAt: new Date(now.getTime() - 10 * 60_000),
    });

    const service = new EmailOutboxService(fakeNotifier().notifier);
    const queued = await service.enqueueDueReminders(now, 2);

    expect(queued).toBe(2);
    expect(await reminderRows(inside.id)).toHaveLength(1);
    expect(await reminderRows(soon.id)).toHaveLength(1);
    for (const skipped of [tooEarly, started, cancelled, completed, guest, lastMinute]) {
      expect(await reminderRows(skipped.id)).toHaveLength(0);
    }
  });

  it('is idempotent across reruns and concurrent workers', async () => {
    const target = await booking(90 * 60_000);
    const a = new EmailOutboxService(fakeNotifier().notifier);
    const b = new EmailOutboxService(fakeNotifier().notifier);

    await Promise.all([a.enqueueDueReminders(now, 2), b.enqueueDueReminders(now, 2)]);
    await a.enqueueDueReminders(new Date(now.getTime() + 60_000), 2);

    expect(await reminderRows(target.id)).toHaveLength(1);
  });

  it('sends the reminder once with booking details and payment status', async () => {
    const target = await booking(100 * 60_000, { paymentStatus: PaymentStatus.UNPAID });
    const { notifier, reminder } = fakeNotifier();
    const service = new EmailOutboxService(notifier);
    await service.enqueueDueReminders(now, 2);
    await isolateQueue();

    const result = await service.processDue(now, 50);

    expect(result.sent).toBeGreaterThanOrEqual(1);
    expect(reminder).toHaveBeenCalledWith(
      expect.objectContaining({
        bookingCode: target.bookingCode,
        roomName: `Reminder ${tag}`,
        recipientEmail: `reminder_${tag}@example.com`,
        totalAmount: '150000.00',
        isPaid: false,
        startTime: target.startTime,
      }),
    );
    const [row] = await reminderRows(target.id);
    expect(row.status).toBe('SENT');

    // Sent reminders are never queued again.
    await service.enqueueDueReminders(new Date(now.getTime() + 5 * 60_000), 2);
    expect(await reminderRows(target.id)).toHaveLength(1);
  });

  it('skips a reminder whose booking was cancelled or already started before sending', async () => {
    const cancelledLater = await booking(110 * 60_000);
    const startsSoon = await booking(115 * 60_000);
    const { notifier, reminder } = fakeNotifier();
    const service = new EmailOutboxService(notifier);
    await service.enqueueDueReminders(now, 2);
    await prisma.booking.update({
      where: { id: cancelledLater.id },
      data: { status: BookingStatus.CANCELLED },
    });
    await isolateQueue();

    // The worker was down until after `startsSoon` began.
    await service.processDue(new Date(now.getTime() + 116 * 60_000), 50);

    const [cancelledRow] = await reminderRows(cancelledLater.id);
    expect(cancelledRow).toMatchObject({ status: 'SKIPPED', lastError: 'BOOKING_CANCELLED' });
    const [expiredRow] = await reminderRows(startsSoon.id);
    expect(expiredRow).toMatchObject({ status: 'SKIPPED', lastError: 'REMINDER_EXPIRED' });
    expect(reminder).not.toHaveBeenCalledWith(
      expect.objectContaining({ bookingCode: cancelledLater.bookingCode }),
    );
  });

  it('re-checks the booking on an admin retry and keeps the booking unchanged on SMTP failure', async () => {
    const target = await booking(105 * 60_000);
    const failing = fakeNotifier(async () => false);
    const service = new EmailOutboxService(failing.notifier);
    await service.enqueueDueReminders(now, 2);
    await isolateQueue();

    await service.processDue(now, 50);
    const [afterFailure] = await reminderRows(target.id);
    expect(afterFailure).toMatchObject({ status: 'QUEUED', lastError: 'SMTP_ERROR', attempts: 1 });
    const unchanged = await prisma.booking.findUniqueOrThrow({ where: { id: target.id } });
    expect(unchanged.status).toBe(BookingStatus.CONFIRMED);
    expect(unchanged.paymentStatus).toBe(PaymentStatus.UNPAID);

    // Park it as FAILED, cancel the booking, then the admin requeues it.
    await prisma.emailOutbox.update({
      where: { id: afterFailure.id },
      data: { status: 'FAILED' },
    });
    await prisma.booking.update({
      where: { id: target.id },
      data: { status: BookingStatus.CANCELLED },
    });
    await service.retry(afterFailure.id, now);
    await isolateQueue();
    await service.processDue(now, 50);

    const [final] = await reminderRows(target.id);
    expect(final).toMatchObject({ status: 'SKIPPED', lastError: 'BOOKING_CANCELLED' });
  });

  it('CWB-113: does not let >200 short-notice bookings starve advance bookings in enqueueDueReminders', async () => {
    const scanNow = new Date('2031-03-04T01:00:00.000Z'); // 08:00 Vietnam
    const shortStart = new Date(scanNow.getTime() + 30 * 60_000);
    const shortEnd = new Date(shortStart.getTime() + HOUR);

    // 205 short-notice bookings starting earlier than the advance bookings would fill LIMIT 200
    // if filtering happened only in JS.
    await prisma.booking.createMany({
      data: Array.from({ length: 205 }, () => ({
        bookingCode: `REM-SN-${tag}-${++seq}`,
        userId: customerId,
        roomId,
        startTime: shortStart,
        endTime: shortEnd,
        totalAmount: new Prisma.Decimal('150000.00'),
        status: BookingStatus.CONFIRMED,
        createdAt: scanNow,
      })),
    });

    const advanceStart = new Date(scanNow.getTime() + 90 * 60_000);
    const advanceA = await prisma.booking.create({
      data: {
        bookingCode: `REM-ADV-${tag}-${++seq}`,
        userId: customerId,
        roomId,
        startTime: advanceStart,
        endTime: new Date(advanceStart.getTime() + HOUR),
        totalAmount: new Prisma.Decimal('150000.00'),
        status: BookingStatus.CONFIRMED,
        createdAt: new Date(scanNow.getTime() - 2 * 24 * HOUR),
      },
    });
    const advanceB = await prisma.booking.create({
      data: {
        bookingCode: `REM-ADV-${tag}-${++seq}`,
        userId: customerId,
        roomId,
        startTime: advanceStart,
        endTime: new Date(advanceStart.getTime() + HOUR),
        totalAmount: new Prisma.Decimal('150000.00'),
        status: BookingStatus.CONFIRMED,
        createdAt: new Date(advanceStart.getTime() - 2 * HOUR), // exact lead boundary
      },
    });
    const justInsideLead = await prisma.booking.create({
      data: {
        bookingCode: `REM-EDGE-${tag}-${++seq}`,
        userId: customerId,
        roomId,
        startTime: advanceStart,
        endTime: new Date(advanceStart.getTime() + HOUR),
        totalAmount: new Prisma.Decimal('150000.00'),
        status: BookingStatus.CONFIRMED,
        createdAt: new Date(advanceStart.getTime() - 2 * HOUR + 1), // 1ms inside lead window
      },
    });

    const service = new EmailOutboxService(fakeNotifier().notifier);
    expect(await service.enqueueDueReminders(scanNow, 0)).toBe(0);
    const queued = await service.enqueueDueReminders(scanNow, 2);

    expect(queued).toBe(2);
    expect(await reminderRows(advanceA.id)).toHaveLength(1);
    expect(await reminderRows(advanceB.id)).toHaveLength(1);
    expect(await reminderRows(justInsideLead.id)).toHaveLength(0);
    const shortNoticeReminderCount = await prisma.emailOutbox.count({
      where: {
        kind: 'BOOKING_REMINDER',
        booking: { bookingCode: { startsWith: `REM-SN-${tag}-` } },
      },
    });
    expect(shortNoticeReminderCount).toBe(0);
  });

  it('CWB-113: suppresses BOOKING_REMINDER on short-notice customer reschedule and restores it when rescheduled far ahead', async () => {
    const leadHours = ENV.BOOKING_REMINDER_HOURS;
    const evalNow = new Date('2031-03-05T02:00:00.000Z'); // 09:00 Vietnam
    const initialStart = new Date(evalNow.getTime() + (leadHours + 3) * HOUR);
    const target = await prisma.booking.create({
      data: {
        bookingCode: `REM-CR-${tag}-${++seq}`,
        userId: customerId,
        roomId,
        startTime: initialStart,
        endTime: new Date(initialStart.getTime() + HOUR),
        totalAmount: new Prisma.Decimal('150000.00'),
        status: BookingStatus.CONFIRMED,
        createdAt: new Date(evalNow.getTime() - 3 * 24 * HOUR),
      },
    });

    // Pre-populate an existing QUEUED reminder so short-notice reschedule also exercises upsert.update.
    await prisma.emailOutbox.create({
      data: {
        kind: 'BOOKING_REMINDER',
        bookingId: target.id,
        eventKey: '',
        status: 'QUEUED',
      },
    });

    // Customer moves the booking into the reminder window (1 hour ahead, <= leadHours).
    const shortStart = new Date(evalNow.getTime() + HOUR);
    const shortEnd = new Date(shortStart.getTime() + HOUR);
    await bookingRepository.rescheduleBooking(
      customerId,
      target.id,
      { startTime: shortStart.toISOString(), endTime: shortEnd.toISOString() },
      evalNow,
    );

    const [skippedRow] = await reminderRows(target.id);
    expect(skippedRow).toMatchObject({
      status: 'SKIPPED',
      lastError: 'SHORT_NOTICE_RESCHEDULE',
      attempts: 0,
      sentAt: null,
    });

    const { notifier, reminder, rescheduled } = fakeNotifier();
    const service = new EmailOutboxService(notifier);
    await expect(service.retry(skippedRow.id, evalNow)).rejects.toMatchObject({
      statusCode: 409,
      code: 'EMAIL_NOT_RETRYABLE',
    });
    expect(await service.enqueueDueReminders(evalNow, leadHours)).toBe(0);

    await prisma.emailOutbox.updateMany({
      where: { status: 'QUEUED', OR: [{ bookingId: null }, { bookingId: { not: target.id } }] },
      data: { status: 'SKIPPED', lastError: 'TEST_ISOLATION' },
    });
    await service.processDue(evalNow, 50);

    expect(rescheduled).toHaveBeenCalledTimes(1);
    expect(rescheduled).toHaveBeenCalledWith(
      expect.objectContaining({ bookingCode: target.bookingCode }),
    );
    expect(reminder).not.toHaveBeenCalled();

    // Rescheduling again outside the reminder window removes the SKIPPED marker so reminder works later.
    const farStart = new Date(evalNow.getTime() + (leadHours + 4) * HOUR);
    const farEnd = new Date(farStart.getTime() + HOUR);
    await bookingRepository.rescheduleBooking(
      customerId,
      target.id,
      { startTime: farStart.toISOString(), endTime: farEnd.toISOString() },
      evalNow,
    );
    expect(await reminderRows(target.id)).toHaveLength(0);

    const laterNow = new Date(farStart.getTime() - HOUR);
    expect(await service.enqueueDueReminders(laterNow, leadHours)).toBe(1);
    const [restoredRow] = await reminderRows(target.id);
    expect(restoredRow).toMatchObject({ status: 'QUEUED', lastError: null });
  });

  it('CWB-113: suppresses BOOKING_REMINDER on short-notice admin reschedule including exact lead boundary', async () => {
    const leadHours = ENV.BOOKING_REMINDER_HOURS;
    const evalNow = new Date('2031-03-06T02:00:00.000Z'); // 09:00 Vietnam
    const initialStartA = new Date(evalNow.getTime() + (leadHours + 3) * HOUR);
    const initialStartB = new Date(evalNow.getTime() + (leadHours + 4) * HOUR);
    const [bookingA, bookingB] = await Promise.all([
      prisma.booking.create({
        data: {
          bookingCode: `REM-AR1-${tag}-${++seq}`,
          userId: customerId,
          roomId,
          startTime: initialStartA,
          endTime: new Date(initialStartA.getTime() + HOUR),
          totalAmount: new Prisma.Decimal('150000.00'),
          status: BookingStatus.CONFIRMED,
          createdAt: new Date(evalNow.getTime() - 3 * 24 * HOUR),
        },
      }),
      prisma.booking.create({
        data: {
          bookingCode: `REM-AR2-${tag}-${++seq}`,
          userId: customerId,
          roomId,
          startTime: initialStartB,
          endTime: new Date(initialStartB.getTime() + HOUR),
          totalAmount: new Prisma.Decimal('150000.00'),
          status: BookingStatus.CONFIRMED,
          createdAt: new Date(evalNow.getTime() - 3 * 24 * HOUR),
        },
      }),
    ]);

    const adminActor = { id: adminId, role: Role.ADMIN };
    // Inside reminder window (1 hour ahead)
    const insideStart = new Date(evalNow.getTime() + HOUR);
    await bookingRepository.rescheduleBookingForAdmin(
      bookingA.id,
      {
        startTime: insideStart.toISOString(),
        endTime: new Date(insideStart.getTime() + HOUR).toISOString(),
        reason: 'Chuyển lịch theo yêu cầu khách',
      },
      adminActor,
      evalNow,
    );

    // Exact lead boundary (newStartTime - evaluationTime === leadHours * HOUR)
    const boundaryStart = new Date(evalNow.getTime() + leadHours * HOUR);
    await bookingRepository.rescheduleBookingForAdmin(
      bookingB.id,
      {
        startTime: boundaryStart.toISOString(),
        endTime: new Date(boundaryStart.getTime() + HOUR).toISOString(),
        reason: 'Chuyển lịch đúng mốc cửa sổ nhắc',
      },
      adminActor,
      evalNow,
    );

    for (const id of [bookingA.id, bookingB.id]) {
      const [row] = await reminderRows(id);
      expect(row).toMatchObject({
        status: 'SKIPPED',
        lastError: 'SHORT_NOTICE_RESCHEDULE',
        attempts: 0,
        sentAt: null,
      });
    }

    const { notifier, reminder, rescheduled } = fakeNotifier();
    const service = new EmailOutboxService(notifier);
    expect(await service.enqueueDueReminders(evalNow, leadHours)).toBe(0);

    await prisma.emailOutbox.updateMany({
      where: {
        status: 'QUEUED',
        OR: [{ bookingId: null }, { bookingId: { notIn: [bookingA.id, bookingB.id] } }],
      },
      data: { status: 'SKIPPED', lastError: 'TEST_ISOLATION' },
    });
    await service.processDue(evalNow, 50);

    expect(rescheduled).toHaveBeenCalledTimes(2);
    expect(reminder).not.toHaveBeenCalled();
  });

  it('CWB-113: still queues reminders when non-reschedule updates (note/payment) bump updatedAt inside the window', async () => {
    const evalNow = new Date('2031-03-07T02:00:00.000Z'); // 09:00 Vietnam
    const start = new Date(evalNow.getTime() + 90 * 60_000);
    const target = await prisma.booking.create({
      data: {
        bookingCode: `REM-UPD-${tag}-${++seq}`,
        userId: customerId,
        roomId,
        startTime: start,
        endTime: new Date(start.getTime() + HOUR),
        totalAmount: new Prisma.Decimal('150000.00'),
        status: BookingStatus.CONFIRMED,
        createdAt: new Date(evalNow.getTime() - 3 * 24 * HOUR),
      },
    });

    // Simulate payment confirmation + note update inside the reminder window (bumps updatedAt).
    await prisma.booking.update({
      where: { id: target.id },
      data: {
        note: 'Khách yêu cầu thêm ổ cắm',
        paymentStatus: PaymentStatus.PAID,
        paidAt: evalNow,
        updatedAt: evalNow,
      },
    });

    const service = new EmailOutboxService(fakeNotifier().notifier);
    expect(await service.enqueueDueReminders(evalNow, 2)).toBe(1);
    const [row] = await reminderRows(target.id);
    expect(row).toMatchObject({ status: 'QUEUED' });
  });

  it('CWB-113 (R1-01): skips bookings locked by an in-flight far reschedule so enqueueDueReminders never queues early reminders', async () => {
    const evalNow = new Date('2031-03-08T01:00:00.000Z'); // 08:00 Vietnam
    const inWindowStart = new Date(evalNow.getTime() + 90 * 60_000);
    const target = await prisma.booking.create({
      data: {
        bookingCode: `REM-LCK-${tag}-${++seq}`,
        userId: customerId,
        roomId,
        startTime: inWindowStart,
        endTime: new Date(inWindowStart.getTime() + HOUR),
        totalAmount: new Prisma.Decimal('150000.00'),
        status: BookingStatus.CONFIRMED,
        createdAt: new Date(evalNow.getTime() - 3 * 24 * HOUR),
      },
    });

    const service = new EmailOutboxService(fakeNotifier().notifier);
    await isolateQueue();
    await prisma.emailOutbox.updateMany({
      where: { status: 'QUEUED' },
      data: { status: 'SKIPPED', lastError: 'TEST_ISOLATION' },
    });

    let releaseLock!: () => void;
    const lockAcquired = new Promise<void>((resolve) => {
      const release = () => resolve();
      void prisma.$transaction(async (tx) => {
        await tx.$queryRaw(Prisma.sql`SELECT id FROM bookings WHERE id = ${target.id} FOR UPDATE`);
        release();
        await new Promise<void>((done) => {
          releaseLock = done;
        });
        const farStart = new Date(evalNow.getTime() + 10 * HOUR);
        await tx.booking.update({
          where: { id: target.id },
          data: { startTime: farStart, endTime: new Date(farStart.getTime() + HOUR) },
        });
      });
    });

    await lockAcquired;
    // While the booking row lock is held, FOR UPDATE OF b SKIP LOCKED skips it cleanly.
    expect(await service.enqueueDueReminders(evalNow, 2)).toBe(0);
    expect(await reminderRows(target.id)).toHaveLength(0);

    releaseLock();
    // Wait briefly for transaction commit then confirm the far-rescheduled booking is still not queued.
    await expect
      .poll(async () =>
        (await prisma.booking.findUniqueOrThrow({ where: { id: target.id } })).startTime.getTime(),
      )
      .toBe(evalNow.getTime() + 10 * HOUR);
    expect(await service.enqueueDueReminders(evalNow, 2)).toBe(0);
    expect(await reminderRows(target.id)).toHaveLength(0);
  });

  it('CWB-113 (R1-03): skips delivering a stale BOOKING_REMINDER when a short-notice reschedule commits mid-batch', async () => {
    const evalNow = new Date('2031-03-09T01:00:00.000Z'); // 08:00 Vietnam
    const secondRoom = await prisma.room.create({
      data: {
        name: `Reminder Second ${tag}`,
        capacity: 4,
        pricePerHour: new Prisma.Decimal('150000.00'),
        status: RoomStatus.AVAILABLE,
      },
    });
    try {
      const bookingA = await prisma.booking.create({
        data: {
          bookingCode: `REM-B1-${tag}-${++seq}`,
          userId: customerId,
          roomId,
          startTime: new Date(evalNow.getTime() + 2 * HOUR),
          endTime: new Date(evalNow.getTime() + 3 * HOUR),
          totalAmount: new Prisma.Decimal('150000.00'),
          status: BookingStatus.CONFIRMED,
          createdAt: new Date(evalNow.getTime() - 3 * 24 * HOUR),
        },
      });
      const bookingB = await prisma.booking.create({
        data: {
          bookingCode: `REM-B2-${tag}-${++seq}`,
          userId: customerId,
          roomId: secondRoom.id,
          startTime: new Date(evalNow.getTime() + 2 * HOUR),
          endTime: new Date(evalNow.getTime() + 3 * HOUR),
          totalAmount: new Prisma.Decimal('150000.00'),
          status: BookingStatus.CONFIRMED,
          createdAt: new Date(evalNow.getTime() - 3 * 24 * HOUR),
        },
      });

      await prisma.emailOutbox.updateMany({
        where: { status: 'QUEUED' },
        data: { status: 'SKIPPED', lastError: 'TEST_ISOLATION' },
      });

      const setupService = new EmailOutboxService(fakeNotifier().notifier);
      expect(await setupService.enqueueDueReminders(evalNow, 2)).toBe(2);

      let rescheduledTarget: typeof bookingA | null = null;
      let rescheduleError: unknown = null;
      const reminderSpy = vi.fn(async (payload: { bookingCode: string }) => {
        if (!rescheduledTarget) {
          const other = payload.bookingCode === bookingA.bookingCode ? bookingB : bookingA;
          rescheduledTarget = other;
          // Move the remaining booking in the batch onto a short-notice slot (evalNow + 1h <= 2h).
          const shortStart = new Date(evalNow.getTime() + HOUR);
          try {
            await bookingRepository.rescheduleBooking(
              customerId,
              other.id,
              {
                startTime: shortStart.toISOString(),
                endTime: new Date(shortStart.getTime() + HOUR).toISOString(),
              },
              evalNow,
            );
          } catch (err) {
            rescheduleError = err;
          }
        }
        return true;
      });
      const rescheduledSpy = vi.fn(async () => true);
      const batchNotifier = {
        canDeliver: () => true,
        sendBookingConfirmation: vi.fn(async () => true),
        sendBookingCancellation: vi.fn(async () => true),
        sendBookingRescheduled: rescheduledSpy,
        sendBookingReminder: reminderSpy,
      } as unknown as NotificationService;

      const batchWorker = new EmailOutboxService(batchNotifier);
      await batchWorker.processDue(evalNow, 50);

      expect(rescheduleError).toBeNull();
      expect(rescheduledTarget).not.toBeNull();
      const firstDelivered = rescheduledTarget!.id === bookingA.id ? bookingB : bookingA;
      expect(reminderSpy).toHaveBeenCalledTimes(1);
      expect(reminderSpy).toHaveBeenCalledWith(
        expect.objectContaining({ bookingCode: firstDelivered.bookingCode }),
      );
      expect(rescheduledSpy).not.toHaveBeenCalled();

      const [targetReminder] = await reminderRows(rescheduledTarget!.id);
      expect(targetReminder).toMatchObject({
        status: 'SKIPPED',
        lastError: 'SHORT_NOTICE_RESCHEDULE',
        attempts: 0,
        sentAt: null,
      });

      // Next pass delivers only BOOKING_RESCHEDULED for the rescheduled booking, never its reminder.
      await batchWorker.processDue(evalNow, 50);
      expect(rescheduledSpy).toHaveBeenCalledTimes(1);
      expect(rescheduledSpy).toHaveBeenCalledWith(
        expect.objectContaining({ bookingCode: rescheduledTarget!.bookingCode }),
      );
      expect(reminderSpy).toHaveBeenCalledTimes(1);
    } finally {
      await prisma.booking.deleteMany({ where: { roomId: secondRoom.id } });
      await prisma.room.deleteMany({ where: { id: secondRoom.id } });
    }
  });
});
