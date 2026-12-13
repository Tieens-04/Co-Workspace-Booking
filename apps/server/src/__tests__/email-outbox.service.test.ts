import { describe, it, expect, vi, beforeEach } from 'vitest';
import { BookingStatus, EmailOutboxKind, PaymentStatus, Prisma, Role } from '@prisma/client';
import { EmailOutboxService } from '../services/email-outbox.service.js';
import type { NotificationService } from '../services/notification.service.js';

describe('EmailOutboxService (Unit — CWB-105 ICS metadata)', () => {
  const bookingId = '11111111-1111-4111-8111-111111111111';

  const makeRow = (kind: EmailOutboxKind, status: BookingStatus = BookingStatus.CONFIRMED) => ({
    id: `outbox-${kind}`,
    kind,
    bookingId,
    userId: null,
    eventKey: '',
    status: 'QUEUED' as const,
    attempts: 1,
    lastError: null,
    nextAttemptAt: new Date('2026-10-14T10:00:00Z'),
    sentAt: null,
    createdAt: new Date('2026-10-14T08:00:00Z'),
    updatedAt: new Date('2026-10-14T08:00:00Z'),
    user: null,
    booking: {
      id: bookingId,
      bookingCode: 'CS-20261014-ABCD',
      status,
      startTime: new Date('2026-10-15T02:00:00Z'),
      endTime: new Date('2026-10-15T04:00:00Z'),
      totalAmount: new Prisma.Decimal('300000.00'),
      paymentStatus: PaymentStatus.UNPAID,
      paymentMethod: null,
      paidAt: null,
      cancellationReason: 'Khách bận',
      room: { id: 'room-1', name: 'Room Alpha', status: 'AVAILABLE' as const },
      user: { email: 'customer@example.com', fullName: 'Nguyen Van A', deletedAt: null },
    },
  });

  let notification: {
    canDeliver: ReturnType<typeof vi.fn>;
    sendBookingConfirmation: ReturnType<typeof vi.fn>;
    sendBookingRescheduled: ReturnType<typeof vi.fn>;
    sendBookingCancellation: ReturnType<typeof vi.fn>;
    sendBookingSeriesConfirmation: ReturnType<typeof vi.fn>;
    sendBookingSeriesRescheduled: ReturnType<typeof vi.fn>;
    sendBookingSeriesCancellation: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    notification = {
      canDeliver: vi.fn().mockReturnValue(true),
      sendBookingConfirmation: vi.fn().mockResolvedValue(true),
      sendBookingRescheduled: vi.fn().mockResolvedValue(true),
      sendBookingCancellation: vi.fn().mockResolvedValue(true),
      sendBookingSeriesConfirmation: vi.fn().mockResolvedValue(true),
      sendBookingSeriesRescheduled: vi.fn().mockResolvedValue(true),
      sendBookingSeriesCancellation: vi.fn().mockResolvedValue(true),
    };
  });

  const makeDb = (row: ReturnType<typeof makeRow>, rescheduleCount: number) => {
    const db = {
      $transaction: vi.fn(async (cb: (tx: unknown) => Promise<unknown>) =>
        cb({
          $queryRaw: vi.fn().mockResolvedValue([{ id: row.id }]),
          emailOutbox: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
        }),
      ),
      emailOutbox: {
        findMany: vi.fn().mockResolvedValue([row]),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      auditEvent: {
        findFirst: vi.fn().mockResolvedValue(null),
        count: vi.fn().mockResolvedValue(rescheduleCount),
      },
    };
    return db;
  };

  it('passes bookingId, dtStamp, and sequence=0 for fresh BOOKING_CONFIRMATION', async () => {
    const row = makeRow('BOOKING_CONFIRMATION');
    const now = new Date('2026-10-14T08:00:00Z');
    const service = new EmailOutboxService(
      notification as unknown as NotificationService,
      makeDb(row, 0) as never,
    );

    const res = await service.processDue(now);
    expect(res.sent).toBe(1);
    expect(notification.sendBookingConfirmation).toHaveBeenCalledWith(
      expect.objectContaining({
        bookingId,
        sequence: 0,
        dtStamp: now,
        bookingCode: 'CS-20261014-ABCD',
      }),
    );
  });

  it('uses live rescheduleCount as sequence when BOOKING_CONFIRMATION is delivered/retried after reschedules (R1-01)', async () => {
    const row = makeRow('BOOKING_CONFIRMATION');
    const now = new Date('2026-10-14T09:15:00Z');
    const service = new EmailOutboxService(
      notification as unknown as NotificationService,
      makeDb(row, 2) as never,
    );

    const res = await service.processDue(now);
    expect(res.sent).toBe(1);
    expect(notification.sendBookingConfirmation).toHaveBeenCalledWith(
      expect.objectContaining({
        bookingId,
        sequence: 2,
        dtStamp: now,
        bookingCode: 'CS-20261014-ABCD',
      }),
    );
  });

  it('passes bookingId, dtStamp, and sequence=Math.max(1, rescheduleCount) for BOOKING_RESCHEDULED', async () => {
    const row = makeRow('BOOKING_RESCHEDULED');
    const now = new Date('2026-10-14T08:00:00Z');
    const service = new EmailOutboxService(
      notification as unknown as NotificationService,
      makeDb(row, 2) as never,
    );

    const res = await service.processDue(now);
    expect(res.sent).toBe(1);
    expect(notification.sendBookingRescheduled).toHaveBeenCalledWith(
      expect.objectContaining({
        bookingId,
        sequence: 2,
        dtStamp: now,
      }),
    );
  });

  it('passes bookingId, dtStamp, and sequence=rescheduleCount+1 for BOOKING_CANCELLATION', async () => {
    const row = makeRow('BOOKING_CANCELLATION', BookingStatus.CANCELLED);
    const now = new Date('2026-10-14T08:00:00Z');
    const service = new EmailOutboxService(
      notification as unknown as NotificationService,
      makeDb(row, 2) as never,
    );

    const res = await service.processDue(now);
    expect(res.sent).toBe(1);
    expect(notification.sendBookingCancellation).toHaveBeenCalledWith(
      expect.objectContaining({
        bookingId,
        sequence: 3,
        dtStamp: now,
      }),
    );
  });

  it('delivers BOOKING_SERIES_* emails and matches admin reschedule audit snapshot reason (CWB-107)', async () => {
    const seriesId = '22222222-2222-4222-8222-222222222222';
    const sStart = new Date('2026-10-16T02:00:00Z');
    const sEnd = new Date('2026-10-16T04:00:00Z');
    const makeSeriesRow = (
      kind: EmailOutboxKind,
      status: BookingStatus = BookingStatus.CONFIRMED,
    ) => ({
      id: `outbox-${kind}`,
      kind,
      bookingId: null,
      seriesId,
      userId: null,
      eventKey: '',
      status: 'QUEUED' as const,
      attempts: 1,
      lastError: null,
      nextAttemptAt: new Date('2026-10-14T10:00:00Z'),
      sentAt: null,
      createdAt: new Date('2026-10-14T08:00:00Z'),
      updatedAt: new Date('2026-10-14T08:00:00Z'),
      user: null,
      booking: null,
      series: {
        id: seriesId,
        roomId: 'room-1',
        intervalWeeks: 1,
        requestedOccurrences: 2,
        anchorStartTime: sStart,
        anchorEndTime: sEnd,
        room: { id: 'room-1', name: 'Room Alpha' },
        user: { email: 'customer@example.com', fullName: 'Nguyen Van A', deletedAt: null },
        bookings: [
          {
            id: 'b-1',
            bookingCode: 'CS-20261016-AA11',
            seriesIndex: 1,
            roomId: 'room-1',
            startTime: sStart,
            endTime: sEnd,
            totalAmount: new Prisma.Decimal('200000.00'),
            status,
            cancelledBy: status === BookingStatus.CANCELLED ? Role.ADMIN : null,
            cancelledAt:
              status === BookingStatus.CANCELLED ? new Date('2026-10-14T08:00:00Z') : null,
            cancellationReason: status === BookingStatus.CANCELLED ? 'Đóng chuỗi' : null,
            room: { id: 'room-1', name: 'Room Alpha' },
          },
        ],
      },
    });

    const now = new Date('2026-10-14T08:00:00Z');

    // Confirmation
    const confDb = makeDb(makeSeriesRow('BOOKING_SERIES_CONFIRMATION') as never, 0);
    await new EmailOutboxService(
      notification as unknown as NotificationService,
      confDb as never,
    ).processDue(now);
    expect(notification.sendBookingSeriesConfirmation).toHaveBeenCalledWith(
      expect.objectContaining({ seriesId, sequence: 0, dtStamp: now }),
    );

    // Rescheduled with matching admin audit snapshot
    const reschDb = makeDb(makeSeriesRow('BOOKING_SERIES_RESCHEDULED') as never, 1);
    reschDb.auditEvent.findFirst.mockResolvedValue({
      actorRole: 'ADMIN',
      after: {
        reason: 'Dời lịch bảo trì',
        sessions: [
          {
            bookingCode: 'CS-20261016-AA11',
            roomId: 'room-1',
            startTime: sStart.toISOString(),
            endTime: sEnd.toISOString(),
          },
        ],
      },
    });
    await new EmailOutboxService(
      notification as unknown as NotificationService,
      reschDb as never,
    ).processDue(now);
    expect(notification.sendBookingSeriesRescheduled).toHaveBeenCalledWith(
      expect.objectContaining({
        seriesId,
        sequence: 1,
        reason: 'Dời lịch bảo trì',
        dtStamp: now,
      }),
    );

    // Cancellation
    const cancelDb = makeDb(
      makeSeriesRow('BOOKING_SERIES_CANCELLATION', BookingStatus.CANCELLED) as never,
      1,
    );
    cancelDb.auditEvent.findFirst.mockResolvedValue({
      actorRole: Role.ADMIN,
      after: {
        reason: 'Đóng chuỗi',
        cancelledBookingCodes: ['CS-20261016-AA11'],
      },
    });
    await new EmailOutboxService(
      notification as unknown as NotificationService,
      cancelDb as never,
    ).processDue(now);
    expect(notification.sendBookingSeriesCancellation).toHaveBeenCalledWith(
      expect.objectContaining({
        seriesId,
        allCancelled: true,
        reason: 'Đóng chuỗi',
        sequence: 2,
        dtStamp: now,
      }),
    );
  });

  it('omits prior admin single-session cancellationReason on customer series cancellation (A01-01)', async () => {
    const seriesId = '33333333-3333-4333-8333-333333333333';
    const now = new Date('2026-10-14T10:00:00Z');
    const row = {
      id: 'outbox-series-cust-cancel',
      kind: 'BOOKING_SERIES_CANCELLATION' as EmailOutboxKind,
      bookingId: null,
      seriesId,
      userId: null,
      eventKey: '',
      status: 'QUEUED' as const,
      attempts: 1,
      lastError: null,
      nextAttemptAt: now,
      sentAt: null,
      createdAt: now,
      updatedAt: now,
      user: null,
      booking: null,
      series: {
        id: seriesId,
        roomId: 'room-1',
        intervalWeeks: 1,
        requestedOccurrences: 3,
        anchorStartTime: new Date('2026-10-16T02:00:00Z'),
        anchorEndTime: new Date('2026-10-16T04:00:00Z'),
        room: { id: 'room-1', name: 'Room Alpha' },
        user: { email: 'customer@example.com', fullName: 'Nguyen Van A', deletedAt: null },
        bookings: [
          {
            id: 'b-1',
            bookingCode: 'CS-20261016-AA01',
            seriesIndex: 1,
            roomId: 'room-1',
            startTime: new Date('2026-10-16T02:00:00Z'),
            endTime: new Date('2026-10-16T04:00:00Z'),
            totalAmount: new Prisma.Decimal('200000.00'),
            status: BookingStatus.CANCELLED,
            cancelledBy: Role.ADMIN,
            cancelledAt: new Date('2026-10-14T08:00:00.000Z'),
            cancellationReason: 'Bảo trì điện tầng 3',
            room: { id: 'room-1', name: 'Room Alpha' },
          },
          {
            id: 'b-2',
            bookingCode: 'CS-20261023-AA02',
            seriesIndex: 2,
            roomId: 'room-1',
            startTime: new Date('2026-10-23T02:00:00Z'),
            endTime: new Date('2026-10-23T04:00:00Z'),
            totalAmount: new Prisma.Decimal('200000.00'),
            status: BookingStatus.CANCELLED,
            cancelledBy: Role.CUSTOMER,
            cancelledAt: new Date('2026-10-14T09:00:00.000Z'),
            cancellationReason: null,
            room: { id: 'room-1', name: 'Room Alpha' },
          },
        ],
      },
    };
    const db = makeDb(row as never, 0);
    db.auditEvent.findFirst.mockResolvedValue(null);

    await new EmailOutboxService(
      notification as unknown as NotificationService,
      db as never,
    ).processDue(now);

    expect(notification.sendBookingSeriesCancellation).toHaveBeenCalledWith(
      expect.objectContaining({
        seriesId,
        allCancelled: true,
        reason: null,
      }),
    );
  });

  it('uses latest BOOKING_SERIES_CANCELLED_BY_ADMIN reason instead of stale session-1 reason (A01-01)', async () => {
    const seriesId = '44444444-4444-4444-8444-444444444444';
    const now = new Date('2026-10-14T10:00:00Z');
    const row = {
      id: 'outbox-series-admin-cancel',
      kind: 'BOOKING_SERIES_CANCELLATION' as EmailOutboxKind,
      bookingId: null,
      seriesId,
      userId: null,
      eventKey: '',
      status: 'QUEUED' as const,
      attempts: 1,
      lastError: null,
      nextAttemptAt: now,
      sentAt: null,
      createdAt: now,
      updatedAt: now,
      user: null,
      booking: null,
      series: {
        id: seriesId,
        roomId: 'room-1',
        intervalWeeks: 1,
        requestedOccurrences: 3,
        anchorStartTime: new Date('2026-10-16T02:00:00Z'),
        anchorEndTime: new Date('2026-10-16T04:00:00Z'),
        room: { id: 'room-1', name: 'Room Alpha' },
        user: { email: 'customer@example.com', fullName: 'Nguyen Van A', deletedAt: null },
        bookings: [
          {
            id: 'b-1',
            bookingCode: 'CS-20261016-BB01',
            seriesIndex: 1,
            roomId: 'room-1',
            startTime: new Date('2026-10-16T02:00:00Z'),
            endTime: new Date('2026-10-16T04:00:00Z'),
            totalAmount: new Prisma.Decimal('200000.00'),
            status: BookingStatus.CANCELLED,
            cancelledBy: Role.ADMIN,
            cancelledAt: new Date('2026-10-14T08:00:00.000Z'),
            cancellationReason: 'Khách xin hủy lẻ buổi 1',
            room: { id: 'room-1', name: 'Room Alpha' },
          },
          {
            id: 'b-2',
            bookingCode: 'CS-20261023-BB02',
            seriesIndex: 2,
            roomId: 'room-1',
            startTime: new Date('2026-10-23T02:00:00Z'),
            endTime: new Date('2026-10-23T04:00:00Z'),
            totalAmount: new Prisma.Decimal('200000.00'),
            status: BookingStatus.CANCELLED,
            cancelledBy: Role.ADMIN,
            cancelledAt: new Date('2026-10-14T09:00:00.000Z'),
            cancellationReason: 'Đóng cửa khẩn cấp',
            room: { id: 'room-1', name: 'Room Alpha' },
          },
          {
            id: 'b-3',
            bookingCode: 'CS-20261030-BB03',
            seriesIndex: 3,
            roomId: 'room-1',
            startTime: new Date('2026-10-30T02:00:00Z'),
            endTime: new Date('2026-10-30T04:00:00Z'),
            totalAmount: new Prisma.Decimal('200000.00'),
            status: BookingStatus.CANCELLED,
            cancelledBy: Role.ADMIN,
            cancelledAt: new Date('2026-10-14T09:00:00.000Z'),
            cancellationReason: 'Đóng cửa khẩn cấp',
            room: { id: 'room-1', name: 'Room Alpha' },
          },
        ],
      },
    };
    const db = makeDb(row as never, 0);
    db.auditEvent.findFirst.mockResolvedValue({
      actorRole: Role.ADMIN,
      after: {
        reason: 'Đóng cửa khẩn cấp',
        cancelledBookingCodes: ['CS-20261023-BB02', 'CS-20261030-BB03'],
      },
    });

    await new EmailOutboxService(
      notification as unknown as NotificationService,
      db as never,
    ).processDue(now);

    expect(notification.sendBookingSeriesCancellation).toHaveBeenCalledWith(
      expect.objectContaining({
        seriesId,
        allCancelled: true,
        reason: 'Đóng cửa khẩn cấp',
      }),
    );
  });

  it('drops admin reason when a customer cancellation shares the same millisecond cancelledAt (A01-01)', async () => {
    const seriesId = '55555555-5555-4555-8555-555555555555';
    const sameMs = new Date('2026-10-14T09:00:00.123Z');
    const now = new Date('2026-10-14T10:00:00Z');
    const row = {
      id: 'outbox-series-tie-cancel',
      kind: 'BOOKING_SERIES_CANCELLATION' as EmailOutboxKind,
      bookingId: null,
      seriesId,
      userId: null,
      eventKey: '',
      status: 'QUEUED' as const,
      attempts: 1,
      lastError: null,
      nextAttemptAt: now,
      sentAt: null,
      createdAt: now,
      updatedAt: now,
      user: null,
      booking: null,
      series: {
        id: seriesId,
        roomId: 'room-1',
        intervalWeeks: 1,
        requestedOccurrences: 3,
        anchorStartTime: new Date('2026-10-16T02:00:00Z'),
        anchorEndTime: new Date('2026-10-16T04:00:00Z'),
        room: { id: 'room-1', name: 'Room Alpha' },
        user: { email: 'customer@example.com', fullName: 'Nguyen Van A', deletedAt: null },
        bookings: [
          {
            id: 'b-1',
            bookingCode: 'CS-20261016-CC01',
            seriesIndex: 1,
            roomId: 'room-1',
            startTime: new Date('2026-10-16T02:00:00Z'),
            endTime: new Date('2026-10-16T04:00:00Z'),
            totalAmount: new Prisma.Decimal('200000.00'),
            status: BookingStatus.CANCELLED,
            cancelledBy: Role.ADMIN,
            cancelledAt: sameMs,
            cancellationReason: 'Bảo trì',
            room: { id: 'room-1', name: 'Room Alpha' },
          },
          {
            id: 'b-2',
            bookingCode: 'CS-20261023-CC02',
            seriesIndex: 2,
            roomId: 'room-1',
            startTime: new Date('2026-10-23T02:00:00Z'),
            endTime: new Date('2026-10-23T04:00:00Z'),
            totalAmount: new Prisma.Decimal('200000.00'),
            status: BookingStatus.CANCELLED,
            cancelledBy: Role.ADMIN,
            cancelledAt: sameMs,
            cancellationReason: 'Bảo trì',
            room: { id: 'room-1', name: 'Room Alpha' },
          },
          {
            id: 'b-3',
            bookingCode: 'CS-20261030-CC03',
            seriesIndex: 3,
            roomId: 'room-1',
            startTime: new Date('2026-10-30T02:00:00Z'),
            endTime: new Date('2026-10-30T04:00:00Z'),
            totalAmount: new Prisma.Decimal('200000.00'),
            status: BookingStatus.CANCELLED,
            cancelledBy: Role.CUSTOMER,
            cancelledAt: sameMs,
            cancellationReason: null,
            room: { id: 'room-1', name: 'Room Alpha' },
          },
        ],
      },
    };
    const db = makeDb(row as never, 0);
    db.auditEvent.findFirst.mockResolvedValue({
      actorRole: Role.ADMIN,
      after: {
        reason: 'Bảo trì',
        cancelledBookingCodes: ['CS-20261016-CC01', 'CS-20261023-CC02'],
      },
    });

    await new EmailOutboxService(
      notification as unknown as NotificationService,
      db as never,
    ).processDue(now);

    expect(notification.sendBookingSeriesCancellation).toHaveBeenCalledWith(
      expect.objectContaining({
        seriesId,
        allCancelled: true,
        reason: null,
      }),
    );
  });
});
