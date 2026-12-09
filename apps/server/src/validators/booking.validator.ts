import { z } from 'zod';
import { positiveIntSchema, MYSQL_INT_MAX } from './room.validator.js';
import { BOOKING_HISTORY_VIEWS } from '../types/booking.type.js';
import {
  SERIES_CONFLICT_MODES,
  SERIES_MAX_OCCURRENCES,
  SERIES_MIN_OCCURRENCES,
  SeriesIntervalWeeks,
} from '../utils/booking-series.util.js';

export const noteSchema = z
  .union([z.string().trim().max(500, 'Ghi chú không được vượt quá 500 ký tự'), z.null()])
  .optional()
  .transform((val) => {
    if (val === undefined || val === null) return null;
    const trimmed = val.trim();
    return trimmed === '' ? null : trimmed;
  });

export const createBookingSchema = z
  .object({
    roomId: z.string().uuid('ID phòng không đúng định dạng UUID'),
    startTime: z.string().datetime({
      offset: true,
      message: 'Thời gian bắt đầu không đúng định dạng ISO 8601',
    }),
    endTime: z.string().datetime({
      offset: true,
      message: 'Thời gian kết thúc không đúng định dạng ISO 8601',
    }),
    note: noteSchema.default(null),
  })
  .strict();

export type CreateBookingInput = z.infer<typeof createBookingSchema>;

export const bookingHistoryViewSchema = z.enum(BOOKING_HISTORY_VIEWS);

export const getBookingsQuerySchema = z
  .object({
    page: positiveIntSchema('page').default(1),
    limit: positiveIntSchema('limit')
      .refine((n) => n >= 1 && n <= 100, 'limit phải từ 1 đến 100')
      .default(10),
    view: bookingHistoryViewSchema.default('ALL'),
  })
  .strict()
  .refine((data) => (data.page - 1) * data.limit <= MYSQL_INT_MAX, {
    message: 'page và limit tạo offset vượt quá giới hạn cho phép',
    path: ['page'],
  });

export type GetBookingsQueryInput = z.infer<typeof getBookingsQuerySchema>;

export const getBookingByIdParamsSchema = z
  .object({
    id: z.string().uuid('ID đặt phòng không đúng định dạng UUID'),
  })
  .strict();

export type GetBookingByIdParamsInput = z.infer<typeof getBookingByIdParamsSchema>;

export const getBookingByIdQuerySchema = z.object({}).strict();
export type GetBookingByIdQueryInput = z.infer<typeof getBookingByIdQuerySchema>;

export const cancelBookingParamsSchema = z
  .object({
    id: z.string().uuid('ID đặt phòng không đúng định dạng UUID'),
  })
  .strict();

export type CancelBookingParamsInput = z.infer<typeof cancelBookingParamsSchema>;

export const cancelBookingQuerySchema = z.object({}).strict();
export type CancelBookingQueryInput = z.infer<typeof cancelBookingQuerySchema>;

export const cancelBookingBodySchema = z.object({}).strict();
export type CancelBookingBodyInput = z.infer<typeof cancelBookingBodySchema>;

export const rescheduleBookingParamsSchema = z
  .object({
    id: z.string().uuid('ID đặt phòng không đúng định dạng UUID'),
  })
  .strict();

export type RescheduleBookingParamsInput = z.infer<typeof rescheduleBookingParamsSchema>;

export const rescheduleBookingQuerySchema = z.object({}).strict();
export type RescheduleBookingQueryInput = z.infer<typeof rescheduleBookingQuerySchema>;

export const rescheduleBookingBodySchema = z
  .object({
    startTime: z.string().datetime({
      offset: true,
      message: 'Thời gian bắt đầu không đúng định dạng ISO 8601',
    }),
    endTime: z.string().datetime({
      offset: true,
      message: 'Thời gian kết thúc không đúng định dạng ISO 8601',
    }),
    roomId: z.string().uuid('ID phòng không đúng định dạng UUID').optional(),
    note: noteSchema.optional(),
  })
  .strict();

export type RescheduleBookingBodyInput = z.infer<typeof rescheduleBookingBodySchema>;

export const intervalWeeksSchema = z
  .number({ message: 'Tần suất lặp phải là 1 hoặc 2 tuần' })
  .int('Tần suất lặp phải là số nguyên')
  .refine((v): v is SeriesIntervalWeeks => v === 1 || v === 2, {
    message: 'Tần suất lặp chỉ hỗ trợ hằng tuần (1) hoặc mỗi 2 tuần (2)',
  });

export const occurrencesSchema = z
  .number({ message: 'Số buổi đặt định kỳ phải từ 2 đến 8 buổi' })
  .int('Số buổi phải là số nguyên')
  .min(SERIES_MIN_OCCURRENCES, `Chuỗi đặt định kỳ phải có ít nhất ${SERIES_MIN_OCCURRENCES} buổi`)
  .max(SERIES_MAX_OCCURRENCES, `Chuỗi đặt định kỳ tối đa ${SERIES_MAX_OCCURRENCES} buổi`);

export const conflictModeSchema = z.enum(SERIES_CONFLICT_MODES).default('ALL_OR_NOTHING');

export const timeOfDaySchema = (label: string) =>
  z
    .string({ message: `${label} không được để trống` })
    .regex(/^([01]\d|2[0-3]):(00|30)$/, `${label} phải có định dạng HH:mm theo mốc 30 phút`);

export const dayOffsetSchema = z
  .number({ message: 'Số ngày dịch chuyển không hợp lệ' })
  .int('Số ngày dịch chuyển phải là số nguyên')
  .min(-30, 'Chỉ được dịch chuyển tối đa ±30 ngày')
  .max(30, 'Chỉ được dịch chuyển tối đa ±30 ngày')
  .default(0);

export const previewBookingSeriesSchema = z
  .object({
    roomId: z.string().uuid('ID phòng không đúng định dạng UUID'),
    startTime: z.string().datetime({
      offset: true,
      message: 'Thời gian bắt đầu không đúng định dạng ISO 8601',
    }),
    endTime: z.string().datetime({
      offset: true,
      message: 'Thời gian kết thúc không đúng định dạng ISO 8601',
    }),
    intervalWeeks: intervalWeeksSchema,
    occurrences: occurrencesSchema,
  })
  .strict();

export type PreviewBookingSeriesInput = z.infer<typeof previewBookingSeriesSchema>;

export const createBookingSeriesSchema = z
  .object({
    roomId: z.string().uuid('ID phòng không đúng định dạng UUID'),
    startTime: z.string().datetime({
      offset: true,
      message: 'Thời gian bắt đầu không đúng định dạng ISO 8601',
    }),
    endTime: z.string().datetime({
      offset: true,
      message: 'Thời gian kết thúc không đúng định dạng ISO 8601',
    }),
    intervalWeeks: intervalWeeksSchema,
    occurrences: occurrencesSchema,
    conflictMode: conflictModeSchema,
    note: noteSchema.default(null),
  })
  .strict();

export type CreateBookingSeriesInput = z.infer<typeof createBookingSeriesSchema>;

export const bookingSeriesParamsSchema = z
  .object({
    seriesId: z.string().uuid('ID chuỗi đặt phòng không đúng định dạng UUID'),
  })
  .strict();

export type BookingSeriesParamsInput = z.infer<typeof bookingSeriesParamsSchema>;

export const bookingSeriesEmptyQuerySchema = z.object({}).strict();
export const bookingSeriesEmptyBodySchema = z.object({}).strict();

export const rescheduleBookingSeriesBodySchema = z
  .object({
    dayOffset: dayOffsetSchema,
    startTimeOfDay: timeOfDaySchema('Giờ bắt đầu'),
    endTimeOfDay: timeOfDaySchema('Giờ kết thúc'),
    roomId: z.string().uuid('ID phòng không đúng định dạng UUID').optional(),
    note: noteSchema.optional(),
  })
  .strict();

export type RescheduleBookingSeriesBodyInput = z.infer<typeof rescheduleBookingSeriesBodySchema>;
