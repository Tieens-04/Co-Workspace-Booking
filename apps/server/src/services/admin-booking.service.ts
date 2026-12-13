import { PaymentMethod } from '@prisma/client';
import type { AuditActor } from '../repositories/audit.repository.js';
import {
  AdminBookingRepositoryContract,
  bookingRepository,
  NoShowScope,
} from '../repositories/booking.repository.js';
import {
  BookingSeriesRepository,
  bookingSeriesRepository,
} from '../repositories/booking-series.repository.js';
import { countBookingSeriesReschedules } from '../repositories/audit.repository.js';
import { bookingService as defaultBookingService, BookingService } from './booking.service.js';
import {
  AdminBookingListResponseData,
  AdminRescheduleBookingRepoInput,
  AdminRescheduleBookingSeriesRepoInput,
  AdminBookingSeriesDetailDto,
  AdminCancelBookingSeriesResponseDto,
  AdminRescheduleBookingSeriesResponseDto,
  RecordRefundRepoInput,
  AdminBookingResponseDto,
  FindAdminBookingsFilter,
  RevenuePeriodFilter,
  AdminRevenueResponseDto,
} from '../types/admin-booking.type.js';
import type { BookingSeriesPreviewResponseDto } from '../types/booking.type.js';
import {
  CreateAdminCustomerBookingInput,
  CreateAdminCustomerBookingSeriesInput,
  CreateAdminGuestBookingSeriesInput,
  CreateGuestBookingInput,
  PreviewAdminBookingSeriesInput,
} from '../validators/admin-booking.validator.js';
import { emailOutboxService, EmailOutboxService } from './email-outbox.service.js';
import { resolveRevenuePeriod } from '../utils/revenue-period.util.js';
import { hashBookingIntent, hashBookingSeriesIntent } from '../utils/idempotency.util.js';
import { runBookingCodeRetries } from '../utils/booking-code-retry.util.js';
import { ENV } from '../config/env.config.js';
import { AppError } from '../utils/error.util.js';
import { buildSeriesCalendarIcsResult } from '../utils/ics.util.js';
import { getDayBounds } from '../utils/room-availability.util.js';

function buildAdminListNoShowScope(filter: FindAdminBookingsFilter): NoShowScope | undefined {
  const scope: NoShowScope = {};
  if (filter.date) {
    const { dayStart, dayEnd } = getDayBounds(filter.date);
    scope.from = dayStart;
    scope.to = dayEnd;
  } else if (filter.from && filter.to) {
    scope.from = getDayBounds(filter.from).dayStart;
    scope.to = getDayBounds(filter.to).dayEnd;
  }
  if (filter.roomId) {
    scope.roomId = filter.roomId;
  }
  return Object.keys(scope).length > 0 ? scope : undefined;
}

export class AdminBookingService {
  constructor(
    _bookingService: BookingService = defaultBookingService,
    private readonly adminBookingRepo: AdminBookingRepositoryContract = bookingRepository,
    private readonly emailOutbox: Pick<EmailOutboxService, 'kick'> = emailOutboxService,
    private readonly seriesRepo: BookingSeriesRepository = bookingSeriesRepository,
  ) {}

  async getBookings(
    filter: FindAdminBookingsFilter,
    now?: Date,
  ): Promise<AdminBookingListResponseData> {
    const effectiveNow = now ?? new Date();
    const scope = buildAdminListNoShowScope(filter);
    await this.adminBookingRepo.evaluateNoShowBookings(effectiveNow, undefined, undefined, scope);
    const [total, items] = await this.adminBookingRepo.findManyAndCountForAdmin(
      filter,
      effectiveNow,
    );
    const totalPages = total === 0 ? 0 : Math.ceil(total / filter.limit);

    return {
      items,
      pagination: {
        page: filter.page,
        limit: filter.limit,
        total,
        totalPages,
      },
    };
  }

  async createCustomerBooking(
    input: CreateAdminCustomerBookingInput,
    now = new Date(),
    retry?: { adminId: string; idempotencyKey: string },
    actor?: AuditActor,
  ): Promise<AdminBookingResponseDto & { idempotentReplay?: boolean }> {
    const idempotency = retry
      ? {
          scope: `admin:${retry.adminId}`,
          key: retry.idempotencyKey,
          hash: hashBookingIntent(input),
        }
      : undefined;
    const booking = await runBookingCodeRetries(
      input,
      now,
      idempotency,
      (candidateCode, startDate, endDate, durationMinutes) =>
        this.adminBookingRepo.createAdminCustomerBooking({
          userId: input.customerId,
          roomId: input.roomId,
          bookingCode: candidateCode,
          startDate,
          endDate,
          durationMinutes,
          note: input.note,
          idempotency,
          ...(actor ? { auditActor: actor } : {}),
        }),
    );
    if (!booking.idempotentReplay) this.emailOutbox.kick();
    return booking;
  }

  async createGuestBooking(
    input: CreateGuestBookingInput,
    now = new Date(),
    retry?: { adminId: string; idempotencyKey: string },
    actor?: AuditActor,
  ): Promise<AdminBookingResponseDto & { idempotentReplay?: boolean }> {
    const idempotency = retry
      ? {
          scope: `admin:${retry.adminId}`,
          key: retry.idempotencyKey,
          hash: hashBookingIntent(input),
        }
      : undefined;
    return runBookingCodeRetries(
      input,
      now,
      idempotency,
      (candidateCode, startDate, endDate, durationMinutes) =>
        this.adminBookingRepo.createAdminGuestBooking({
          userId: null,
          guestName: input.guestName,
          guestPhone: input.guestPhone,
          roomId: input.roomId,
          bookingCode: candidateCode,
          startDate,
          endDate,
          durationMinutes,
          note: input.note,
          idempotency,
          ...(actor ? { auditActor: actor } : {}),
        }),
    );
  }

  async recordRefund(
    id: string,
    input: RecordRefundRepoInput,
    actor?: AuditActor,
  ): Promise<AdminBookingResponseDto> {
    return this.adminBookingRepo.recordRefundForAdmin(id, input, actor);
  }

  async confirmPayment(
    id: string,
    paymentMethod: PaymentMethod,
    actor?: AuditActor,
  ): Promise<AdminBookingResponseDto> {
    const booking = await this.adminBookingRepo.confirmPaymentForAdmin(id, paymentMethod, actor);
    // CWB-89: deliver the receipt queued in the payment transaction (no-op when nothing is due).
    this.emailOutbox.kick();
    return booking;
  }

  async cancelBooking(
    id: string,
    reason: string,
    actor?: AuditActor,
  ): Promise<AdminBookingResponseDto> {
    const booking = await this.adminBookingRepo.cancelBookingForAdmin(id, reason, actor);

    // Queued in the cancel transaction for registered customers only (guests have no email).
    if (booking.isNewlyCancelled !== false && booking.customer.kind === 'USER') {
      this.emailOutbox.kick();
    }

    return booking;
  }

  async checkInBooking(id: string, actor?: AuditActor): Promise<AdminBookingResponseDto> {
    return this.adminBookingRepo.checkInBookingForAdmin(id, undefined, actor);
  }

  async completeBooking(id: string, actor?: AuditActor): Promise<AdminBookingResponseDto> {
    return this.adminBookingRepo.completeBookingForAdmin(id, undefined, actor);
  }

  async markNoShow(id: string, actor?: AuditActor): Promise<AdminBookingResponseDto> {
    return this.adminBookingRepo.markNoShowForAdmin(id, undefined, actor);
  }

  async rescheduleBooking(
    id: string,
    input: AdminRescheduleBookingRepoInput,
    actor?: AuditActor,
  ): Promise<AdminBookingResponseDto> {
    const booking = await this.adminBookingRepo.rescheduleBookingForAdmin(id, input, actor);
    if (booking.customer.kind === 'USER') {
      this.emailOutbox.kick();
    }
    return booking;
  }

  async evaluateNoShowBookings(now = new Date()): Promise<number> {
    return this.adminBookingRepo.evaluateNoShowBookings(now);
  }

  async getRevenue(
    filter: RevenuePeriodFilter,
    now = new Date(),
  ): Promise<AdminRevenueResponseDto> {
    // CWB-57: always aggregate a bounded period (default last 90 days, max 366).
    const period = resolveRevenuePeriod(filter, now);
    return this.adminBookingRepo.calculateRevenue({ ...filter, ...period }, now);
  }

  async previewBookingSeries(
    input: PreviewAdminBookingSeriesInput,
    now = new Date(),
  ): Promise<BookingSeriesPreviewResponseDto> {
    return this.seriesRepo.previewSeries(input, now);
  }

  async createCustomerBookingSeries(
    input: CreateAdminCustomerBookingSeriesInput,
    retry?: { adminId: string; idempotencyKey: string },
    actor?: AuditActor,
  ): Promise<AdminBookingSeriesDetailDto & { idempotentReplay?: boolean }> {
    const idempotency = retry
      ? {
          scope: `admin:${retry.adminId}`,
          key: retry.idempotencyKey,
          hash: hashBookingSeriesIntent(input),
        }
      : undefined;
    const result = await this.seriesRepo.createSeriesForAdmin({
      userId: input.customerId,
      roomId: input.roomId,
      startTime: input.startTime,
      endTime: input.endTime,
      intervalWeeks: input.intervalWeeks,
      occurrences: input.occurrences,
      conflictMode: input.conflictMode,
      note: input.note,
      idempotency,
      ...(actor ? { auditActor: actor } : {}),
    });
    if (!result.idempotentReplay) this.emailOutbox.kick();
    return result;
  }

  async createGuestBookingSeries(
    input: CreateAdminGuestBookingSeriesInput,
    retry?: { adminId: string; idempotencyKey: string },
    actor?: AuditActor,
  ): Promise<AdminBookingSeriesDetailDto & { idempotentReplay?: boolean }> {
    const idempotency = retry
      ? {
          scope: `admin:${retry.adminId}`,
          key: retry.idempotencyKey,
          hash: hashBookingSeriesIntent(input),
        }
      : undefined;
    return this.seriesRepo.createSeriesForAdmin({
      userId: null,
      guestName: input.guestName,
      guestPhone: input.guestPhone,
      roomId: input.roomId,
      startTime: input.startTime,
      endTime: input.endTime,
      intervalWeeks: input.intervalWeeks,
      occurrences: input.occurrences,
      conflictMode: input.conflictMode,
      note: input.note,
      idempotency,
      ...(actor ? { auditActor: actor } : {}),
    });
  }

  async getBookingSeriesById(
    seriesId: string,
    now = new Date(),
  ): Promise<AdminBookingSeriesDetailDto> {
    const series = await this.seriesRepo.findByIdForAdmin(seriesId, now);
    if (!series) {
      throw new AppError('SERIES_NOT_FOUND', 'Không tìm thấy chuỗi đặt phòng', 404);
    }
    return series;
  }

  async getBookingSeriesCalendarIcs(
    seriesId: string,
    now: Date = new Date(),
  ): Promise<{ filename: string; content: string }> {
    const series = await this.getBookingSeriesById(seriesId, now);
    if (!series.bookings.some((b) => b.status === 'CONFIRMED')) {
      throw new AppError(
        'BOOKING_STATE_CONFLICT',
        'Chỉ có thể tải file lịch cho chuỗi đặt phòng còn buổi đang xác nhận',
        409,
      );
    }
    const sequence = await countBookingSeriesReschedules(series.id);
    return buildSeriesCalendarIcsResult(series, ENV.CONTACT.address, sequence, now);
  }

  async cancelBookingSeries(
    seriesId: string,
    reason: string,
    actor?: AuditActor,
    clock?: (() => Date) | Date,
  ): Promise<AdminCancelBookingSeriesResponseDto> {
    const result = await this.seriesRepo.cancelSeriesForAdmin(seriesId, reason, actor, clock);
    if (result.series.customer.kind === 'USER') {
      this.emailOutbox.kick();
    }
    return result;
  }

  async rescheduleBookingSeries(
    seriesId: string,
    input: AdminRescheduleBookingSeriesRepoInput,
    actor?: AuditActor,
    clock?: (() => Date) | Date,
  ): Promise<AdminRescheduleBookingSeriesResponseDto> {
    const result = await this.seriesRepo.rescheduleSeriesForAdmin(seriesId, input, actor, clock);
    if (result.series.customer.kind === 'USER') {
      this.emailOutbox.kick();
    }
    return result;
  }
}

export const adminBookingService = new AdminBookingService();
