import { ApiResponse, PaginationMeta } from './room';

export interface CreateBookingPayload {
  roomId: string;
  startTime: string;
  endTime: string;
  note?: string | null;
}

export interface BookingRoomDto {
  id: string;
  name: string;
}

export type BookingRoomUnavailableCause = 'CLOSURE' | 'ROOM_MAINTENANCE' | 'ROOM_ARCHIVED';

/** CWB-89: bank transfer details for a CONFIRMED + UNPAID booking (server-calculated amount). */
export interface PaymentInstructions {
  bankName: string;
  accountNumber: string;
  accountName: string;
  transferContent: string;
  amount: string;
}

export interface BookingResult {
  id: string;
  bookingCode: string;
  room: BookingRoomDto;
  startTime: string;
  endTime: string;
  totalAmount: string;
  checkedInAt: string | null;
  attendanceTrackingEnabled: boolean;
  note: string | null;
  status: string;
  paymentStatus: string;
  paymentMethod: string | null;
  paidAt?: string | null;
  paymentInstructions?: PaymentInstructions | null;
  cancellationReason?: string | null;
  cancelledAt?: string | null;
  cancelledBy?: 'CUSTOMER' | 'ADMIN' | null;
  refundedAmount?: string;
  roomUnavailable?: boolean;
  roomUnavailableReason?: string | null;
  roomUnavailableCause?: BookingRoomUnavailableCause | null;
  isOngoing?: boolean;
  seriesId?: string | null;
  seriesIndex?: number | null;
  seriesCount?: number | null;
  seriesIntervalWeeks?: number | null;
}

export type SeriesIntervalWeeks = 1 | 2;
export type SeriesConflictMode = 'ALL_OR_NOTHING' | 'SKIP_CONFLICTS';
export type SeriesOccurrenceStatus =
  'AVAILABLE' | 'BOOKING_CONFLICT' | 'ROOM_CLOSED' | 'OUT_OF_HORIZON';

export interface PreviewBookingSeriesPayload {
  roomId: string;
  startTime: string;
  endTime: string;
  intervalWeeks: SeriesIntervalWeeks;
  occurrences: number;
}

export interface SeriesOccurrencePreview {
  seriesIndex: number;
  startTime: string;
  endTime: string;
  status: SeriesOccurrenceStatus;
  reason: string | null;
  estimatedAmount: string | null;
}

export interface BookingSeriesPreviewResult {
  room: {
    id: string;
    name: string;
    pricePerHour: string;
  };
  intervalWeeks: SeriesIntervalWeeks;
  requestedOccurrences: number;
  maxAdvanceDays: number;
  hasOutOfHorizon: boolean;
  occurrences: SeriesOccurrencePreview[];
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

export interface CreateBookingSeriesPayload extends PreviewBookingSeriesPayload {
  conflictMode: SeriesConflictMode;
  note?: string | null;
}

export interface BookingSeriesSummary {
  totalCreated: number;
  confirmedCount: number;
  cancelledCount: number;
  completedCount: number;
  noShowCount: number;
  paidCount: number;
  unpaidCount: number;
  totalAmount: string;
}

export interface BookingSeriesDetail {
  id: string;
  room: BookingRoomDto;
  intervalWeeks: number;
  requestedOccurrences: number;
  anchorStartTime: string;
  anchorEndTime: string;
  createdAt: string;
  bookings: BookingResult[];
  summary: BookingSeriesSummary;
}

export interface SeriesSkippedBooking {
  bookingId: string;
  bookingCode: string;
  seriesIndex: number | null;
  startTime: string;
  endTime: string;
  status: string;
  paymentStatus: string;
  reason: string;
}

export interface CancelBookingSeriesResult {
  series: BookingSeriesDetail;
  cancelledBookings: BookingResult[];
  skippedBookings: SeriesSkippedBooking[];
}

export interface RescheduleBookingSeriesPayload {
  dayOffset: number;
  startTimeOfDay: string;
  endTimeOfDay: string;
  roomId?: string;
  note?: string | null;
}

export interface RescheduleBookingSeriesResult {
  series: BookingSeriesDetail;
  rescheduledBookings: BookingResult[];
  skippedBookings: SeriesSkippedBooking[];
}

export type CreateBookingResponse = ApiResponse<BookingResult>;

export type BookingHistoryView = 'ALL' | 'UPCOMING' | 'COMPLETED' | 'CANCELLED';

export interface GetBookingsParams {
  page?: number;
  limit?: number;
  view?: BookingHistoryView;
}

export interface GetBookingsResponseData {
  items: BookingResult[];
  pagination: PaginationMeta;
}

export type GetBookingsResponse = ApiResponse<GetBookingsResponseData>;
export type GetBookingDetailResponse = ApiResponse<BookingResult>;
export type CancelBookingResponse = ApiResponse<BookingResult>;
export interface RescheduleBookingPayload {
  startTime: string;
  endTime: string;
  roomId?: string;
  note?: string | null;
}

export type RescheduleBookingResponse = ApiResponse<BookingResult>;

export interface VnpayPaymentIntentResult {
  paymentUrl: string;
  txnRef: string;
  amount: string;
  expiresAt: string;
  reused: boolean;
}

export type PaymentIntentStatus = 'PENDING' | 'SUCCEEDED' | 'FAILED' | 'CANCELLED';

export interface VerifyVnpayReturnResult {
  bookingId: string;
  bookingCode: string;
  bookingStatus: string;
  paymentStatus: string;
  paymentMethod: string | null;
  paidAt: string | null;
  intentStatus: PaymentIntentStatus;
  responseCode: string;
}

export type CreateVnpayPaymentIntentResponse = ApiResponse<VnpayPaymentIntentResult>;
export type VerifyVnpayReturnResponse = ApiResponse<VerifyVnpayReturnResult>;
export type PreviewBookingSeriesResponse = ApiResponse<BookingSeriesPreviewResult>;
export type CreateBookingSeriesResponse = ApiResponse<BookingSeriesDetail>;
export type GetBookingSeriesDetailResponse = ApiResponse<BookingSeriesDetail>;
export type CancelBookingSeriesResponse = ApiResponse<CancelBookingSeriesResult>;
export type RescheduleBookingSeriesResponse = ApiResponse<RescheduleBookingSeriesResult>;
