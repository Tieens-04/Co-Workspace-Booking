import {
  BookingStatus,
  EmailOutboxKind,
  EmailOutboxStatus,
  Prisma,
  PrismaClient,
  Role,
  RoomStatus,
} from '@prisma/client';
import prisma from '../utils/prisma.util.js';
import { AppError } from '../utils/error.util.js';
import { trackBackgroundTask } from '../utils/background-tasks.util.js';
import { ENV } from '../config/env.config.js';
import {
  loadOverlappingClosuresForConfirmed,
  resolveBookingRoomUnavailability,
  type ClosureOverlapCandidate,
} from '../repositories/booking.repository.js';
import {
  notificationService as defaultNotificationService,
  NotificationService,
} from './notification.service.js';
import {
  emailVerificationRepository,
  VERIFICATION_TOKEN_TTL_MINUTES,
} from '../repositories/email-verification.repository.js';
import {
  countBookingReschedules,
  countBookingSeriesReschedules,
} from '../repositories/audit.repository.js';

/** Attempts before a message is parked as FAILED; an admin can requeue it. */
export const EMAIL_MAX_ATTEMPTS = 5;
/** A claimed message is invisible to other workers for this long (covers SMTP timeouts). */
export const EMAIL_CLAIM_LEASE_MS = 2 * 60_000;
const BASE_BACKOFF_MS = 30_000;
const MAX_BACKOFF_MS = 60 * 60_000;
// ~20s/email is an estimate (5s connect + 5s greeting + 10s idle socketTimeout per command),
// sized below EMAIL_CLAIM_LEASE_MS (120s); if a slow batch still overruns the lease, finish()
// is claim-guarded so delivery degrades to at-least-once duplicates, never lost/clobbered state.
const BATCH_SIZE = 5;
/** Upper bound of reminders queued per pass; the next pass picks up the rest. */
const REMINDER_ENQUEUE_LIMIT = 200;

/** 30s, 60s, 120s, ... capped at 1h after the n-th failed attempt. */
export const emailRetryDelayMs = (attempts: number) =>
  Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * 2 ** Math.max(0, attempts - 1));

export interface ProcessResult {
  claimed: number;
  sent: number;
  retried: number;
  failed: number;
  skipped: number;
}

const outboxInclude = {
  booking: {
    select: {
      id: true,
      bookingCode: true,
      status: true,
      startTime: true,
      endTime: true,
      totalAmount: true,
      paymentStatus: true,
      paymentMethod: true,
      paidAt: true,
      cancellationReason: true,
      room: { select: { id: true, name: true, status: true } },
      user: { select: { email: true, fullName: true, deletedAt: true } },
    },
  },
  series: {
    select: {
      id: true,
      roomId: true,
      intervalWeeks: true,
      requestedOccurrences: true,
      anchorStartTime: true,
      anchorEndTime: true,
      room: { select: { id: true, name: true } },
      user: { select: { email: true, fullName: true, deletedAt: true } },
      bookings: {
        orderBy: [{ seriesIndex: 'asc' }, { startTime: 'asc' }],
        select: {
          id: true,
          bookingCode: true,
          seriesIndex: true,
          roomId: true,
          startTime: true,
          endTime: true,
          totalAmount: true,
          status: true,
          cancelledBy: true,
          cancelledAt: true,
          cancellationReason: true,
          room: { select: { id: true, name: true } },
        },
      },
    },
  },
  user: {
    select: {
      id: true,
      email: true,
      fullName: true,
      emailVerifiedAt: true,
      deletedAt: true,
      lockedAt: true,
    },
  },
} satisfies Prisma.EmailOutboxInclude;

type OutboxRecord = Prisma.EmailOutboxGetPayload<{ include: typeof outboxInclude }>;

export interface EmailOutboxFilter {
  page: number;
  limit: number;
  kind?: EmailOutboxKind;
  status?: EmailOutboxStatus;
  bookingId?: string;
}

function parseRoomStatusFromEventKey(eventKey: string): RoomStatus | null {
  if (!eventKey.startsWith('room_status:')) return null;
  const statusPart = eventKey.split(':')[1];
  if (statusPart === RoomStatus.MAINTENANCE || statusPart === RoomStatus.ARCHIVED) {
    return statusPart;
  }
  return null;
}

const toDto = (row: OutboxRecord) => ({
  id: row.id,
  kind: row.kind,
  bookingId: row.bookingId,
  seriesId: row.seriesId ?? null,
  bookingCode: row.booking?.bookingCode ?? null,
  status: row.status,
  attempts: row.attempts,
  lastError: row.lastError,
  nextAttemptAt: row.nextAttemptAt,
  sentAt: row.sentAt,
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
});
export type EmailOutboxDto = ReturnType<typeof toDto>;

/**
 * Delivers queued booking emails with bounded retries. Delivery is at-least-once: a worker that
 * dies after SMTP accepted a message but before recording SENT leaves the row to be retried once
 * its lease expires. Rows are claimed with SELECT ... FOR UPDATE SKIP LOCKED so concurrent
 * workers (or instances) never send the same claimed row twice.
 */
export class EmailOutboxService {
  private timer: ReturnType<typeof setInterval> | null = null;
  private inFlight: Promise<ProcessResult> | null = null;

  constructor(
    private readonly notification: NotificationService = defaultNotificationService,
    private readonly db: PrismaClient = prisma,
  ) {}

  /** Claims due rows and pushes their lease forward, so a crash leaves them retryable later. */
  private async claimDue(now: Date, limit: number, leaseUntil: Date): Promise<string[]> {
    return this.db.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM email_outbox
        WHERE status = 'QUEUED' AND next_attempt_at <= ${now}
        ORDER BY next_attempt_at ASC
        LIMIT ${limit}
        FOR UPDATE SKIP LOCKED`;
      const ids = rows.map((row) => row.id);
      if (ids.length > 0) {
        await tx.emailOutbox.updateMany({
          where: { id: { in: ids } },
          data: {
            attempts: { increment: 1 },
            nextAttemptAt: leaseUntil,
          },
        });
      }
      return ids;
    });
  }

  private async finish(
    claim: Pick<OutboxRecord, 'id' | 'attempts' | 'nextAttemptAt'>,
    data: Prisma.EmailOutboxUpdateManyMutationInput,
  ): Promise<void> {
    // Only finalize if the row still belongs to this claim; a reschedule upsert or a newer claim
    // after lease expiry is never overwritten.
    await this.db.emailOutbox.updateMany({
      where: {
        id: claim.id,
        status: 'QUEUED',
        attempts: claim.attempts,
        nextAttemptAt: claim.nextAttemptAt,
      },
      data,
    });
  }

  private async deliverVerification(
    userId: string,
    now: Date,
  ): Promise<
    { status: 'DELIVERED' } | { status: 'FAILED' } | { status: 'SKIPPED'; reason: string }
  > {
    const issueResult = await emailVerificationRepository.issueToken(userId, now);
    if (issueResult.status === 'ALREADY_VERIFIED') {
      return { status: 'SKIPPED', reason: 'ALREADY_VERIFIED' };
    }
    if (issueResult.status === 'ACCOUNT_DELETED') {
      return { status: 'SKIPPED', reason: 'ACCOUNT_DELETED' };
    }
    if (issueResult.status === 'ACCOUNT_LOCKED') {
      return { status: 'SKIPPED', reason: 'ACCOUNT_LOCKED' };
    }
    if (issueResult.status === 'USER_NOT_FOUND') {
      return { status: 'SKIPPED', reason: 'NO_RECIPIENT' };
    }

    const verifyUrl = `${ENV.CLIENT_URL.replace(/\/+$/, '')}/verify-email?token=${issueResult.token}`;
    const sent = await this.notification
      .sendEmailVerification({
        recipientEmail: issueResult.recipientEmail,
        customerName: issueResult.customerName,
        verifyUrl,
        expiresInMinutes: VERIFICATION_TOKEN_TTL_MINUTES,
        reference: issueResult.userId,
      })
      .catch(() => false);

    return sent ? { status: 'DELIVERED' } : { status: 'FAILED' };
  }

  private async deliverSeries(row: OutboxRecord, now: Date): Promise<boolean> {
    const { series } = row;
    if (!series || !series.user?.email) return false;
    const seriesId = row.seriesId ?? series.id;
    const sessions = series.bookings.map((b, index) => ({
      bookingId: b.id,
      bookingCode: b.bookingCode,
      seriesIndex: b.seriesIndex ?? index + 1,
      roomId: b.roomId,
      roomName: b.room.name,
      startTime: b.startTime,
      endTime: b.endTime,
      status: b.status,
      totalAmount: b.totalAmount.toFixed(2),
    }));
    const rescheduleCount = await countBookingSeriesReschedules(seriesId, this.db);
    const base = {
      seriesId,
      roomId: series.room.id,
      roomName: series.room.name,
      intervalWeeks: series.intervalWeeks,
      requestedOccurrences: series.requestedOccurrences,
      anchorStartTime: series.anchorStartTime,
      anchorEndTime: series.anchorEndTime,
      sessions,
      dtStamp: now,
      recipientEmail: series.user.email,
      customerName: series.user.fullName,
    };

    if (row.kind === 'BOOKING_SERIES_CONFIRMATION') {
      return this.notification.sendBookingSeriesConfirmation({
        ...base,
        sequence: rescheduleCount,
      });
    }

    if (row.kind === 'BOOKING_SERIES_CANCELLATION') {
      const allCancelled =
        sessions.length > 0 && sessions.every((s) => s.status === BookingStatus.CANCELLED);
      let cancelReason: string | null = null;
      if (seriesId && typeof this.db.auditEvent?.findFirst === 'function') {
        const latestAudit = await this.db.auditEvent.findFirst({
          where: {
            entityType: 'BOOKING_SERIES',
            entityId: seriesId,
            action: 'BOOKING_SERIES_CANCELLED_BY_ADMIN',
          },
          orderBy: { sequence: 'desc' },
          select: { actorRole: true, after: true },
        });
        if (
          latestAudit?.actorRole === Role.ADMIN &&
          latestAudit.after &&
          typeof latestAudit.after === 'object' &&
          !Array.isArray(latestAudit.after)
        ) {
          const after = latestAudit.after as Record<string, unknown>;
          const trimmedReason = typeof after.reason === 'string' ? after.reason.trim() : '';
          const auditedCodes = Array.isArray(after.cancelledBookingCodes)
            ? after.cancelledBookingCodes
            : [];
          if (
            trimmedReason.length > 0 &&
            auditedCodes.length > 0 &&
            auditedCodes.every((code): code is string => typeof code === 'string')
          ) {
            const byCode = new Map(series.bookings.map((b) => [b.bookingCode, b]));
            let batchMinCancelledAtMs = Infinity;
            const matchesAdminBatch = auditedCodes.every((code) => {
              const b = byCode.get(code);
              if (
                !b ||
                b.status !== BookingStatus.CANCELLED ||
                b.cancelledBy !== Role.ADMIN ||
                typeof b.cancellationReason !== 'string' ||
                b.cancellationReason.trim() !== trimmedReason ||
                !b.cancelledAt
              ) {
                return false;
              }
              batchMinCancelledAtMs = Math.min(batchMinCancelledAtMs, b.cancelledAt.getTime());
              return true;
            });
            if (matchesAdminBatch) {
              const hasLaterOrSimultaneousCustomerCancel = series.bookings.some(
                (b) =>
                  b.status === BookingStatus.CANCELLED &&
                  b.cancelledBy === Role.CUSTOMER &&
                  b.cancelledAt !== null &&
                  b.cancelledAt.getTime() >= batchMinCancelledAtMs,
              );
              if (!hasLaterOrSimultaneousCustomerCancel) {
                cancelReason = trimmedReason;
              }
            }
          }
        }
      }
      return this.notification.sendBookingSeriesCancellation({
        ...base,
        sequence: rescheduleCount + 1,
        allCancelled,
        reason: cancelReason,
      });
    }

    if (row.kind === 'BOOKING_SERIES_RESCHEDULED') {
      let reason: string | null = null;
      if (seriesId && typeof this.db.auditEvent?.findFirst === 'function') {
        const latestAudit = await this.db.auditEvent.findFirst({
          where: {
            entityType: 'BOOKING_SERIES',
            entityId: seriesId,
            action: 'BOOKING_SERIES_RESCHEDULED',
          },
          orderBy: { sequence: 'desc' },
          select: { actorRole: true, after: true },
        });
        if (
          latestAudit?.actorRole === 'ADMIN' &&
          latestAudit.after &&
          typeof latestAudit.after === 'object' &&
          !Array.isArray(latestAudit.after)
        ) {
          const after = latestAudit.after as Record<string, unknown>;
          const auditedSessions = Array.isArray(after.sessions)
            ? (after.sessions as Array<Record<string, unknown>>)
            : [];
          const byCode = new Map(series.bookings.map((b) => [b.bookingCode, b]));
          const matchesSnapshot =
            auditedSessions.length > 0 &&
            auditedSessions.every((s) => {
              const live =
                typeof s.bookingCode === 'string' ? byCode.get(s.bookingCode) : undefined;
              return (
                live &&
                s.roomId === live.roomId &&
                s.startTime === live.startTime.toISOString() &&
                s.endTime === live.endTime.toISOString()
              );
            });
          if (
            matchesSnapshot &&
            typeof after.reason === 'string' &&
            after.reason.trim().length > 0
          ) {
            reason = after.reason.trim();
          }
        }
      }
      return this.notification.sendBookingSeriesRescheduled({
        ...base,
        sequence: Math.max(1, rescheduleCount),
        ...(reason ? { reason } : {}),
      });
    }

    return false;
  }

  private async deliver(
    row: OutboxRecord,
    batchClosures: readonly ClosureOverlapCandidate[] = [],
    now: Date = new Date(),
  ): Promise<boolean> {
    if (
      row.kind === 'BOOKING_SERIES_CONFIRMATION' ||
      row.kind === 'BOOKING_SERIES_CANCELLATION' ||
      row.kind === 'BOOKING_SERIES_RESCHEDULED'
    ) {
      return this.deliverSeries(row, now);
    }
    const { booking } = row;
    if (!booking) return false;
    const bookingId = row.bookingId ?? booking.id;
    const base = {
      bookingId,
      dtStamp: now,
      recipientEmail: booking.user!.email,
      customerName: booking.user!.fullName,
      bookingCode: booking.bookingCode,
      roomName: booking.room.name,
      startTime: booking.startTime,
      endTime: booking.endTime,
    };
    switch (row.kind) {
      case 'BOOKING_CONFIRMATION': {
        const rescheduleCount = await countBookingReschedules(bookingId, this.db);
        return this.notification.sendBookingConfirmation({
          ...base,
          sequence: rescheduleCount,
          totalAmount: booking.totalAmount.toFixed(2),
        });
      }
      case 'BOOKING_REMINDER':
        return this.notification.sendBookingReminder({
          ...base,
          totalAmount: booking.totalAmount.toFixed(2),
          isPaid: booking.paymentStatus === 'PAID',
        });
      case 'BOOKING_RESCHEDULED': {
        let reason: string | null = null;
        if (bookingId && typeof this.db.auditEvent?.findFirst === 'function') {
          const latestAudit = await this.db.auditEvent.findFirst({
            where: {
              entityType: 'BOOKING',
              entityId: bookingId,
              action: 'BOOKING_RESCHEDULED',
            },
            orderBy: { sequence: 'desc' },
            select: { actorRole: true, after: true },
          });
          if (
            latestAudit?.actorRole === 'ADMIN' &&
            latestAudit.after &&
            typeof latestAudit.after === 'object' &&
            !Array.isArray(latestAudit.after)
          ) {
            const after = latestAudit.after as Record<string, unknown>;
            const matchesSnapshot =
              after.roomId === booking.room.id &&
              after.startTime === booking.startTime.toISOString() &&
              after.endTime === booking.endTime.toISOString();
            if (matchesSnapshot && typeof after.reason === 'string') {
              const rawReason = after.reason.trim();
              if (rawReason.length > 0) reason = rawReason;
            }
          }
        }
        const rescheduleCount = await countBookingReschedules(bookingId, this.db);
        return this.notification.sendBookingRescheduled({
          ...base,
          sequence: Math.max(1, rescheduleCount),
          totalAmount: booking.totalAmount.toFixed(2),
          ...(reason ? { reason } : {}),
        });
      }
      case 'BOOKING_CANCELLATION': {
        const rescheduleCount = await countBookingReschedules(bookingId, this.db);
        return this.notification.sendBookingCancellation({
          ...base,
          sequence: rescheduleCount + 1,
          reason: booking.cancellationReason,
        });
      }
      case 'PAYMENT_RECEIPT':
        return this.notification.sendPaymentReceipt({
          ...base,
          totalAmount: booking.totalAmount.toFixed(2),
          paymentMethod: booking.paymentMethod,
          paidAt: booking.paidAt,
        });
      case 'BOOKING_ROOM_UNAVAILABLE': {
        const isRoomStatusEvent = parseRoomStatusFromEventKey(row.eventKey) !== null;
        const preferredClosureId = row.eventKey.startsWith('closure:')
          ? row.eventKey.slice('closure:'.length)
          : undefined;
        const unavailability = resolveBookingRoomUnavailability(
          booking,
          isRoomStatusEvent ? [] : batchClosures,
          preferredClosureId,
          now,
        );
        return this.notification.sendBookingRoomUnavailable({
          ...base,
          totalAmount: booking.totalAmount.toFixed(2),
          isPaid: booking.paymentStatus === 'PAID',
          cause: unavailability.roomUnavailableCause ?? 'ROOM_MAINTENANCE',
          reason: unavailability.roomUnavailableReason ?? 'Phòng tạm thời không khả dụng',
        });
      }
      case 'EMAIL_VERIFICATION':
        throw new Error('EMAIL_VERIFICATION delivered via deliverVerification');
      default: {
        const _exhaustive: never = row.kind;
        throw new Error(`Unhandled outbox kind: ${_exhaustive}`);
      }
    }
  }

  /**
   * CWB-80: queues a reminder for every CONFIRMED customer booking that starts within the next
   * `leadHours`. The (kind, booking, eventKey) unique key + skipDuplicates makes reruns and concurrent
   * instances idempotent. Bookings made inside the window are skipped: their confirmation email
   * already arrived close to the start, so a second email would only be noise.
   */
  async enqueueDueReminders(
    now = new Date(),
    leadHours = ENV.BOOKING_REMINDER_HOURS,
  ): Promise<number> {
    if (!Number.isFinite(leadHours) || leadHours <= 0) return 0;
    const leadMs = leadHours * 3_600_000;
    const windowEnd = new Date(now.getTime() + leadMs);
    const leadMicros = BigInt(Math.round(leadMs * 1_000));
    // Lock matching bookings in bookings -> email_outbox order so concurrent far reschedules or
    // cancellations cannot commit between SELECT and createMany and leave an early/stale reminder.
    return this.db.$transaction(async (tx) => {
      const due = await tx.$queryRaw<{ id: string }[]>`
        SELECT b.id
        FROM bookings b
        WHERE b.status = 'CONFIRMED'
          AND b.user_id IS NOT NULL
          AND b.start_time > ${now}
          AND b.start_time <= ${windowEnd}
          AND TIMESTAMPDIFF(MICROSECOND, b.created_at, b.start_time) >= ${leadMicros}
          AND NOT EXISTS (
            SELECT 1
            FROM email_outbox eo
            WHERE eo.kind = 'BOOKING_REMINDER'
              AND eo.booking_id = b.id
          )
        ORDER BY b.start_time ASC, b.id ASC
        LIMIT ${REMINDER_ENQUEUE_LIMIT}
        FOR UPDATE OF b SKIP LOCKED`;
      if (due.length === 0) return 0;
      const created = await tx.emailOutbox.createMany({
        data: due.map((booking) => ({
          kind: 'BOOKING_REMINDER' as const,
          bookingId: booking.id,
          eventKey: '',
        })),
        skipDuplicates: true,
      });
      return created.count;
    });
  }

  async processDue(now = new Date(), limit = BATCH_SIZE): Promise<ProcessResult> {
    const result: ProcessResult = { claimed: 0, sent: 0, retried: 0, failed: 0, skipped: 0 };
    const leaseUntil = new Date(now.getTime() + EMAIL_CLAIM_LEASE_MS);
    const ids = await this.claimDue(now, limit, leaseUntil);
    result.claimed = ids.length;
    if (ids.length === 0) return result;

    const rows = await this.db.emailOutbox.findMany({
      where: { id: { in: ids }, status: 'QUEUED', nextAttemptAt: leaseUntil },
      include: outboxInclude,
    });
    const availabilityBookings = rows
      .filter(
        (row) =>
          row.booking &&
          row.booking.status === BookingStatus.CONFIRMED &&
          (row.kind === 'BOOKING_REMINDER' || row.kind === 'BOOKING_ROOM_UNAVAILABLE'),
      )
      .map((row) => row.booking!);
    const batchClosures = await loadOverlappingClosuresForConfirmed(
      this.db,
      availabilityBookings,
      now,
    );

    for (const initialRow of rows) {
      // Re-verify claim ownership right before evaluating/sending so a concurrent reschedule
      // committing earlier in this batch suppresses stale reminder/schedule emails before SMTP.
      const row =
        typeof this.db.emailOutbox?.findFirst === 'function'
          ? await this.db.emailOutbox.findFirst({
              where: {
                id: initialRow.id,
                status: 'QUEUED',
                attempts: initialRow.attempts,
                nextAttemptAt: initialRow.nextAttemptAt,
              },
              include: outboxInclude,
            })
          : initialRow;
      if (!row) {
        continue;
      }

      let skipReason: string | null = null;
      if (row.kind === 'EMAIL_VERIFICATION') {
        if (!row.user?.email) skipReason = 'NO_RECIPIENT';
        // CWB-88, CWB-112: checked on every attempt, so an admin requeue never mails a deleted or locked account.
        else if (row.user.deletedAt) skipReason = 'ACCOUNT_DELETED';
        else if (row.user.lockedAt) skipReason = 'ACCOUNT_LOCKED';
        else if (row.user.emailVerifiedAt) skipReason = 'ALREADY_VERIFIED';
        else if (!this.notification.canDeliver()) skipReason = 'SMTP_DISABLED';
      } else if (
        row.kind === 'BOOKING_SERIES_CONFIRMATION' ||
        row.kind === 'BOOKING_SERIES_CANCELLATION' ||
        row.kind === 'BOOKING_SERIES_RESCHEDULED'
      ) {
        if (!row.series?.user?.email) skipReason = 'NO_RECIPIENT';
        else if (row.series.user.deletedAt) skipReason = 'ACCOUNT_DELETED';
        else if (
          (row.kind === 'BOOKING_SERIES_CONFIRMATION' ||
            row.kind === 'BOOKING_SERIES_RESCHEDULED') &&
          row.series.bookings.every((b) => b.status === BookingStatus.CANCELLED)
        ) {
          skipReason = 'BOOKING_CANCELLED';
        } else if (!this.notification.canDeliver()) {
          skipReason = 'SMTP_DISABLED';
        }
      } else {
        if (!row.booking?.user?.email) skipReason = 'NO_RECIPIENT';
        else if (row.booking.user.deletedAt) skipReason = 'ACCOUNT_DELETED';
        else if (
          (row.kind === 'BOOKING_CONFIRMATION' || row.kind === 'BOOKING_RESCHEDULED') &&
          row.booking.status === BookingStatus.CANCELLED
        ) {
          skipReason = 'BOOKING_CANCELLED';
        } else if (row.kind === 'BOOKING_REMINDER') {
          // Checked on every attempt, including admin retries: a reminder only goes out for a
          // booking that is still CONFIRMED, has not started yet, and whose room is available.
          if (row.booking.status === BookingStatus.CANCELLED) skipReason = 'BOOKING_CANCELLED';
          else if (row.booking.status !== BookingStatus.CONFIRMED)
            skipReason = 'BOOKING_NOT_ACTIVE';
          else if (row.booking.startTime.getTime() <= now.getTime())
            skipReason = 'REMINDER_EXPIRED';
          else if (
            resolveBookingRoomUnavailability(row.booking, batchClosures, undefined, now)
              .roomUnavailable
          )
            skipReason = 'ROOM_UNAVAILABLE';
        } else if (row.kind === 'PAYMENT_RECEIPT' && row.booking.paymentStatus !== 'PAID') {
          // CWB-89: never send a receipt for a booking that is not (or no longer) paid.
          skipReason = 'BOOKING_NOT_PAID';
        } else if (row.kind === 'BOOKING_ROOM_UNAVAILABLE') {
          const targetRoomStatus = parseRoomStatusFromEventKey(row.eventKey);
          if (row.booking.status === BookingStatus.CANCELLED) skipReason = 'BOOKING_CANCELLED';
          else if (
            row.booking.status !== BookingStatus.CONFIRMED ||
            row.booking.endTime.getTime() <= now.getTime()
          )
            skipReason = 'BOOKING_NOT_ACTIVE';
          else if (row.eventKey.startsWith('closure:')) {
            const closureId = row.eventKey.slice('closure:'.length);
            const stillOverlapsTargetClosure = batchClosures.some(
              (c) =>
                c.id === closureId &&
                (c.roomId === null || c.roomId === row.booking!.room.id) &&
                c.startTime < row.booking!.endTime &&
                c.endTime > row.booking!.startTime,
            );
            if (!stillOverlapsTargetClosure) {
              skipReason = 'BOOKING_NOT_AFFECTED';
            }
          } else if (targetRoomStatus !== null) {
            if (row.booking.room.status !== targetRoomStatus) {
              skipReason = 'BOOKING_NOT_AFFECTED';
            }
          } else if (
            !resolveBookingRoomUnavailability(row.booking, batchClosures, undefined, now)
              .roomUnavailable
          ) {
            skipReason = 'BOOKING_NOT_AFFECTED';
          }
        }

        if (!skipReason && !this.notification.canDeliver()) {
          skipReason = 'SMTP_DISABLED';
        }
      }

      if (skipReason) {
        await this.finish(row, { status: 'SKIPPED', lastError: skipReason });
        result.skipped++;
        continue;
      }

      let delivered = false;
      if (row.kind === 'EMAIL_VERIFICATION') {
        const deliverResult = await this.deliverVerification(row.userId!, now);
        if (deliverResult.status === 'SKIPPED') {
          await this.finish(row, { status: 'SKIPPED', lastError: deliverResult.reason });
          result.skipped++;
          continue;
        }
        delivered = deliverResult.status === 'DELIVERED';
      } else {
        // NotificationService logs a sanitized failure code (never the address or credentials).
        delivered = await this.deliver(row, batchClosures, now).catch(() => false);
      }

      if (delivered) {
        await this.finish(row, { status: 'SENT', sentAt: new Date(), lastError: null });
        result.sent++;
      } else if (row.attempts >= EMAIL_MAX_ATTEMPTS) {
        await this.finish(row, { status: 'FAILED', lastError: 'SMTP_ERROR' });
        result.failed++;
      } else {
        await this.finish(row, {
          lastError: 'SMTP_ERROR',
          nextAttemptAt: new Date(now.getTime() + emailRetryDelayMs(row.attempts)),
        });
        result.retried++;
      }
    }
    return result;
  }

  /** Runs one pass soon after a commit; no-op unless the worker was started (tests drive it). */
  kick(): void {
    if (!this.timer) return;
    this.tick();
  }

  private tick(): void {
    if (this.inFlight) return;
    const run = this.enqueueDueReminders()
      .catch((err: unknown) => {
        // A failed reminder scan must not stop delivery of already queued emails.
        const code = err instanceof Prisma.PrismaClientKnownRequestError ? err.code : 'UNKNOWN';
        console.error(`[EmailOutbox] reminder scan failed; code=${code}`);
      })
      .then(() => this.processDue())
      .catch((err: unknown) => {
        const code = err instanceof Prisma.PrismaClientKnownRequestError ? err.code : 'UNKNOWN';
        console.error(`[EmailOutbox] processing pass failed; code=${code}`);
        return null;
      })
      .finally(() => {
        this.inFlight = null;
      });
    this.inFlight = run as Promise<ProcessResult>;
    // Graceful shutdown waits for an in-flight pass instead of cutting an SMTP send short.
    trackBackgroundTask(run);
  }

  start(intervalMs: number): void {
    if (this.timer) return;
    this.timer = setInterval(() => this.tick(), intervalMs);
    this.timer.unref?.();
    this.tick();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  async list(filter: EmailOutboxFilter) {
    const where: Prisma.EmailOutboxWhereInput = {
      ...(filter.kind ? { kind: filter.kind } : {}),
      ...(filter.status ? { status: filter.status } : {}),
      ...(filter.bookingId ? { bookingId: filter.bookingId } : {}),
    };
    const [total, rows] = await this.db.$transaction([
      this.db.emailOutbox.count({ where }),
      this.db.emailOutbox.findMany({
        where,
        include: outboxInclude,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (filter.page - 1) * filter.limit,
        take: filter.limit,
      }),
    ]);
    return {
      items: rows.map(toDto),
      pagination: {
        page: filter.page,
        limit: filter.limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / filter.limit),
      },
    };
  }

  /** Requeues a FAILED or SKIPPED message with a fresh attempt budget. */
  async retry(id: string, now = new Date()): Promise<EmailOutboxDto> {
    const updated = await this.db.emailOutbox.updateMany({
      where: {
        id,
        OR: [
          { status: 'FAILED' },
          {
            status: 'SKIPPED',
            OR: [{ lastError: null }, { lastError: { not: 'SHORT_NOTICE_RESCHEDULE' } }],
          },
        ],
      },
      data: { status: 'QUEUED', attempts: 0, nextAttemptAt: now, lastError: null },
    });
    const row = await this.db.emailOutbox.findUnique({ where: { id }, include: outboxInclude });
    if (!row) throw new AppError('EMAIL_NOT_FOUND', 'Không tìm thấy email trong hàng đợi', 404);
    if (updated.count === 0) {
      throw new AppError(
        'EMAIL_NOT_RETRYABLE',
        row.status === 'SKIPPED' && row.lastError === 'SHORT_NOTICE_RESCHEDULE'
          ? 'Không thể gửi lại nhắc lịch đã bỏ qua do đổi lịch sát giờ'
          : 'Chỉ có thể gửi lại email ở trạng thái FAILED hoặc SKIPPED',
        409,
      );
    }
    this.kick();
    return toDto(row);
  }
}

export const emailOutboxService = new EmailOutboxService();
