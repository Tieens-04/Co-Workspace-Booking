import { apiClient } from './api';
import {
  GetAdminBookingsParams,
  AdminBookingsApiResponse,
  CreateAdminCustomerBookingPayload,
  CreateGuestBookingPayload,
  AdminGuestBookingApiResponse,
  ConfirmPaymentPayload,
  ConfirmPaymentApiResponse,
  AdminCancelBookingPayload,
  AdminCancelBookingApiResponse,
  AdminCompleteBookingApiResponse,
  AdminNoShowBookingApiResponse,
  GetAdminRevenueParams,
  AdminRevenueApiResponse,
  RefundBookingPayload,
  AdminRefundBookingApiResponse,
  AdminRescheduleBookingPayload,
  AdminRescheduleBookingApiResponse,
  CreateAdminCustomerBookingSeriesPayload,
  CreateAdminGuestBookingSeriesPayload,
  AdminBookingSeriesApiResponse,
  AdminCancelBookingSeriesPayload,
  AdminCancelBookingSeriesApiResponse,
  AdminRescheduleBookingSeriesPayload,
  AdminRescheduleBookingSeriesApiResponse,
} from '../types/admin-booking';
import type { PreviewBookingSeriesPayload, PreviewBookingSeriesResponse } from '../types/booking';

export const adminBookingApi = {
  checkInBooking: async (
    bookingId: string,
    signal?: AbortSignal,
  ): Promise<AdminCompleteBookingApiResponse> => {
    const response = await apiClient.patch<AdminCompleteBookingApiResponse>(
      `/admin/bookings/${bookingId}/check-in`,
      {},
      { signal },
    );
    return response.data;
  },
  getBookings: async (
    params?: GetAdminBookingsParams,
    signal?: AbortSignal,
  ): Promise<AdminBookingsApiResponse> => {
    const response = await apiClient.get<AdminBookingsApiResponse>('/admin/bookings', {
      params,
      signal,
    });
    return response.data;
  },

  createCustomerBooking: async (
    payload: CreateAdminCustomerBookingPayload,
    signal?: AbortSignal,
    idempotencyKey?: string,
  ): Promise<AdminGuestBookingApiResponse> => {
    const response = await apiClient.post<AdminGuestBookingApiResponse>(
      '/admin/bookings',
      payload,
      {
        signal,
        headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
      },
    );
    return response.data;
  },

  createGuestBooking: async (
    payload: CreateGuestBookingPayload,
    signal?: AbortSignal,
    idempotencyKey?: string,
  ): Promise<AdminGuestBookingApiResponse> => {
    const response = await apiClient.post<AdminGuestBookingApiResponse>(
      '/admin/bookings/guest',
      payload,
      {
        signal,
        headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
      },
    );
    return response.data;
  },

  recordRefund: async (
    bookingId: string,
    payload: RefundBookingPayload,
    signal?: AbortSignal,
  ): Promise<AdminRefundBookingApiResponse> => {
    const response = await apiClient.post<AdminRefundBookingApiResponse>(
      `/admin/bookings/${bookingId}/refund`,
      payload,
      { signal },
    );
    return response.data;
  },

  confirmPayment: async (
    bookingId: string,
    payload: ConfirmPaymentPayload,
    signal?: AbortSignal,
  ): Promise<ConfirmPaymentApiResponse> => {
    const response = await apiClient.patch<ConfirmPaymentApiResponse>(
      `/admin/bookings/${bookingId}/payment`,
      payload,
      {
        signal,
      },
    );
    return response.data;
  },

  cancelBooking: async (
    bookingId: string,
    payload: AdminCancelBookingPayload,
    signal?: AbortSignal,
  ): Promise<AdminCancelBookingApiResponse> => {
    const response = await apiClient.patch<AdminCancelBookingApiResponse>(
      `/admin/bookings/${bookingId}/cancel`,
      payload,
      {
        signal,
      },
    );
    return response.data;
  },

  completeBooking: async (
    bookingId: string,
    signal?: AbortSignal,
  ): Promise<AdminCompleteBookingApiResponse> => {
    const response = await apiClient.patch<AdminCompleteBookingApiResponse>(
      `/admin/bookings/${bookingId}/complete`,
      {},
      {
        signal,
      },
    );
    return response.data;
  },

  markNoShow: async (
    bookingId: string,
    signal?: AbortSignal,
  ): Promise<AdminNoShowBookingApiResponse> => {
    const response = await apiClient.patch<AdminNoShowBookingApiResponse>(
      `/admin/bookings/${bookingId}/no-show`,
      {},
      {
        signal,
      },
    );
    return response.data;
  },

  rescheduleBooking: async (
    bookingId: string,
    payload: AdminRescheduleBookingPayload,
    signal?: AbortSignal,
  ): Promise<AdminRescheduleBookingApiResponse> => {
    const response = await apiClient.patch<AdminRescheduleBookingApiResponse>(
      `/admin/bookings/${bookingId}`,
      payload,
      { signal },
    );
    return response.data;
  },

  getRevenue: async (
    params?: GetAdminRevenueParams,
    signal?: AbortSignal,
  ): Promise<AdminRevenueApiResponse> => {
    const response = await apiClient.get<AdminRevenueApiResponse>('/admin/revenue', {
      params,
      signal,
    });
    return response.data;
  },

  previewBookingSeries: async (
    payload: PreviewBookingSeriesPayload,
    signal?: AbortSignal,
  ): Promise<PreviewBookingSeriesResponse> => {
    const response = await apiClient.post<PreviewBookingSeriesResponse>(
      '/admin/bookings/series/preview',
      payload,
      { signal },
    );
    return response.data;
  },

  createCustomerBookingSeries: async (
    payload: CreateAdminCustomerBookingSeriesPayload,
    signal?: AbortSignal,
    idempotencyKey?: string,
  ): Promise<AdminBookingSeriesApiResponse> => {
    const response = await apiClient.post<AdminBookingSeriesApiResponse>(
      '/admin/bookings/series',
      payload,
      {
        signal,
        headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
      },
    );
    return response.data;
  },

  createGuestBookingSeries: async (
    payload: CreateAdminGuestBookingSeriesPayload,
    signal?: AbortSignal,
    idempotencyKey?: string,
  ): Promise<AdminBookingSeriesApiResponse> => {
    const response = await apiClient.post<AdminBookingSeriesApiResponse>(
      '/admin/bookings/guest/series',
      payload,
      {
        signal,
        headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
      },
    );
    return response.data;
  },

  getBookingSeriesById: async (
    seriesId: string,
    signal?: AbortSignal,
  ): Promise<AdminBookingSeriesApiResponse> => {
    const response = await apiClient.get<AdminBookingSeriesApiResponse>(
      `/admin/bookings/series/${seriesId}`,
      { signal },
    );
    return response.data;
  },

  downloadBookingSeriesIcs: async (seriesId: string, signal?: AbortSignal): Promise<Blob> => {
    const response = await apiClient.get<Blob>(`/admin/bookings/series/${seriesId}/calendar.ics`, {
      responseType: 'blob',
      signal,
    });
    return response.data;
  },

  cancelBookingSeries: async (
    seriesId: string,
    payload: AdminCancelBookingSeriesPayload,
    signal?: AbortSignal,
  ): Promise<AdminCancelBookingSeriesApiResponse> => {
    const response = await apiClient.patch<AdminCancelBookingSeriesApiResponse>(
      `/admin/bookings/series/${seriesId}/cancel`,
      payload,
      { signal },
    );
    return response.data;
  },

  rescheduleBookingSeries: async (
    seriesId: string,
    payload: AdminRescheduleBookingSeriesPayload,
    signal?: AbortSignal,
  ): Promise<AdminRescheduleBookingSeriesApiResponse> => {
    const response = await apiClient.patch<AdminRescheduleBookingSeriesApiResponse>(
      `/admin/bookings/series/${seriesId}`,
      payload,
      { signal },
    );
    return response.data;
  },
};
