import { BookingStatus, PaymentStatus, PaymentMethod, Role } from '@prisma/client';
import type { SeriesIntervalWeeks, SeriesOccurrenceStatus } from '../utils/booking-series.util.js';

export const BLOCKING_BOOKING_STATUSES: readonly BookingStatus[] = [
  BookingStatus.CONFIRMED,
] as const;

export interface BookingRoomDto {
  id: string;
  name: string;
}

export type BookingRoomUnavailableCause = 'CLOSURE' | 'ROOM_MAINTENANCE' | 'ROOM_ARCHIVED';

/** CWB-89: bank transfer details shown on CONFIRMED + UNPAID bookings when configured. */
export interface PaymentInstructionsDto {
  bankName: string;
  accountNumber: string;
  accountName: string;
  /** Transfer content customers must use: the booking code. */
  transferContent: string;
  /** Server-calculated total, decimal string. */
  amount: string;
}

export interface BookingResponseDto {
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
  paidAt?: Date | null;
  paymentInstructions?: PaymentInstructionsDto | null;
  cancellationReason?: string | null;
  cancelledAt?: Date | null;
  cancelledBy?: Role | null;
  refundedAmount?: string;
  isNewlyCancelled?: boolean;
  roomUnavailable?: boolean;
  roomUnavailableReason?: string | null;
  roomUnavailableCause?: BookingRoomUnavailableCause | null;
  isOngoing?: boolean;
  seriesId?: string | null;
  seriesIndex?: number | null;
  seriesCount?: number | null;
  seriesIntervalWeeks?: number | null;
}

export interface SeriesOccurrencePreviewDto {
  seriesIndex: number;
  startTime: Date;
  endTime: Date;
  status: SeriesOccurrenceStatus;
  reason: string | null;
  estimatedAmount: string | null;
}

export interface BookingSeriesPreviewResponseDto {
  room: {
    id: string;
    name: string;
    pricePerHour: string;
  };
  intervalWeeks: SeriesIntervalWeeks;
  requestedOccurrences: number;
  maxAdvanceDays: number;
  hasOutOfHorizon: boolean;
  occurrences: SeriesOccurrencePreviewDto[];
  summary: {
    totalRequested: number;
    availableCount: number;
    conflictCount: number;
    outOfHorizonCount: number;
    canCreateAllOrNothing: boolean;
    canCreateSkipConflicts: boolean;
    estimatedTotalAmount: string;
  };
}

export interface BookingSeriesSummaryDto {
  totalCreated: number;
  confirmedCount: number;
  cancelledCount: number;
  completedCount: number;
  noShowCount: number;
  paidCount: number;
  unpaidCount: number;
  totalAmount: string;
}

export interface BookingSeriesDetailDto {
  id: string;
  room: BookingRoomDto;
  intervalWeeks: number;
  requestedOccurrences: number;
  anchorStartTime: Date;
  anchorEndTime: Date;
  createdAt: Date;
  bookings: BookingResponseDto[];
  summary: BookingSeriesSummaryDto;
}

export interface SeriesSkippedBookingDto {
  bookingId: string;
  bookingCode: string;
  seriesIndex: number | null;
  startTime: Date;
  endTime: Date;
  status: BookingStatus;
  paymentStatus: PaymentStatus;
  reason: string;
}

export interface CancelBookingSeriesResponseDto {
  series: BookingSeriesDetailDto;
  cancelledBookings: BookingResponseDto[];
  skippedBookings: SeriesSkippedBookingDto[];
}

export interface RescheduleBookingSeriesResponseDto {
  series: BookingSeriesDetailDto;
  rescheduledBookings: BookingResponseDto[];
  skippedBookings: SeriesSkippedBookingDto[];
}

export interface FutureBookingWarningItem {
  bookingCode: string;
  startTime: string;
  endTime: string;
}

export interface FutureBookingWarningDetails {
  /** Includes ongoing and upcoming blocking bookings; legacy API name retained. */
  futureBookingCount: number;
  bookings: FutureBookingWarningItem[];
}

export const BOOKING_HISTORY_VIEWS = ['ALL', 'UPCOMING', 'COMPLETED', 'CANCELLED'] as const;
export type BookingHistoryView = (typeof BOOKING_HISTORY_VIEWS)[number];

export interface FindUserBookingsFilter {
  page: number;
  limit: number;
  view: BookingHistoryView;
}

export interface GetBookingsResponseData {
  items: BookingResponseDto[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}
