import { z } from 'zod';
import { DASHBOARD_PERIODS } from '../types/admin-dashboard.type.js';
import { countInclusiveDays, MAX_DASHBOARD_TREND_DAYS } from '../utils/dashboard-date.util.js';
import { isValidCalendarDate, MYSQL_INT_MAX, positiveIntSchema } from './room.validator.js';

export const DEFAULT_SCHEDULE_ROOMS_PER_PAGE = 20;
export const MAX_SCHEDULE_ROOMS_PER_PAGE = 50;

const calendarDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày phải có định dạng YYYY-MM-DD')
  .refine(isValidCalendarDate, 'Ngày phải là ngày thực tế hợp lệ');

const dashboardRangeQuerySchema = z
  .object({
    date: calendarDateSchema.optional(),
    period: z.enum(DASHBOARD_PERIODS).default('day'),
    startDate: calendarDateSchema.optional(),
    endDate: calendarDateSchema.optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.period === 'custom') {
      if (!data.startDate) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'startDate là bắt buộc khi period=custom',
          path: ['startDate'],
        });
      }
      if (!data.endDate) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'endDate là bắt buộc khi period=custom',
          path: ['endDate'],
        });
      }
      if (data.startDate && data.endDate) {
        if (data.startDate > data.endDate) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: 'startDate không được lớn hơn endDate',
            path: ['startDate'],
          });
          return;
        }
        if (countInclusiveDays(data.startDate, data.endDate) > MAX_DASHBOARD_TREND_DAYS) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `Khoảng thời gian tối đa là ${MAX_DASHBOARD_TREND_DAYS} ngày`,
            path: ['endDate'],
          });
        }
      }
      return;
    }

    if (data.startDate !== undefined || data.endDate !== undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'startDate và endDate chỉ được dùng khi period=custom',
        path: [data.startDate !== undefined ? 'startDate' : 'endDate'],
      });
    }
  });

export const getDashboardKpiQuerySchema = dashboardRangeQuerySchema;
export const getDashboardTrendsQuerySchema = dashboardRangeQuerySchema;

export const getDashboardScheduleQuerySchema = z
  .object({
    date: calendarDateSchema.optional(),
    // CWB-57: the schedule is paginated by room so large catalogs stay bounded.
    page: positiveIntSchema('page').default(1),
    limit: positiveIntSchema('limit')
      .refine(
        (n) => n >= 1 && n <= MAX_SCHEDULE_ROOMS_PER_PAGE,
        `limit phải từ 1 đến ${MAX_SCHEDULE_ROOMS_PER_PAGE}`,
      )
      .default(DEFAULT_SCHEDULE_ROOMS_PER_PAGE),
  })
  .strict()
  .refine((data) => (data.page - 1) * data.limit <= MYSQL_INT_MAX, {
    message: 'page và limit tạo offset vượt quá giới hạn cho phép',
    path: ['page'],
  });

export type GetDashboardKpiQuery = z.infer<typeof getDashboardKpiQuerySchema>;
export type GetDashboardTrendsQuery = z.infer<typeof getDashboardTrendsQuerySchema>;
export type GetDashboardScheduleQuery = z.infer<typeof getDashboardScheduleQuerySchema>;
