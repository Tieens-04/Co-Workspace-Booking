import { EmailOutboxKind, Prisma } from '@prisma/client';
import { ENV } from '../config/env.config.js';

/**
 * Queues a booking email inside the caller's transaction so it commits or rolls back with the
 * booking change. The (kind, booking_id, event_key) unique key makes repeated enqueues a no-op, so
 * retries and idempotent cancellations never queue a second email for the same event.
 */
export async function enqueueBookingEmail(
  tx: Prisma.TransactionClient,
  kind: EmailOutboxKind,
  bookingId: string,
): Promise<void> {
  await tx.emailOutbox.createMany({ data: [{ kind, bookingId }], skipDuplicates: true });
}

export async function enqueueBookingSeriesEmail(
  tx: Prisma.TransactionClient,
  kind:
    'BOOKING_SERIES_CONFIRMATION' | 'BOOKING_SERIES_CANCELLATION' | 'BOOKING_SERIES_RESCHEDULED',
  seriesId: string,
  now: Date,
): Promise<void> {
  if (kind === 'BOOKING_SERIES_CONFIRMATION') {
    await tx.emailOutbox.createMany({ data: [{ kind, seriesId }], skipDuplicates: true });
    return;
  }

  await tx.emailOutbox.upsert({
    where: {
      kind_seriesId_eventKey: {
        kind,
        seriesId,
        eventKey: '',
      },
    },
    create: {
      kind,
      seriesId,
      eventKey: '',
      status: 'QUEUED',
      attempts: 0,
      nextAttemptAt: now,
      lastError: null,
      sentAt: null,
    },
    update: {
      status: 'QUEUED',
      attempts: 0,
      nextAttemptAt: now,
      lastError: null,
      sentAt: null,
    },
  });
}

export async function enqueueBookingUnavailableEmails(
  tx: Prisma.TransactionClient,
  bookingIds: readonly string[],
  eventKey: string,
): Promise<void> {
  if (bookingIds.length === 0) {
    return;
  }

  const uniqueBookingIds = Array.from(new Set(bookingIds));
  await tx.emailOutbox.createMany({
    data: uniqueBookingIds.map((bookingId) => ({
      kind: 'BOOKING_ROOM_UNAVAILABLE' as const,
      bookingId,
      eventKey,
    })),
    skipDuplicates: true,
  });
}

export async function requeueClosureUnavailableEmails(
  tx: Prisma.TransactionClient,
  eventKey: string,
  allAffectedBookingIds: readonly string[],
  newlyAffectedBookingIds: readonly string[],
  now: Date,
): Promise<void> {
  const orClauses: Prisma.EmailOutboxWhereInput[] = [];
  if (allAffectedBookingIds.length > 0) {
    orClauses.push({
      bookingId: { in: Array.from(new Set(allAffectedBookingIds)) },
      status: 'SKIPPED',
    });
  }
  if (newlyAffectedBookingIds.length > 0) {
    orClauses.push({
      bookingId: { in: Array.from(new Set(newlyAffectedBookingIds)) },
      status: { not: 'QUEUED' },
    });
  }
  if (orClauses.length === 0) {
    return;
  }

  await tx.emailOutbox.updateMany({
    where: {
      kind: 'BOOKING_ROOM_UNAVAILABLE',
      eventKey,
      OR: orClauses,
    },
    data: {
      status: 'QUEUED',
      attempts: 0,
      nextAttemptAt: now,
      lastError: null,
      sentAt: null,
    },
  });
}

/**
 * Queues an account-level email (such as EMAIL_VERIFICATION) inside the caller's transaction.
 */
export async function enqueueAccountEmail(
  tx: Prisma.TransactionClient,
  kind: EmailOutboxKind,
  userId: string,
): Promise<void> {
  await tx.emailOutbox.create({ data: { kind, userId } });
}

/**
 * Syncs BOOKING_REMINDER after a reschedule: marks SKIPPED when the new start falls inside the
 * reminder window (avoiding a duplicate email alongside BOOKING_RESCHEDULED), or removes the prior
 * row so a later scan enqueues a fresh reminder.
 */
export async function syncBookingReminderAfterReschedule(
  tx: Prisma.TransactionClient,
  bookingId: string,
  newStartTime: Date,
  evaluationTime: Date,
): Promise<void> {
  const leadMs = ENV.BOOKING_REMINDER_HOURS * 3_600_000;
  if (newStartTime.getTime() - evaluationTime.getTime() <= leadMs) {
    const skippedData = {
      status: 'SKIPPED' as const,
      attempts: 0,
      nextAttemptAt: evaluationTime,
      lastError: 'SHORT_NOTICE_RESCHEDULE',
      sentAt: null,
    };
    await tx.emailOutbox.upsert({
      where: {
        kind_bookingId_eventKey: {
          kind: 'BOOKING_REMINDER',
          bookingId,
          eventKey: '',
        },
      },
      create: {
        kind: 'BOOKING_REMINDER',
        bookingId,
        eventKey: '',
        ...skippedData,
      },
      update: skippedData,
    });
    return;
  }

  await tx.emailOutbox.deleteMany({
    where: { bookingId, kind: 'BOOKING_REMINDER' },
  });
}
