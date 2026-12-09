import { BookingStatus, PaymentStatus, Prisma, Role } from '@prisma/client';
import prisma from '../utils/prisma.util.js';
import { ENV } from '../config/env.config.js';
import { AppError } from '../utils/error.util.js';
import {
  MAX_CODE_RETRIES,
  classifyP2002,
  generateUniqueSeriesCodes,
} from '../utils/booking-code-retry.util.js';
import type { PreviewBookingSeriesInput } from '../validators/booking.validator.js';
import {
  CANCELLATION_MIN_LEAD_MINUTES,
  RESCHEDULE_MIN_LEAD_MINUTES,
  bookingHorizonError,
  calculateBookingTotal,
  getBookingHorizonEnd,
  validateBookingTime,
} from '../utils/booking-time.util.js';
import {
  SeriesConflictMode,
  SeriesIntervalWeeks,
  SeriesOccurrenceStatus,
  generateSeriesOccurrences,
  shiftBookingOccurrence,
} from '../utils/booking-series.util.js';
import { BookingIdempotency, idempotencyKeyReused } from '../utils/idempotency.util.js';
import { formatDecimalAmount } from '../utils/money.util.js';
import { lockRoomRow, type LockedRoomRecord } from './room.repository.js';
import { AuditActor, recordAuditEvent } from './audit.repository.js';
import {
  enqueueBookingSeriesEmail,
  syncBookingReminderAfterReschedule,
} from './email-outbox.repository.js';
import {
  BLOCKING_BOOKING_STATUSES,
  BookingSeriesDetailDto,
  BookingSeriesPreviewResponseDto,
  BookingSeriesSummaryDto,
  CancelBookingSeriesResponseDto,
  RescheduleBookingSeriesResponseDto,
  SeriesOccurrencePreviewDto,
  SeriesSkippedBookingDto,
} from '../types/booking.type.js';
import {
  AdminBookingCustomerDto,
  AdminBookingSeriesDetailDto,
  AdminCancelBookingSeriesResponseDto,
  AdminRescheduleBookingSeriesRepoInput,
  AdminRescheduleBookingSeriesResponseDto,
} from '../types/admin-booking.type.js';
import {
  BookingIdentity,
  CustomerLockMode,
  adminBookingReadSelect,
  assertActiveSeriesCapacity,
  assertRoomBookable,
  assertValidBookingIdentity,
  bookingReadSelect,
  bookingRepository,
  cancelPendingPaymentIntents,
  loadOverlappingClosuresForConfirmed,
  lockBookableCustomer,
  mapAdminBookingRecordToDto,
  mapBookingRecordToDto,
  type ClosureOverlapCandidate,
} from './booking.repository.js';

type CreateBookingSeriesRepoInput = {
  roomId: string;
  startTime: string;
  endTime: string;
  intervalWeeks: SeriesIntervalWeeks;
  occurrences: number;
  conflictMode: SeriesConflictMode;
  note?: string | null;
  auditActor?: AuditActor;
  idempotency?: BookingIdempotency;
  clock?: (() => Date) | Date;
} & BookingIdentity;

interface RescheduleBookingSeriesRepoInput {
  dayOffset: number;
  startTimeOfDay: string;
  endTimeOfDay: string;
  roomId?: string;
  note?: string | null;
}

interface SeriesConflictDetail {
  seriesIndex: number;
  bookingId?: string;
  bookingCode?: string;
  startTime: string;
  endTime: string;
  status: Exclude<SeriesOccurrenceStatus, 'AVAILABLE'>;
  reason: string;
}

const seriesBookingCustomerSelect = bookingReadSelect;
const seriesBookingAdminSelect = adminBookingReadSelect;

const seriesCustomerInclude = {
  room: { select: { id: true, name: true } },
  bookings: {
    orderBy: [{ seriesIndex: 'asc' }, { startTime: 'asc' }],
    select: seriesBookingCustomerSelect,
  },
} satisfies Prisma.BookingSeriesInclude;

const seriesAdminInclude = {
  room: { select: { id: true, name: true } },
  user: { select: { id: true, email: true, fullName: true, phoneNumber: true } },
  bookings: {
    orderBy: [{ seriesIndex: 'asc' }, { startTime: 'asc' }],
    select: seriesBookingAdminSelect,
  },
} satisfies Prisma.BookingSeriesInclude;

type SeriesCustomerRecord = Prisma.BookingSeriesGetPayload<{
  include: typeof seriesCustomerInclude;
}>;

type SeriesAdminRecord = Prisma.BookingSeriesGetPayload<{
  include: typeof seriesAdminInclude;
}>;

function summarizeSeriesBookings(
  bookings: ReadonlyArray<{
    status: BookingStatus;
    paymentStatus: PaymentStatus;
    totalAmount: Prisma.Decimal | string | number;
  }>,
): BookingSeriesSummaryDto {
  let confirmedCount = 0;
  let cancelledCount = 0;
  let completedCount = 0;
  let noShowCount = 0;
  let paidCount = 0;
  let unpaidCount = 0;
  let totalAmount = new Prisma.Decimal(0);

  for (const b of bookings) {
    if (b.status === BookingStatus.CONFIRMED) confirmedCount += 1;
    else if (b.status === BookingStatus.CANCELLED) cancelledCount += 1;
    else if (b.status === BookingStatus.COMPLETED) completedCount += 1;
    else if (b.status === BookingStatus.NO_SHOW) noShowCount += 1;

    if (b.paymentStatus === PaymentStatus.PAID) paidCount += 1;
    else if (b.paymentStatus === PaymentStatus.UNPAID) unpaidCount += 1;

    if (b.status !== BookingStatus.CANCELLED) {
      totalAmount = totalAmount.add(new Prisma.Decimal(b.totalAmount));
    }
  }

  return {
    totalCreated: bookings.length,
    confirmedCount,
    cancelledCount,
    completedCount,
    noShowCount,
    paidCount,
    unpaidCount,
    totalAmount: totalAmount.toFixed(2),
  };
}

function mapSeriesToCustomerDto(
  record: SeriesCustomerRecord,
  closures: readonly ClosureOverlapCandidate[],
  now: Date,
): BookingSeriesDetailDto {
  return {
    id: record.id,
    room: record.room,
    intervalWeeks: record.intervalWeeks,
    requestedOccurrences: record.requestedOccurrences,
    anchorStartTime: record.anchorStartTime,
    anchorEndTime: record.anchorEndTime,
    createdAt: record.createdAt,
    bookings: record.bookings.map((b) => mapBookingRecordToDto(b, closures, now)),
    summary: summarizeSeriesBookings(record.bookings),
  };
}

function mapSeriesToAdminDto(
  record: SeriesAdminRecord,
  closures: readonly ClosureOverlapCandidate[],
  now: Date,
): AdminBookingSeriesDetailDto {
  const customer: AdminBookingCustomerDto = record.user
    ? {
        kind: 'USER',
        name: record.user.fullName,
        phone: record.user.phoneNumber,
        email: record.user.email,
        id: record.user.id,
      }
    : {
        kind: 'GUEST',
        name: record.guestName ?? '',
        phone: record.guestPhone,
      };

  return {
    id: record.id,
    room: record.room,
    intervalWeeks: record.intervalWeeks,
    requestedOccurrences: record.requestedOccurrences,
    anchorStartTime: record.anchorStartTime,
    anchorEndTime: record.anchorEndTime,
    createdAt: record.createdAt,
    customer,
    bookings: record.bookings.map((b) => mapAdminBookingRecordToDto(b, closures, now)),
    summary: summarizeSeriesBookings(record.bookings),
  };
}

function classifyOccurrence(
  occ: { seriesIndex: number; startDate: Date; endDate: Date },
  horizonEnd: Date,
  maxAdvanceDays: number,
  closures: ReadonlyArray<{ startTime: Date; endTime: Date; reason: string }>,
  blockingBookings: ReadonlyArray<{ startTime: Date; endTime: Date }>,
  sessionAmount: Prisma.Decimal,
): SeriesOccurrencePreviewDto {
  if (occ.startDate.getTime() > horizonEnd.getTime()) {
    return {
      seriesIndex: occ.seriesIndex,
      startTime: occ.startDate,
      endTime: occ.endDate,
      status: 'OUT_OF_HORIZON',
      reason: `Vượt quá giới hạn đặt trước ${maxAdvanceDays} ngày`,
      estimatedAmount: null,
    };
  }

  const hitClosure = closures.find((c) => c.startTime < occ.endDate && c.endTime > occ.startDate);
  if (hitClosure) {
    return {
      seriesIndex: occ.seriesIndex,
      startTime: occ.startDate,
      endTime: occ.endDate,
      status: 'ROOM_CLOSED',
      reason: hitClosure.reason?.trim()
        ? `Phòng hoặc cơ sở đóng cửa: ${hitClosure.reason}`
        : 'Khung giờ đóng cửa',
      estimatedAmount: null,
    };
  }

  const hitBooking = blockingBookings.find(
    (b) => b.startTime < occ.endDate && b.endTime > occ.startDate,
  );
  if (hitBooking) {
    return {
      seriesIndex: occ.seriesIndex,
      startTime: occ.startDate,
      endTime: occ.endDate,
      status: 'BOOKING_CONFLICT',
      reason: 'Khung giờ này đã có người đặt',
      estimatedAmount: null,
    };
  }

  return {
    seriesIndex: occ.seriesIndex,
    startTime: occ.startDate,
    endTime: occ.endDate,
    status: 'AVAILABLE',
    reason: null,
    estimatedAmount: sessionAmount.toFixed(2),
  };
}

async function lockRoomsOrdered(
  tx: Prisma.TransactionClient,
  roomIds: readonly string[],
): Promise<Map<string, LockedRoomRecord>> {
  const uniqueSorted = Array.from(new Set(roomIds)).sort();
  const locked = new Map<string, LockedRoomRecord>();
  for (const roomId of uniqueSorted) {
    locked.set(roomId, await lockRoomRow(tx, roomId));
  }
  return locked;
}

function resolveClock(clock?: (() => Date) | Date): Date {
  return typeof clock === 'function' ? clock() : (clock ?? new Date());
}

function toSkipped(
  b: {
    id: string;
    booking_code: string;
    series_index: number | null;
    start_time: Date | string;
    end_time: Date | string;
    status: BookingStatus;
    payment_status: PaymentStatus;
  },
  reason: string,
): SeriesSkippedBookingDto {
  return {
    bookingId: b.id,
    bookingCode: b.booking_code,
    seriesIndex: b.series_index,
    startTime: new Date(b.start_time),
    endTime: new Date(b.end_time),
    status: b.status,
    paymentStatus: b.payment_status,
    reason,
  };
}

function formatSkippedReason(status: BookingStatus, defaultReason: string): string {
  if (status === BookingStatus.CANCELLED) return 'Buổi đã được hủy trước đó';
  if (status === BookingStatus.COMPLETED) return 'Buổi đã hoàn tất';
  if (status === BookingStatus.NO_SHOW) return 'Buổi đã đánh dấu không đến';
  return defaultReason;
}

export class BookingSeriesRepository {
  async previewSeries(
    input: PreviewBookingSeriesInput,
    now: Date,
  ): Promise<BookingSeriesPreviewResponseDto> {
    const anchorStart = new Date(input.startTime);
    const anchorEnd = new Date(input.endTime);
    validateBookingTime(anchorStart, anchorEnd, now, ENV.BOOKING_MAX_ADVANCE_DAYS);

    const room = await prisma.room.findUnique({
      where: { id: input.roomId },
      select: { id: true, name: true, status: true, pricePerHour: true },
    });
    if (!room) {
      throw new AppError('ROOM_NOT_FOUND', 'Không tìm thấy phòng', 404);
    }
    assertRoomBookable(room);

    const durationMinutes = (anchorEnd.getTime() - anchorStart.getTime()) / (60 * 1000);
    const sessionAmount = calculateBookingTotal(room.pricePerHour, durationMinutes);
    const generated = generateSeriesOccurrences(
      anchorStart,
      anchorEnd,
      input.intervalWeeks,
      input.occurrences,
    );
    const firstStart = generated[0].startDate;
    const lastEnd = generated[generated.length - 1].endDate;
    const horizonEnd = getBookingHorizonEnd(now, ENV.BOOKING_MAX_ADVANCE_DAYS);

    const [closures, blockingBookings] = await Promise.all([
      prisma.closure.findMany({
        where: {
          OR: [{ roomId: null }, { roomId: input.roomId }],
          startTime: { lt: lastEnd },
          endTime: { gt: firstStart },
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: { startTime: true, endTime: true, reason: true },
      }),
      prisma.booking.findMany({
        where: {
          roomId: input.roomId,
          status: { in: [...BLOCKING_BOOKING_STATUSES] },
          startTime: { lt: lastEnd },
          endTime: { gt: firstStart },
        },
        select: { startTime: true, endTime: true },
      }),
    ]);

    const occurrences = generated.map((occ) =>
      classifyOccurrence(
        occ,
        horizonEnd,
        ENV.BOOKING_MAX_ADVANCE_DAYS,
        closures,
        blockingBookings,
        sessionAmount,
      ),
    );

    const availableCount = occurrences.filter((o) => o.status === 'AVAILABLE').length;
    const outOfHorizonCount = occurrences.filter((o) => o.status === 'OUT_OF_HORIZON').length;
    const conflictCount = occurrences.filter(
      (o) => o.status === 'BOOKING_CONFLICT' || o.status === 'ROOM_CLOSED',
    ).length;

    return {
      room: {
        id: room.id,
        name: room.name,
        pricePerHour: room.pricePerHour.toFixed(2),
      },
      intervalWeeks: input.intervalWeeks,
      requestedOccurrences: input.occurrences,
      maxAdvanceDays: ENV.BOOKING_MAX_ADVANCE_DAYS,
      hasOutOfHorizon: outOfHorizonCount > 0,
      occurrences,
      summary: {
        totalRequested: input.occurrences,
        availableCount,
        conflictCount,
        outOfHorizonCount,
        canCreateAllOrNothing: conflictCount === 0 && outOfHorizonCount === 0,
        canCreateSkipConflicts: outOfHorizonCount === 0 && availableCount >= 2,
        estimatedTotalAmount: sessionAmount.times(availableCount).toFixed(2),
      },
    };
  }

  private async executeCreateSeries<T>(
    data: CreateBookingSeriesRepoInput,
    options: {
      customerLockMode: CustomerLockMode;
      onReplay: (tx: Prisma.TransactionClient, seriesId: string, replayNow: Date) => Promise<T>;
      onCreated: (tx: Prisma.TransactionClient, seriesId: string, txNow: Date) => Promise<T>;
    },
  ): Promise<T> {
    assertValidBookingIdentity(data);
    const anchorStart = new Date(data.startTime);
    const anchorEnd = new Date(data.endTime);
    if (!data.idempotency) {
      validateBookingTime(
        anchorStart,
        anchorEnd,
        resolveClock(data.clock),
        ENV.BOOKING_MAX_ADVANCE_DAYS,
      );
    }

    const generatedBase = generateSeriesOccurrences(
      anchorStart,
      anchorEnd,
      data.intervalWeeks,
      data.occurrences,
    );

    for (let attempt = 0; attempt < MAX_CODE_RETRIES; attempt += 1) {
      const candidateCodes = generateUniqueSeriesCodes(generatedBase);
      try {
        return await prisma.$transaction(async (tx) => {
          // Lock order: users -> rooms -> booking_series/bookings. Read idempotency without FOR UPDATE after room lock to prevent InnoDB gap-lock deadlocks.
          if (data.userId) {
            await lockBookableCustomer(tx, data.userId, options.customerLockMode);
          }

          const lockedRoom = await lockRoomRow(tx, data.roomId);
          const txNow = resolveClock(data.clock);

          if (data.idempotency) {
            const previous = await tx.bookingSeries.findUnique({
              where: {
                idempotencyScope_idempotencyKey: {
                  idempotencyScope: data.idempotency.scope,
                  idempotencyKey: data.idempotency.key,
                },
              },
              select: { id: true, idempotencyHash: true },
            });
            if (previous) {
              if (previous.idempotencyHash !== data.idempotency.hash) {
                throw idempotencyKeyReused();
              }
              return options.onReplay(tx, previous.id, txNow);
            }
          }

          assertRoomBookable(lockedRoom);

          validateBookingTime(anchorStart, anchorEnd, txNow, ENV.BOOKING_MAX_ADVANCE_DAYS);
          const horizonEnd = getBookingHorizonEnd(txNow, ENV.BOOKING_MAX_ADVANCE_DAYS);

          for (const occ of generatedBase) {
            if (occ.startDate.getTime() > horizonEnd.getTime()) {
              throw bookingHorizonError(ENV.BOOKING_MAX_ADVANCE_DAYS);
            }
          }

          if (data.userId) {
            await assertActiveSeriesCapacity(
              tx,
              data.userId,
              txNow,
              ENV.BOOKING_MAX_ACTIVE_PER_CUSTOMER,
              ENV.BOOKING_MAX_ACTIVE_SERIES_PER_CUSTOMER,
            );
          }

          const firstStart = generatedBase[0].startDate;
          const lastEnd = generatedBase[generatedBase.length - 1].endDate;
          const [closures, blockingBookings] = await Promise.all([
            tx.closure.findMany({
              where: {
                OR: [{ roomId: null }, { roomId: data.roomId }],
                startTime: { lt: lastEnd },
                endTime: { gt: firstStart },
              },
              orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
              select: { startTime: true, endTime: true, reason: true },
            }),
            tx.booking.findMany({
              where: {
                roomId: data.roomId,
                status: { in: [...BLOCKING_BOOKING_STATUSES] },
                startTime: { lt: lastEnd },
                endTime: { gt: firstStart },
              },
              select: { startTime: true, endTime: true },
            }),
          ]);

          const durationMinutes = (anchorEnd.getTime() - anchorStart.getTime()) / (60 * 1000);
          const sessionAmount = calculateBookingTotal(lockedRoom.pricePerHour, durationMinutes);

          const classified = generatedBase.map((occ) =>
            classifyOccurrence(
              occ,
              horizonEnd,
              ENV.BOOKING_MAX_ADVANCE_DAYS,
              closures,
              blockingBookings,
              sessionAmount,
            ),
          );

          const conflicts: SeriesConflictDetail[] = [];
          const selected: Array<{
            seriesIndex: number;
            startDate: Date;
            endDate: Date;
            code: string;
          }> = [];

          classified.forEach((item, idx) => {
            if (item.status === 'AVAILABLE') {
              selected.push({
                seriesIndex: item.seriesIndex,
                startDate: generatedBase[idx].startDate,
                endDate: generatedBase[idx].endDate,
                code: candidateCodes[idx],
              });
            } else {
              conflicts.push({
                seriesIndex: item.seriesIndex,
                startTime: item.startTime.toISOString(),
                endTime: item.endTime.toISOString(),
                status: item.status,
                reason: item.reason ?? 'Xung đột lịch',
              });
            }
          });

          if (data.conflictMode === 'ALL_OR_NOTHING' && conflicts.length > 0) {
            throw new AppError(
              'SERIES_CONFLICT',
              'Một hoặc nhiều buổi trong chuỗi bị trùng lịch hoặc rơi vào khung đóng cửa',
              409,
              {
                conflicts,
                availableCount: selected.length,
                requestedOccurrences: data.occurrences,
              },
            );
          }

          if (selected.length < 2) {
            throw new AppError(
              'SERIES_INSUFFICIENT_OCCURRENCES',
              'Chuỗi đặt lịch cần tối thiểu 2 buổi hợp lệ để tạo (sau khi bỏ qua các buổi xung đột)',
              409,
              {
                conflicts,
                availableCount: selected.length,
                requestedOccurrences: data.occurrences,
              },
            );
          }

          const createdSeries = await tx.bookingSeries.create({
            data: {
              userId: data.userId ?? null,
              guestName: data.userId ? null : data.guestName,
              guestPhone: data.userId ? null : data.guestPhone,
              roomId: data.roomId,
              intervalWeeks: data.intervalWeeks,
              requestedOccurrences: data.occurrences,
              anchorStartTime: anchorStart,
              anchorEndTime: anchorEnd,
              idempotencyScope: data.idempotency?.scope ?? null,
              idempotencyKey: data.idempotency?.key ?? null,
              idempotencyHash: data.idempotency?.hash ?? null,
            },
            select: { id: true },
          });

          const createdBookingIds: string[] = [];
          const createdBookingCodes: string[] = [];
          for (const occ of selected) {
            const b = await tx.booking.create({
              data: {
                bookingCode: occ.code,
                userId: data.userId ?? null,
                guestName: data.userId ? null : data.guestName,
                guestPhone: data.userId ? null : data.guestPhone,
                roomId: data.roomId,
                seriesId: createdSeries.id,
                seriesIndex: occ.seriesIndex,
                startTime: occ.startDate,
                endTime: occ.endDate,
                totalAmount: sessionAmount,
                note: data.note ?? null,
                status: BookingStatus.CONFIRMED,
                paymentStatus: PaymentStatus.UNPAID,
                paymentMethod: null,
              },
              select: { id: true, bookingCode: true },
            });
            createdBookingIds.push(b.id);
            createdBookingCodes.push(b.bookingCode);
          }

          if (data.auditActor) {
            await recordAuditEvent(tx, {
              actor: data.auditActor,
              action: data.userId
                ? 'BOOKING_SERIES_CREATED_BY_ADMIN'
                : 'BOOKING_SERIES_GUEST_CREATED',
              entityType: 'BOOKING_SERIES',
              entityId: createdSeries.id,
              before: null,
              after: {
                ...(data.userId ? { customerId: data.userId } : {}),
                roomId: data.roomId,
                intervalWeeks: data.intervalWeeks,
                requestedOccurrences: data.occurrences,
                createdCount: createdBookingIds.length,
                bookingCodes: createdBookingCodes,
                conflictMode: data.conflictMode,
              },
            });
          }

          if (data.userId) {
            await enqueueBookingSeriesEmail(
              tx,
              'BOOKING_SERIES_CONFIRMATION',
              createdSeries.id,
              txNow,
            );
          }

          return options.onCreated(tx, createdSeries.id, txNow);
        });
      } catch (err) {
        const p2002 = classifyP2002(err);
        if (data.idempotency && p2002.isIdempotency) {
          // Concurrent retry raced into the unique idempotency constraint; loop once to replay or reject hash mismatch.
          continue;
        }
        if (p2002.isBookingCode) {
          continue;
        }
        throw err;
      }
    }

    throw new AppError(
      'BOOKING_CODE_CONFLICT',
      'Không thể tạo mã đặt phòng duy nhất cho chuỗi, vui lòng thử lại',
      409,
    );
  }

  async createSeriesForUser(
    data: CreateBookingSeriesRepoInput,
  ): Promise<BookingSeriesDetailDto & { idempotentReplay?: boolean }> {
    return this.executeCreateSeries(data, {
      customerLockMode: 'SELF',
      onReplay: async (tx, seriesId, replayNow) => {
        const record = await tx.bookingSeries.findUniqueOrThrow({
          where: { id: seriesId },
          include: seriesCustomerInclude,
        });
        const closures = await loadOverlappingClosuresForConfirmed(tx, record.bookings, replayNow);
        return { ...mapSeriesToCustomerDto(record, closures, replayNow), idempotentReplay: true };
      },
      onCreated: async (tx, seriesId, txNow) => {
        const record = await tx.bookingSeries.findUniqueOrThrow({
          where: { id: seriesId },
          include: seriesCustomerInclude,
        });
        return mapSeriesToCustomerDto(record, [], txNow);
      },
    });
  }

  async createSeriesForAdmin(
    data: CreateBookingSeriesRepoInput,
  ): Promise<AdminBookingSeriesDetailDto & { idempotentReplay?: boolean }> {
    return this.executeCreateSeries(data, {
      customerLockMode: 'ADMIN_FOR_CUSTOMER',
      onReplay: async (tx, seriesId, replayNow) => {
        const record = await tx.bookingSeries.findUniqueOrThrow({
          where: { id: seriesId },
          include: seriesAdminInclude,
        });
        const closures = await loadOverlappingClosuresForConfirmed(tx, record.bookings, replayNow);
        return { ...mapSeriesToAdminDto(record, closures, replayNow), idempotentReplay: true };
      },
      onCreated: async (tx, seriesId, txNow) => {
        const record = await tx.bookingSeries.findUniqueOrThrow({
          where: { id: seriesId },
          include: seriesAdminInclude,
        });
        return mapSeriesToAdminDto(record, [], txNow);
      },
    });
  }

  private async lockSeriesAndBookings(
    tx: Prisma.TransactionClient,
    seriesId: string,
    userId?: string,
  ) {
    const seriesRows = await tx.$queryRaw<
      Array<{
        id: string;
        user_id: string | null;
        room_id: string;
        anchor_start_time: Date | string;
        anchor_end_time: Date | string;
      }>
    >(
      userId
        ? Prisma.sql`SELECT id, user_id, room_id, anchor_start_time, anchor_end_time FROM booking_series WHERE id = ${seriesId} AND user_id = ${userId} FOR UPDATE`
        : Prisma.sql`SELECT id, user_id, room_id, anchor_start_time, anchor_end_time FROM booking_series WHERE id = ${seriesId} FOR UPDATE`,
    );

    if (!seriesRows || seriesRows.length === 0) {
      throw new AppError('SERIES_NOT_FOUND', 'Không tìm thấy chuỗi đặt phòng', 404);
    }

    const lockedBookings = await tx.$queryRaw<
      Array<{
        id: string;
        booking_code: string;
        series_index: number | null;
        room_id: string;
        status: BookingStatus;
        payment_status: PaymentStatus;
        start_time: Date | string;
        end_time: Date | string;
        checked_in_at: Date | string | null;
        attendance_tracking_enabled: boolean | number;
        total_amount: Prisma.Decimal | string | number;
        note: string | null;
      }>
    >(
      Prisma.sql`SELECT id, booking_code, series_index, room_id, status, payment_status, start_time, end_time, checked_in_at, attendance_tracking_enabled, total_amount, note
        FROM bookings
        WHERE series_id = ${seriesId}
        ORDER BY id ASC
        FOR UPDATE`,
    );

    const orderedBookings = [...lockedBookings].sort(
      (a, b) => (a.series_index ?? 0) - (b.series_index ?? 0),
    );
    return { lockedSeries: seriesRows[0], orderedBookings };
  }

  private async executeCancelSeries<T>(
    seriesId: string,
    options: {
      userId?: string;
      cancelledBy: Role;
      reason?: string;
      actor?: AuditActor;
      clock?: (() => Date) | Date;
      emptyMessage: string;
      skipReason: (
        booking: {
          status: BookingStatus;
          start_time: Date | string;
          end_time: Date | string;
          checked_in_at: Date | string | null;
          attendance_tracking_enabled: boolean | number;
        },
        evaluationTime: Date,
      ) => string | null;
      buildResult: (
        tx: Prisma.TransactionClient,
        eligibleIds: string[],
        skippedBookings: SeriesSkippedBookingDto[],
        evaluationTime: Date,
      ) => Promise<T>;
    },
  ): Promise<T> {
    return prisma.$transaction(async (tx) => {
      const { lockedSeries, orderedBookings } = await this.lockSeriesAndBookings(
        tx,
        seriesId,
        options.userId,
      );
      const evaluationTime = resolveClock(options.clock);

      const eligibleIds: string[] = [];
      const eligibleCodes: string[] = [];
      const skippedBookings: SeriesSkippedBookingDto[] = [];

      for (const b of orderedBookings) {
        if (b.status !== BookingStatus.CONFIRMED) {
          skippedBookings.push(
            toSkipped(b, formatSkippedReason(b.status, 'Không ở trạng thái đã xác nhận')),
          );
          continue;
        }
        const reasonMsg = options.skipReason(b, evaluationTime);
        if (reasonMsg) {
          skippedBookings.push(toSkipped(b, reasonMsg));
          continue;
        }
        eligibleIds.push(b.id);
        eligibleCodes.push(b.booking_code);
      }

      if (eligibleIds.length === 0) {
        throw new AppError('SERIES_NO_ELIGIBLE_BOOKINGS', options.emptyMessage, 409, {
          skippedBookings,
        });
      }

      await tx.booking.updateMany({
        where: { id: { in: eligibleIds } },
        data: {
          status: BookingStatus.CANCELLED,
          cancelledAt: evaluationTime,
          cancelledBy: options.cancelledBy,
          ...(options.reason !== undefined ? { cancellationReason: options.reason } : {}),
        },
      });
      await cancelPendingPaymentIntents(tx, eligibleIds);

      if (options.actor) {
        await recordAuditEvent(tx, {
          actor: options.actor,
          action: 'BOOKING_SERIES_CANCELLED_BY_ADMIN',
          entityType: 'BOOKING_SERIES',
          entityId: seriesId,
          before: null,
          after: {
            reason: options.reason,
            cancelledBookingIds: eligibleIds,
            cancelledBookingCodes: eligibleCodes,
          },
        });
      }

      if (lockedSeries.user_id) {
        await enqueueBookingSeriesEmail(
          tx,
          'BOOKING_SERIES_CANCELLATION',
          seriesId,
          evaluationTime,
        );
      }

      return options.buildResult(tx, eligibleIds, skippedBookings, evaluationTime);
    });
  }

  async findByIdForUser(
    userId: string,
    seriesId: string,
    now: Date,
  ): Promise<BookingSeriesDetailDto | null> {
    const precheck = await prisma.bookingSeries.findFirst({
      where: { id: seriesId, userId },
      select: { id: true },
    });
    if (!precheck) return null;

    await bookingRepository.evaluateNoShowBookings(now, userId, undefined, { seriesId });

    const record = await prisma.bookingSeries.findFirst({
      where: { id: seriesId, userId },
      include: seriesCustomerInclude,
    });
    if (!record) return null;

    const closures = await loadOverlappingClosuresForConfirmed(prisma, record.bookings, now);
    return mapSeriesToCustomerDto(record, closures, now);
  }

  async findByIdForAdmin(seriesId: string, now: Date): Promise<AdminBookingSeriesDetailDto | null> {
    const precheck = await prisma.bookingSeries.findUnique({
      where: { id: seriesId },
      select: { id: true },
    });
    if (!precheck) return null;

    await bookingRepository.evaluateNoShowBookings(now, undefined, undefined, { seriesId });

    const record = await prisma.bookingSeries.findUnique({
      where: { id: seriesId },
      include: seriesAdminInclude,
    });
    if (!record) return null;

    const closures = await loadOverlappingClosuresForConfirmed(prisma, record.bookings, now);
    return mapSeriesToAdminDto(record, closures, now);
  }

  async cancelSeriesForUser(
    userId: string,
    seriesId: string,
    clock?: (() => Date) | Date,
  ): Promise<CancelBookingSeriesResponseDto> {
    const minLeadMs = CANCELLATION_MIN_LEAD_MINUTES * 60 * 1000;
    return this.executeCancelSeries(seriesId, {
      userId,
      cancelledBy: Role.CUSTOMER,
      clock,
      emptyMessage:
        'Không còn buổi nào trong chuỗi đủ điều kiện để hủy (cần trước giờ bắt đầu ít nhất 1 giờ)',
      skipReason: (b, evaluationTime) =>
        new Date(b.start_time).getTime() - evaluationTime.getTime() < minLeadMs
          ? 'Đã qua hoặc còn dưới 1 giờ trước giờ bắt đầu'
          : null,
      buildResult: async (tx, eligibleIds, skippedBookings, evaluationTime) => {
        const updatedSeries = await tx.bookingSeries.findUniqueOrThrow({
          where: { id: seriesId },
          include: seriesCustomerInclude,
        });
        const closures = await loadOverlappingClosuresForConfirmed(
          tx,
          updatedSeries.bookings,
          evaluationTime,
        );
        const seriesDto = mapSeriesToCustomerDto(updatedSeries, closures, evaluationTime);
        const eligibleSet = new Set(eligibleIds);
        return {
          series: seriesDto,
          cancelledBookings: seriesDto.bookings.filter((b) => eligibleSet.has(b.id)),
          skippedBookings,
        };
      },
    });
  }

  async cancelSeriesForAdmin(
    seriesId: string,
    reason: string,
    actor?: AuditActor,
    clock?: (() => Date) | Date,
  ): Promise<AdminCancelBookingSeriesResponseDto> {
    return this.executeCancelSeries(seriesId, {
      cancelledBy: Role.ADMIN,
      reason,
      actor,
      clock,
      emptyMessage: 'Không còn buổi nào trong chuỗi đủ điều kiện để hủy',
      skipReason: (b, evaluationTime) => {
        const isLazyNoShow =
          Boolean(b.attendance_tracking_enabled) &&
          !b.checked_in_at &&
          new Date(b.end_time).getTime() <= evaluationTime.getTime();
        return isLazyNoShow ? 'Buổi đã kết thúc và quá hạn check-in (No-show)' : null;
      },
      buildResult: async (tx, eligibleIds, skippedBookings, evaluationTime) => {
        const updatedSeries = await tx.bookingSeries.findUniqueOrThrow({
          where: { id: seriesId },
          include: seriesAdminInclude,
        });
        const closures = await loadOverlappingClosuresForConfirmed(
          tx,
          updatedSeries.bookings,
          evaluationTime,
        );
        const seriesDto = mapSeriesToAdminDto(updatedSeries, closures, evaluationTime);
        const eligibleSet = new Set(eligibleIds);
        return {
          series: seriesDto,
          cancelledBookings: seriesDto.bookings.filter((b) => eligibleSet.has(b.id)),
          skippedBookings,
        };
      },
    });
  }

  private async executeRescheduleSeries<T>(
    seriesId: string,
    options: {
      userId?: string;
      isAdmin: boolean;
      dayOffset: number;
      startTimeOfDay: string;
      endTimeOfDay: string;
      roomId?: string;
      reason?: string;
      note?: string | null;
      acknowledgePriceDelta?: boolean;
      actor?: AuditActor;
      clock?: (() => Date) | Date;
    },
    buildResult: (
      tx: Prisma.TransactionClient,
      eligibleIds: string[],
      skippedBookings: SeriesSkippedBookingDto[],
      evaluationTime: Date,
    ) => Promise<T>,
  ): Promise<T> {
    return prisma.$transaction(async (tx) => {
      if (!options.isAdmin && options.userId) {
        await lockBookableCustomer(tx, options.userId, 'SELF');
      }

      const { lockedSeries, orderedBookings } = await this.lockSeriesAndBookings(
        tx,
        seriesId,
        options.isAdmin ? undefined : options.userId,
      );

      const roomIdsToLock = [
        ...orderedBookings.map((b) => b.room_id),
        ...(options.roomId ? [options.roomId] : []),
      ];
      const lockedRooms = await lockRoomsOrdered(tx, roomIdsToLock);

      const evaluationTime = resolveClock(options.clock);
      const minLeadMs = RESCHEDULE_MIN_LEAD_MINUTES * 60 * 1000;

      const preSkipReasons = new Map<string, string>();
      const candidateIds: string[] = [];

      for (const b of orderedBookings) {
        const start = new Date(b.start_time);
        const end = new Date(b.end_time);
        if (b.status !== BookingStatus.CONFIRMED) {
          preSkipReasons.set(b.id, formatSkippedReason(b.status, 'Không ở trạng thái đã xác nhận'));
          continue;
        }
        if (options.isAdmin) {
          if (b.checked_in_at !== null) {
            preSkipReasons.set(b.id, 'Buổi đã check-in');
            continue;
          }
          if (end.getTime() <= evaluationTime.getTime()) {
            preSkipReasons.set(b.id, 'Buổi đã kết thúc');
            continue;
          }
          if (
            b.payment_status !== PaymentStatus.UNPAID &&
            b.payment_status !== PaymentStatus.PAID
          ) {
            preSkipReasons.set(b.id, 'Trạng thái thanh toán không hỗ trợ đổi lịch');
            continue;
          }
        } else {
          if (b.payment_status !== PaymentStatus.UNPAID) {
            preSkipReasons.set(b.id, 'Buổi đã thanh toán, vui lòng liên hệ lễ tân để đổi lịch');
            continue;
          }
          if (start.getTime() - evaluationTime.getTime() < minLeadMs) {
            preSkipReasons.set(b.id, 'Đã qua hoặc còn dưới 1 giờ trước giờ bắt đầu');
            continue;
          }
        }
        candidateIds.push(b.id);
      }

      const activeIntentBookingIds = new Set<string>();
      if (candidateIds.length > 0) {
        const activeIntents = await tx.$queryRaw<Array<{ booking_id: string }>>(
          Prisma.sql`SELECT booking_id FROM payment_intents
            WHERE booking_id IN (${Prisma.join(candidateIds)})
              AND status = 'PENDING'
              AND expires_at > ${evaluationTime}
            ORDER BY id ASC
            FOR UPDATE`,
        );
        for (const row of activeIntents) {
          activeIntentBookingIds.add(row.booking_id);
        }
      }

      const eligible: typeof orderedBookings = [];
      const skippedBookings: SeriesSkippedBookingDto[] = [];

      for (const b of orderedBookings) {
        const preReason = preSkipReasons.get(b.id);
        if (preReason) {
          skippedBookings.push(toSkipped(b, preReason));
          continue;
        }
        if (activeIntentBookingIds.has(b.id)) {
          skippedBookings.push(toSkipped(b, 'Đang có phiên thanh toán VNPay chờ xử lý'));
          continue;
        }
        eligible.push(b);
      }

      if (eligible.length === 0) {
        throw new AppError(
          'SERIES_NO_ELIGIBLE_BOOKINGS',
          'Không còn buổi nào trong chuỗi đủ điều kiện để đổi lịch',
          409,
          { skippedBookings },
        );
      }

      const eligibleIds = eligible.map((b) => b.id);

      const horizonEnd = getBookingHorizonEnd(evaluationTime, ENV.BOOKING_MAX_ADVANCE_DAYS);
      const planned = eligible.map((b) => {
        const oldStart = new Date(b.start_time);
        const oldEnd = new Date(b.end_time);
        const targetRoomId = options.roomId ?? b.room_id;
        const targetRoom = lockedRooms.get(targetRoomId);
        if (!targetRoom) {
          throw new AppError('ROOM_NOT_FOUND', 'Không tìm thấy phòng', 404);
        }
        assertRoomBookable(targetRoom);

        const shifted = shiftBookingOccurrence(
          oldStart,
          options.dayOffset,
          options.startTimeOfDay,
          options.endTimeOfDay,
        );
        // Validate slot alignment, duration, operating hours, past, and lead time; horizon handled below as 409 conflict.
        validateBookingTime(shifted.startDate, shifted.endDate, evaluationTime, 36500, {
          skipAdvanceNotice: options.isAdmin,
        });

        const durationMinutes =
          (shifted.endDate.getTime() - shifted.startDate.getTime()) / (60 * 1000);
        const newTotalAmount = calculateBookingTotal(targetRoom.pricePerHour, durationMinutes);

        return {
          booking: b,
          oldStart,
          oldEnd,
          targetRoomId,
          targetRoom,
          newStartDate: shifted.startDate,
          newEndDate: shifted.endDate,
          newTotalAmount,
          oldTotalAmount: new Prisma.Decimal(b.total_amount),
        };
      });

      const hasAnyScheduleChange = planned.some(
        (p) =>
          p.targetRoomId !== p.booking.room_id ||
          p.newStartDate.getTime() !== p.oldStart.getTime() ||
          p.newEndDate.getTime() !== p.oldEnd.getTime(),
      );
      if (!hasAnyScheduleChange) {
        throw new AppError(
          'NO_SCHEDULE_CHANGE',
          'Khung giờ hoặc phòng mới của các buổi đủ điều kiện phải khác lịch hiện tại',
          400,
        );
      }

      let minStart = planned[0].newStartDate;
      let maxEnd = planned[0].newEndDate;
      const targetRoomIds = new Set<string>();
      for (const p of planned) {
        targetRoomIds.add(p.targetRoomId);
        if (p.newStartDate < minStart) minStart = p.newStartDate;
        if (p.newEndDate > maxEnd) maxEnd = p.newEndDate;
      }

      const [closures, externalBlocking] = await Promise.all([
        tx.closure.findMany({
          where: {
            OR: [{ roomId: null }, { roomId: { in: Array.from(targetRoomIds) } }],
            startTime: { lt: maxEnd },
            endTime: { gt: minStart },
          },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          select: { roomId: true, startTime: true, endTime: true, reason: true },
        }),
        tx.booking.findMany({
          where: {
            roomId: { in: Array.from(targetRoomIds) },
            id: { notIn: eligibleIds },
            status: { in: [...BLOCKING_BOOKING_STATUSES] },
            startTime: { lt: maxEnd },
            endTime: { gt: minStart },
          },
          select: { roomId: true, startTime: true, endTime: true },
        }),
      ]);

      const conflicts: SeriesConflictDetail[] = [];
      for (let i = 0; i < planned.length; i += 1) {
        const item = planned[i];
        if (item.newStartDate.getTime() > horizonEnd.getTime()) {
          conflicts.push({
            seriesIndex: item.booking.series_index ?? i + 1,
            bookingId: item.booking.id,
            bookingCode: item.booking.booking_code,
            startTime: item.newStartDate.toISOString(),
            endTime: item.newEndDate.toISOString(),
            status: 'OUT_OF_HORIZON',
            reason: `Vượt quá giới hạn đặt trước ${ENV.BOOKING_MAX_ADVANCE_DAYS} ngày`,
          });
          continue;
        }

        const hitClosure = closures.find(
          (c) =>
            (c.roomId === null || c.roomId === item.targetRoomId) &&
            c.startTime < item.newEndDate &&
            c.endTime > item.newStartDate,
        );
        if (hitClosure) {
          conflicts.push({
            seriesIndex: item.booking.series_index ?? i + 1,
            bookingId: item.booking.id,
            bookingCode: item.booking.booking_code,
            startTime: item.newStartDate.toISOString(),
            endTime: item.newEndDate.toISOString(),
            status: 'ROOM_CLOSED',
            reason: hitClosure.reason?.trim()
              ? `Phòng hoặc cơ sở đóng cửa: ${hitClosure.reason}`
              : 'Khung giờ đóng cửa',
          });
          continue;
        }

        const hitExternal = externalBlocking.find(
          (eb) =>
            eb.roomId === item.targetRoomId &&
            eb.startTime < item.newEndDate &&
            eb.endTime > item.newStartDate,
        );
        const hitSibling = planned.some(
          (other, j) =>
            j !== i &&
            other.targetRoomId === item.targetRoomId &&
            other.newStartDate < item.newEndDate &&
            other.newEndDate > item.newStartDate,
        );
        if (hitExternal || hitSibling) {
          conflicts.push({
            seriesIndex: item.booking.series_index ?? i + 1,
            bookingId: item.booking.id,
            bookingCode: item.booking.booking_code,
            startTime: item.newStartDate.toISOString(),
            endTime: item.newEndDate.toISOString(),
            status: 'BOOKING_CONFLICT',
            reason: hitSibling
              ? 'Các buổi trong chuỗi bị trùng khung giờ với nhau sau khi dời'
              : 'Khung giờ mới đã có người đặt',
          });
        }
      }

      if (conflicts.length > 0) {
        throw new AppError(
          'SERIES_RESCHEDULE_CONFLICT',
          'Không thể đổi lịch chuỗi vì có buổi bị trùng lịch, đóng cửa hoặc vượt quá giới hạn đặt trước',
          409,
          { conflicts },
        );
      }

      if (options.isAdmin) {
        let paidPreviousTotal = new Prisma.Decimal(0);
        let paidNewTotal = new Prisma.Decimal(0);
        const affectedBookingCodes: string[] = [];

        for (const item of planned) {
          if (
            item.booking.payment_status === PaymentStatus.PAID &&
            !item.newTotalAmount.equals(item.oldTotalAmount)
          ) {
            paidPreviousTotal = paidPreviousTotal.add(item.oldTotalAmount);
            paidNewTotal = paidNewTotal.add(item.newTotalAmount);
            affectedBookingCodes.push(item.booking.booking_code);
          }
        }

        if (affectedBookingCodes.length > 0 && !options.acknowledgePriceDelta) {
          throw new AppError(
            'PAID_BOOKING_PRICE_MISMATCH',
            'Tổng tiền mới của một số buổi đã thanh toán khác số tiền đã thu. Vui lòng xác nhận đã thu thêm hoặc hoàn chênh lệch tại quầy.',
            409,
            {
              previousTotal: paidPreviousTotal.toFixed(2),
              newTotal: paidNewTotal.toFixed(2),
              difference: paidNewTotal.sub(paidPreviousTotal).toFixed(2),
              affectedBookingCodes,
            },
          );
        }
      }

      for (const item of planned) {
        await tx.booking.update({
          where: { id: item.booking.id },
          data: {
            roomId: item.targetRoomId,
            startTime: item.newStartDate,
            endTime: item.newEndDate,
            totalAmount: item.newTotalAmount,
            ...(options.note !== undefined ? { note: options.note } : {}),
          },
        });
        if (lockedSeries.user_id) {
          await syncBookingReminderAfterReschedule(
            tx,
            item.booking.id,
            item.newStartDate,
            evaluationTime,
          );
        }
      }

      const allNonCancelledShifted = skippedBookings.every(
        (s) => s.status === BookingStatus.CANCELLED,
      );
      const uniformTargetRoomId = planned.every((p) => p.targetRoomId === planned[0].targetRoomId)
        ? planned[0].targetRoomId
        : null;
      if (allNonCancelledShifted && uniformTargetRoomId) {
        const shiftedAnchor = shiftBookingOccurrence(
          new Date(lockedSeries.anchor_start_time),
          options.dayOffset,
          options.startTimeOfDay,
          options.endTimeOfDay,
        );
        await tx.bookingSeries.update({
          where: { id: seriesId },
          data: {
            roomId: uniformTargetRoomId,
            anchorStartTime: shiftedAnchor.startDate,
            anchorEndTime: shiftedAnchor.endDate,
          },
        });
      }

      if (options.actor) {
        await recordAuditEvent(tx, {
          actor: options.actor,
          action: 'BOOKING_SERIES_RESCHEDULED',
          entityType: 'BOOKING_SERIES',
          entityId: seriesId,
          before: {
            sessions: planned.map((p) => ({
              bookingCode: p.booking.booking_code,
              roomId: p.booking.room_id,
              startTime: p.oldStart.toISOString(),
              endTime: p.oldEnd.toISOString(),
              totalAmount: formatDecimalAmount(p.oldTotalAmount),
            })),
          },
          after: {
            ...(options.reason ? { reason: options.reason } : {}),
            dayOffset: options.dayOffset,
            startTimeOfDay: options.startTimeOfDay,
            endTimeOfDay: options.endTimeOfDay,
            sessions: planned.map((p) => ({
              bookingCode: p.booking.booking_code,
              roomId: p.targetRoomId,
              startTime: p.newStartDate.toISOString(),
              endTime: p.newEndDate.toISOString(),
              totalAmount: p.newTotalAmount.toFixed(2),
            })),
          },
        });
      }

      if (lockedSeries.user_id) {
        await enqueueBookingSeriesEmail(tx, 'BOOKING_SERIES_RESCHEDULED', seriesId, evaluationTime);
      }

      return buildResult(tx, eligibleIds, skippedBookings, evaluationTime);
    });
  }

  async rescheduleSeriesForUser(
    userId: string,
    seriesId: string,
    input: RescheduleBookingSeriesRepoInput,
    clock?: (() => Date) | Date,
  ): Promise<RescheduleBookingSeriesResponseDto> {
    return this.executeRescheduleSeries(
      seriesId,
      {
        userId,
        isAdmin: false,
        dayOffset: input.dayOffset,
        startTimeOfDay: input.startTimeOfDay,
        endTimeOfDay: input.endTimeOfDay,
        roomId: input.roomId,
        note: input.note,
        actor: { id: userId, role: Role.CUSTOMER },
        clock,
      },
      async (tx, eligibleIds, skippedBookings, evaluationTime) => {
        const updatedSeries = await tx.bookingSeries.findUniqueOrThrow({
          where: { id: seriesId },
          include: seriesCustomerInclude,
        });
        const closures = await loadOverlappingClosuresForConfirmed(
          tx,
          updatedSeries.bookings,
          evaluationTime,
        );
        const seriesDto = mapSeriesToCustomerDto(updatedSeries, closures, evaluationTime);
        const eligibleSet = new Set(eligibleIds);
        return {
          series: seriesDto,
          rescheduledBookings: seriesDto.bookings.filter((b) => eligibleSet.has(b.id)),
          skippedBookings,
        };
      },
    );
  }

  async rescheduleSeriesForAdmin(
    seriesId: string,
    input: AdminRescheduleBookingSeriesRepoInput,
    actor?: AuditActor,
    clock?: (() => Date) | Date,
  ): Promise<AdminRescheduleBookingSeriesResponseDto> {
    return this.executeRescheduleSeries(
      seriesId,
      {
        isAdmin: true,
        dayOffset: input.dayOffset,
        startTimeOfDay: input.startTimeOfDay,
        endTimeOfDay: input.endTimeOfDay,
        roomId: input.roomId,
        reason: input.reason,
        note: input.note,
        acknowledgePriceDelta: input.acknowledgePriceDelta,
        actor,
        clock,
      },
      async (tx, eligibleIds, skippedBookings, evaluationTime) => {
        const updatedSeries = await tx.bookingSeries.findUniqueOrThrow({
          where: { id: seriesId },
          include: seriesAdminInclude,
        });
        const closures = await loadOverlappingClosuresForConfirmed(
          tx,
          updatedSeries.bookings,
          evaluationTime,
        );
        const seriesDto = mapSeriesToAdminDto(updatedSeries, closures, evaluationTime);
        const eligibleSet = new Set(eligibleIds);
        return {
          series: seriesDto,
          rescheduledBookings: seriesDto.bookings.filter((b) => eligibleSet.has(b.id)),
          skippedBookings,
        };
      },
    );
  }
}

export const bookingSeriesRepository = new BookingSeriesRepository();
