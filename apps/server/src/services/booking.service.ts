import type { AuditActor } from '../repositories/audit.repository.js';
import {
  BookingIdentity,
  BookingRepositoryContract,
  bookingRepository,
  CreatedBookingResult,
} from '../repositories/booking.repository.js';
import {
  BookingSeriesRepository,
  bookingSeriesRepository,
} from '../repositories/booking-series.repository.js';
import { countBookingSeriesReschedules } from '../repositories/audit.repository.js';
import {
  BookingIdempotency,
  hashBookingIntent,
  hashBookingSeriesIntent,
} from '../utils/idempotency.util.js';
import {
  CreateBookingInput,
  CreateBookingSeriesInput,
  PreviewBookingSeriesInput,
  RescheduleBookingBodyInput,
  RescheduleBookingSeriesBodyInput,
} from '../validators/booking.validator.js';
import { CreateGuestBookingInput } from '../validators/admin-booking.validator.js';
import {
  BookingResponseDto,
  BookingSeriesDetailDto,
  BookingSeriesPreviewResponseDto,
  CancelBookingSeriesResponseDto,
  FindUserBookingsFilter,
  GetBookingsResponseData,
  RescheduleBookingSeriesResponseDto,
} from '../types/booking.type.js';
import { emailOutboxService, EmailOutboxService } from './email-outbox.service.js';
import { ENV } from '../config/env.config.js';
import { AppError } from '../utils/error.util.js';
import { paymentInstructionsFor } from '../utils/payment-instructions.util.js';
import {
  buildBookingIcs,
  buildSeriesCalendarIcsResult,
  sanitizeIcsFilename,
} from '../utils/ics.util.js';
import { MAX_CODE_RETRIES, runBookingCodeRetries } from '../utils/booking-code-retry.util.js';

export { MAX_CODE_RETRIES };

export class BookingService {
  constructor(
    private readonly bookingRepo: BookingRepositoryContract = bookingRepository,
    private readonly emailOutbox: Pick<EmailOutboxService, 'kick'> = emailOutboxService,
    private readonly seriesRepo: BookingSeriesRepository = bookingSeriesRepository,
  ) {}

  async createBooking(
    userId: string,
    input: CreateBookingInput,
    now = new Date(),
    idempotencyKey?: string,
  ): Promise<CreatedBookingResult> {
    const idempotency = idempotencyKey
      ? { scope: `user:${userId}`, key: idempotencyKey, hash: hashBookingIntent(input) }
      : undefined;
    const booking = await this.createBookingInternal({ userId }, input, now, idempotency);
    return { ...booking, paymentInstructions: paymentInstructionsFor(booking, ENV.PAYMENT) };
  }

  async createGuestBooking(
    input: CreateGuestBookingInput,
    now = new Date(),
    retry?: { adminId: string; idempotencyKey: string },
    auditActor?: AuditActor,
  ): Promise<CreatedBookingResult> {
    const idempotency = retry
      ? {
          scope: `admin:${retry.adminId}`,
          key: retry.idempotencyKey,
          hash: hashBookingIntent(input),
        }
      : undefined;
    return this.createBookingInternal(
      {
        userId: null,
        guestName: input.guestName,
        guestPhone: input.guestPhone,
      },
      input,
      now,
      idempotency,
      auditActor,
    );
  }

  private async createBookingInternal(
    identity: BookingIdentity,
    input: {
      roomId: string;
      startTime: string;
      endTime: string;
      note?: string | null;
    },
    now = new Date(),
    idempotency?: BookingIdempotency,
    auditActor?: AuditActor,
  ): Promise<CreatedBookingResult> {
    const booking = await runBookingCodeRetries(
      input,
      now,
      idempotency,
      (candidateCode, startDate, endDate, durationMinutes) =>
        this.bookingRepo.createBooking({
          ...identity,
          roomId: input.roomId,
          bookingCode: candidateCode,
          startDate,
          endDate,
          durationMinutes,
          note: input.note,
          idempotency,
          ...(auditActor ? { auditActor } : {}),
        }),
    );
    // The email was queued in the booking transaction; a replay queued nothing new.
    if (identity.userId && !booking.idempotentReplay) this.emailOutbox.kick();
    return booking;
  }

  async getBookings(
    userId: string,
    filter: FindUserBookingsFilter,
    now = new Date(),
  ): Promise<GetBookingsResponseData> {
    const [total, items] = await this.bookingRepo.findManyAndCountForUser(userId, filter, now);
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

  async getBookingById(userId: string, id: string, now?: Date): Promise<BookingResponseDto> {
    const booking =
      now !== undefined
        ? await this.bookingRepo.findByIdForUser(userId, id, now)
        : await this.bookingRepo.findByIdForUser(userId, id);
    if (!booking) {
      throw new AppError('BOOKING_NOT_FOUND', 'Không tìm thấy đặt phòng', 404);
    }
    return { ...booking, paymentInstructions: paymentInstructionsFor(booking, ENV.PAYMENT) };
  }

  async getBookingCalendarIcs(
    userId: string,
    id: string,
    now: Date = new Date(),
  ): Promise<{ filename: string; content: string }> {
    const booking = await this.bookingRepo.findByIdForUser(userId, id, now);
    if (!booking) {
      throw new AppError('BOOKING_NOT_FOUND', 'Không tìm thấy đặt phòng', 404);
    }
    if (booking.status !== 'CONFIRMED') {
      throw new AppError(
        'BOOKING_STATE_CONFLICT',
        'Chỉ có thể tải file lịch cho đơn đặt phòng đang được xác nhận',
        409,
      );
    }
    const sequence = await this.bookingRepo.countBookingReschedules(booking.id);
    const content = buildBookingIcs({
      bookingId: booking.id,
      bookingCode: booking.bookingCode,
      roomName: booking.room.name,
      startTime: booking.startTime,
      endTime: booking.endTime,
      address: ENV.CONTACT.address,
      method: 'PUBLISH',
      sequence,
      dtStamp: now,
    });
    return {
      filename: sanitizeIcsFilename(booking.bookingCode),
      content,
    };
  }

  async cancelBooking(
    userId: string,
    id: string,
    clock?: (() => Date) | Date,
  ): Promise<BookingResponseDto> {
    const booking = await this.bookingRepo.cancelBooking(userId, id, clock);

    // The cancellation email was queued in the cancel transaction (once per booking).
    if (booking.isNewlyCancelled !== false) this.emailOutbox.kick();

    return booking;
  }

  async rescheduleBooking(
    userId: string,
    id: string,
    input: RescheduleBookingBodyInput,
    clock?: (() => Date) | Date,
  ): Promise<BookingResponseDto> {
    const { isRescheduled, ...booking } = await this.bookingRepo.rescheduleBooking(
      userId,
      id,
      input,
      clock,
    );
    if (isRescheduled === true) this.emailOutbox.kick();
    return { ...booking, paymentInstructions: paymentInstructionsFor(booking, ENV.PAYMENT) };
  }

  async previewBookingSeries(
    input: PreviewBookingSeriesInput,
    now = new Date(),
  ): Promise<BookingSeriesPreviewResponseDto> {
    return this.seriesRepo.previewSeries(input, now);
  }

  async createBookingSeries(
    userId: string,
    input: CreateBookingSeriesInput,
    idempotencyKey?: string,
    clock?: (() => Date) | Date,
  ): Promise<BookingSeriesDetailDto & { idempotentReplay?: boolean }> {
    const idempotency = idempotencyKey
      ? {
          scope: `user:${userId}`,
          key: idempotencyKey,
          hash: hashBookingSeriesIntent(input),
        }
      : undefined;
    const result = await this.seriesRepo.createSeriesForUser({
      userId,
      ...input,
      idempotency,
      clock,
    });
    if (!result.idempotentReplay) this.emailOutbox.kick();
    return result;
  }

  async getBookingSeriesById(
    userId: string,
    seriesId: string,
    now = new Date(),
  ): Promise<BookingSeriesDetailDto> {
    const series = await this.seriesRepo.findByIdForUser(userId, seriesId, now);
    if (!series) {
      throw new AppError('SERIES_NOT_FOUND', 'Không tìm thấy chuỗi đặt phòng', 404);
    }
    return series;
  }

  async getBookingSeriesCalendarIcs(
    userId: string,
    seriesId: string,
    now: Date = new Date(),
  ): Promise<{ filename: string; content: string }> {
    const series = await this.getBookingSeriesById(userId, seriesId, now);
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
    userId: string,
    seriesId: string,
    clock?: (() => Date) | Date,
  ): Promise<CancelBookingSeriesResponseDto> {
    const result = await this.seriesRepo.cancelSeriesForUser(userId, seriesId, clock);
    this.emailOutbox.kick();
    return result;
  }

  async rescheduleBookingSeries(
    userId: string,
    seriesId: string,
    input: RescheduleBookingSeriesBodyInput,
    clock?: (() => Date) | Date,
  ): Promise<RescheduleBookingSeriesResponseDto> {
    const result = await this.seriesRepo.rescheduleSeriesForUser(userId, seriesId, input, clock);
    this.emailOutbox.kick();
    return result;
  }
}

export const bookingService = new BookingService();
