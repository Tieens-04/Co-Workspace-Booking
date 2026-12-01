import {
  AdminDashboardRepositoryContract,
  adminDashboardRepository as defaultRepo,
} from '../repositories/admin-dashboard.repository.js';
import {
  DashboardKpiFilter,
  DashboardKpiResponseDto,
  DashboardScheduleFilter,
  DashboardScheduleResponseDto,
  DashboardTrendsFilter,
  DashboardTrendsResponseDto,
} from '../types/admin-dashboard.type.js';
import { getDayBounds } from '../utils/room-availability.util.js';
import {
  getVietnamTodayString,
  listVietnamDates,
  resolveDashboardRange,
} from '../utils/dashboard-date.util.js';
import { toOccupancyRate } from '../utils/dashboard-occupancy.util.js';

export class AdminDashboardService {
  constructor(private readonly repo: AdminDashboardRepositoryContract = defaultRepo) {}

  async getDashboardKpi(
    filter: DashboardKpiFilter,
    now: Date = new Date(),
  ): Promise<DashboardKpiResponseDto> {
    const todayStr = getVietnamTodayString(now);
    const { dayStart: todayStart, dayEnd: todayEnd } = getDayBounds(todayStr);
    const range = resolveDashboardRange(filter, now);

    // CWB-57: evaluate only the windows this KPI reads (the period and today), not the table.
    await this.repo.evaluateNoShowBookings(now, { from: range.startDate, to: range.endDate });
    if (todayStart < range.startDate || todayEnd > range.endDate) {
      await this.repo.evaluateNoShowBookings(now, { from: todayStart, to: todayEnd });
    }

    const raw = await this.repo.getKpiData({
      startDate: range.startDate,
      endDate: range.endDate,
      todayStart,
      todayEnd,
    });

    const occupancyRate = toOccupancyRate(raw.bookedMinutes, raw.totalPeriodRoomMinutes);

    return {
      period: {
        type: range.periodType,
        date: range.anchorDateStr,
        startDate: range.startDate.toISOString(),
        endDate: range.endDate.toISOString(),
        rangeStartDate: range.startDateStr,
        rangeEndDate: range.endDateStr,
      },
      todayBookingsCount: raw.todayBookingsCount,
      periodBookingsCount: raw.periodBookingsCount,
      occupancyRate,
      totalRoomMinutes: raw.totalPeriodRoomMinutes,
      bookedMinutes: raw.bookedMinutes,
      actualRevenue: raw.actualRevenue,
      potentialRevenue: raw.potentialRevenue,
      unpaidRevenue: raw.unpaidRevenue,
      statusBreakdown: raw.statusBreakdown,
      paidBookingsCount: raw.paidBookingsCount,
      unpaidBookingsCount: raw.unpaidBookingsCount,
    };
  }

  async getDashboardTrends(
    filter: DashboardTrendsFilter,
    now: Date = new Date(),
  ): Promise<DashboardTrendsResponseDto> {
    const range = resolveDashboardRange(filter, now);
    await this.repo.evaluateNoShowBookings(now, { from: range.startDate, to: range.endDate });

    const dates = listVietnamDates(range.startDateStr, range.endDateStr);
    const raw = await this.repo.getTrendsData({
      startDate: range.startDate,
      endDate: range.endDate,
      dates,
    });

    return {
      period: {
        type: range.periodType,
        date: range.anchorDateStr,
        startDate: range.startDate.toISOString(),
        endDate: range.endDate.toISOString(),
        rangeStartDate: range.startDateStr,
        rangeEndDate: range.endDateStr,
      },
      ...raw,
    };
  }

  async getDashboardSchedule(
    filter: DashboardScheduleFilter,
    now: Date = new Date(),
  ): Promise<DashboardScheduleResponseDto> {
    const todayStr = getVietnamTodayString(now);
    const dateStr = filter.date || todayStr;
    const { dayStart, dayEnd } = getDayBounds(dateStr);
    await this.repo.evaluateNoShowBookings(now, { from: dayStart, to: dayEnd });

    return this.repo.getScheduleData(dateStr, filter.page ?? 1, filter.limit ?? 20);
  }
}

export const adminDashboardService = new AdminDashboardService();
