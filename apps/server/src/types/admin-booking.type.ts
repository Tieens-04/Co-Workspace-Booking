import { BookingStatus, PaymentMethod, PaymentStatus, Role } from '@prisma/client';
import {
  BookingRoomDto,
  BookingRoomUnavailableCause,
  BookingSeriesSummaryDto,
  SeriesSkippedBookingDto,
} from './booking.type.js';

export interface AdminRefundDto {
  id: string;
  amount: string;
  method: PaymentMethod;
  reason: string;
  actorId: string;
  createdAt: Date;
}

export interface RecordRefundRepoInput {
  amount: number | string;
  method: PaymentMethod;
  reason: string;
}

export interface AdminRescheduleBookingRepoInput {
  startTime: string;
  endTime: string;
  roomId?: string;
  reason: string;
  note?: string | null;
  acknowledgePriceDelta?: boolean;
}

export type AdminCustomerKind = 'USER' | 'GUEST';

// Public admin projection: USER includes account email/id; GUEST omits both.
export interface AdminBookingCustomerDto {
  kind: AdminCustomerKind;
  name: string;
  phone: string | null;
  email?: string | null;
  id?: string | null;
}

export interface AdminBookingResponseDto {
  id: string;
  bookingCode: string;
  room: BookingRoomDto;
  startTime: Date;
  endTime: Date;
  checkedInAt: Date | null;
  attendanceTrackingEnabled: boolean;
  totalAmount: string;
  note: string | null;
  status: BookingStatus;
  paymentStatus: PaymentStatus;
  paymentMethod: PaymentMethod | null;
  cancellationReason?: string | null;
  cancelledAt?: Date | null;
  cancelledBy?: Role | null;
  refundedAmount: string;
  refunds?: AdminRefundDto[];
  isNewlyCancelled?: boolean;
  roomUnavailable?: boolean;
  roomUnavailableReason?: string | null;
  roomUnavailableCause?: BookingRoomUnavailableCause | null;
  seriesId?: string | null;
  seriesIndex?: number | null;
  seriesCount?: number | null;
  seriesIntervalWeeks?: number | null;
  customer: AdminBookingCustomerDto;
}

export interface AdminBookingSeriesDetailDto {
  id: string;
  room: BookingRoomDto;
  intervalWeeks: number;
  requestedOccurrences: number;
  anchorStartTime: Date;
  anchorEndTime: Date;
  createdAt: Date;
  customer: AdminBookingCustomerDto;
  bookings: AdminBookingResponseDto[];
  summary: BookingSeriesSummaryDto;
}

export interface AdminCancelBookingSeriesResponseDto {
  series: AdminBookingSeriesDetailDto;
  cancelledBookings: AdminBookingResponseDto[];
  skippedBookings: SeriesSkippedBookingDto[];
}

export interface AdminRescheduleBookingSeriesResponseDto {
  series: AdminBookingSeriesDetailDto;
  rescheduledBookings: AdminBookingResponseDto[];
  skippedBookings: SeriesSkippedBookingDto[];
}

export interface AdminRescheduleBookingSeriesRepoInput {
  dayOffset: number;
  startTimeOfDay: string;
  endTimeOfDay: string;
  roomId?: string;
  reason: string;
  note?: string | null;
  acknowledgePriceDelta?: boolean;
}

export interface FindAdminBookingsFilter {
  page: number;
  limit: number;
  bookingCode?: string;
  date?: string;
  from?: string;
  to?: string;
  roomId?: string;
  paymentStatus?: PaymentStatus;
  status?: BookingStatus;
  /** CWB-79: substring of the account email/name/phone or the guest name/phone. */
  customer?: string;
  /** CWB-91: filter CONFIRMED bookings impacted by closure or non-AVAILABLE room. */
  needsAttention?: boolean;
  /** CWB-100: filter CANCELLED bookings with PAID or PARTIALLY_REFUNDED paymentStatus. */
  needsRefund?: boolean;
}

export interface AdminBookingListResponseData {
  items: AdminBookingResponseDto[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export interface RevenuePeriodFilter {
  startDate?: string;
  endDate?: string;
  roomId?: string;
}

export interface AdminRevenueResponseDto {
  period: {
    startDate: string | null;
    endDate: string | null;
  };
  actualRevenue: string;
  potentialRevenue: string;
  unpaidRevenue: string;
  totalBookings: number;
  paidBookings: number;
  unpaidBookings: number;
  cancelledBookings: number;
}
