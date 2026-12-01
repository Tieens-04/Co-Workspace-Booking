import { BookingStatus, RoomStatus } from '@prisma/client';
import { RoomAvailabilitySlotDto } from './room.type.js';

export const DASHBOARD_PERIODS = ['day', 'week', 'month', 'custom'] as const;
export type DashboardPeriodType = (typeof DASHBOARD_PERIODS)[number];

export interface DashboardKpiFilter {
  date?: string;
  period?: DashboardPeriodType;
  startDate?: string;
  endDate?: string;
}

export type DashboardTrendsFilter = DashboardKpiFilter;

export interface DashboardKpiPeriodInfo {
  type: DashboardPeriodType;
  date: string;
  startDate: string;
  endDate: string;
  rangeStartDate?: string;
  rangeEndDate?: string;
}

export interface DashboardStatusBreakdown {
  confirmed: number;
  completed: number;
  cancelled: number;
  noShow: number;
}

export interface DashboardKpiResponseDto {
  period: DashboardKpiPeriodInfo;
  todayBookingsCount: number;
  periodBookingsCount: number;
  occupancyRate: number;
  /** AVAILABLE room-time within the period since creation; fractional minutes are preserved. */
  totalRoomMinutes: number;
  /** CONFIRMED/COMPLETED minutes intersecting the same AVAILABLE room-time. */
  bookedMinutes: number;
  actualRevenue: string;
  potentialRevenue: string;
  unpaidRevenue: string;
  statusBreakdown: DashboardStatusBreakdown;
  paidBookingsCount: number;
  unpaidBookingsCount: number;
}

export type DashboardScheduleSlotDto = RoomAvailabilitySlotDto;

export interface DashboardScheduleBookingDto {
  id: string;
  bookingCode: string;
  startTime: Date;
  endTime: Date;
  status: BookingStatus;
  customerName: string;
}

export interface DashboardRoomScheduleDto {
  id: string;
  name: string;
  capacity: number;
  pricePerHour: string;
  status: RoomStatus;
  slots: DashboardScheduleSlotDto[];
  bookings: DashboardScheduleBookingDto[];
}

export interface DashboardScheduleResponseDto {
  date: string;
  rooms: DashboardRoomScheduleDto[];
  /** Counts over all rooms, independent of the page. */
  summary: { totalRooms: number; availableRooms: number; maintenanceRooms: number };
  /** CWB-57: rooms are paginated; `total` counts all rooms. */
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

export interface DashboardScheduleFilter {
  date?: string;
  page?: number;
  limit?: number;
}

export interface DashboardTrendsSummaryDto {
  totalBookings: number;
  actualRevenue: string;
  potentialRevenue: string;
  unpaidRevenue: string;
  occupancyRate: number;
  totalRoomMinutes: number;
  bookedMinutes: number;
  confirmed: number;
  completed: number;
  cancelled: number;
  noShow: number;
  cancelRate: number;
  noShowRate: number;
}

export interface DashboardDailyTrendPointDto {
  date: string;
  actualRevenue: string;
  bookings: number;
  occupancyRate: number;
  bookedMinutes: number;
  totalRoomMinutes: number;
  cancelled: number;
  noShow: number;
}

export interface DashboardRoomBreakdownItemDto {
  roomId: string;
  roomName: string;
  status: RoomStatus;
  bookings: number;
  actualRevenue: string;
  occupancyRate: number;
  bookedMinutes: number;
  totalRoomMinutes: number;
  cancelled: number;
  noShow: number;
}

export interface DashboardPeakHoursDto {
  days: number[];
  slots: string[];
  matrix: number[][];
  maxCount: number;
}

export interface DashboardTrendsResponseDto {
  period: DashboardKpiPeriodInfo;
  summary: DashboardTrendsSummaryDto;
  dailySeries: DashboardDailyTrendPointDto[];
  roomBreakdown: DashboardRoomBreakdownItemDto[];
  peakHours: DashboardPeakHoursDto;
}
