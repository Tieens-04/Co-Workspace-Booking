import { describe, it, expect, vi, beforeEach } from 'vitest';
import { BookingStatus, EmailOutboxKind, PaymentStatus, Prisma } from '@prisma/client';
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
  };

  beforeEach(() => {
    notification = {
      canDeliver: vi.fn().mockReturnValue(true),
      sendBookingConfirmation: vi.fn().mockResolvedValue(true),
      sendBookingRescheduled: vi.fn().mockResolvedValue(true),
      sendBookingCancellation: vi.fn().mockResolvedValue(true),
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
});
