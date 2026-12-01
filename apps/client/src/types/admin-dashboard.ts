import { RoomAvailabilitySlot } from './room';

export const DASHBOARD_PERIODS = ['day', 'week', 'month', 'custom'] as const;
export type DashboardPeriodType = (typeof DASHBOARD_PERIODS)[number];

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

export interface DashboardKpiData {
  period: DashboardKpiPeriodInfo;
  todayBookingsCount: number;
  periodBookingsCount: number;
  occupancyRate: number;
  totalRoomMinutes: number;
  bookedMinutes: number;
  actualRevenue: string;
  potentialRevenue: string;
  unpaidRevenue: string;
  statusBreakdown: DashboardStatusBreakdown;
  paidBookingsCount: number;
  unpaidBookingsCount: number;
}

export type DashboardScheduleSlot = RoomAvailabilitySlot;

export interface DashboardScheduleBooking {
  id: string;
  bookingCode: string;
  startTime: string;
  endTime: string;
  status: string;
  customerName: string;
}

export interface DashboardRoomSchedule {
  id: string;
  name: string;
  capacity: number;
  pricePerHour: string;
  status: 'AVAILABLE' | 'MAINTENANCE';
  slots: DashboardScheduleSlot[];
  bookings: DashboardScheduleBooking[];
}

export interface DashboardScheduleData {
  date: string;
  rooms: DashboardRoomSchedule[];
  /** Counts over all rooms, independent of the page (CWB-57). */
  summary: { totalRooms: number; availableRooms: number; maintenanceRooms: number };
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

export interface DashboardTrendsSummary {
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

export interface DashboardDailyTrendPoint {
  date: string;
  actualRevenue: string;
  bookings: number;
  occupancyRate: number;
  bookedMinutes: number;
  totalRoomMinutes: number;
  cancelled: number;
  noShow: number;
}

export interface DashboardRoomBreakdownItem {
  roomId: string;
  roomName: string;
  status: 'AVAILABLE' | 'MAINTENANCE' | 'ARCHIVED';
  bookings: number;
  actualRevenue: string;
  occupancyRate: number;
  bookedMinutes: number;
  totalRoomMinutes: number;
  cancelled: number;
  noShow: number;
}

export interface DashboardPeakHours {
  days: number[];
  slots: string[];
  matrix: number[][];
  maxCount: number;
}

export interface DashboardTrendsData {
  period: DashboardKpiPeriodInfo;
  summary: DashboardTrendsSummary;
  dailySeries: DashboardDailyTrendPoint[];
  roomBreakdown: DashboardRoomBreakdownItem[];
  peakHours: DashboardPeakHours;
}
