import { apiClient } from './api';
import {
  CancelBookingSeriesResponse,
  CreateBookingPayload,
  CreateBookingResponse,
  CreateBookingSeriesPayload,
  CreateBookingSeriesResponse,
  CreateVnpayPaymentIntentResponse,
  GetBookingSeriesDetailResponse,
  GetBookingsParams,
  GetBookingsResponse,
  GetBookingDetailResponse,
  PreviewBookingSeriesPayload,
  PreviewBookingSeriesResponse,
  RescheduleBookingPayload,
  RescheduleBookingResponse,
  RescheduleBookingSeriesPayload,
  RescheduleBookingSeriesResponse,
  VerifyVnpayReturnResponse,
} from '../types/booking';

export const bookingApi = {
  createBooking: async (
    payload: CreateBookingPayload,
    signal?: AbortSignal,
    idempotencyKey?: string,
  ): Promise<CreateBookingResponse> => {
    const response = await apiClient.post<CreateBookingResponse>('/bookings', payload, {
      signal,
      headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
    });
    return response.data;
  },

  getBookings: async (
    params?: GetBookingsParams,
    signal?: AbortSignal,
  ): Promise<GetBookingsResponse> => {
    const response = await apiClient.get<GetBookingsResponse>('/bookings', {
      params,
      signal,
    });
    return response.data;
  },

  getBookingById: async (id: string, signal?: AbortSignal): Promise<GetBookingDetailResponse> => {
    const response = await apiClient.get<GetBookingDetailResponse>(`/bookings/${id}`, {
      signal,
    });
    return response.data;
  },

  downloadBookingIcs: async (id: string, signal?: AbortSignal): Promise<Blob> => {
    const response = await apiClient.get<Blob>(`/bookings/${id}/calendar.ics`, {
      responseType: 'blob',
      signal,
    });
    return response.data;
  },

  rescheduleBooking: async (
    id: string,
    payload: RescheduleBookingPayload,
    signal?: AbortSignal,
  ): Promise<RescheduleBookingResponse> => {
    const response = await apiClient.patch<RescheduleBookingResponse>(`/bookings/${id}`, payload, {
      signal,
    });
    return response.data;
  },

  cancelBooking: async (id: string, signal?: AbortSignal): Promise<GetBookingDetailResponse> => {
    const response = await apiClient.patch<GetBookingDetailResponse>(
      `/bookings/${id}/cancel`,
      undefined,
      {
        signal,
      },
    );
    return response.data;
  },

  createVnpayPaymentIntent: async (
    id: string,
    signal?: AbortSignal,
  ): Promise<CreateVnpayPaymentIntentResponse> => {
    const response = await apiClient.post<CreateVnpayPaymentIntentResponse>(
      `/bookings/${id}/payment-intents`,
      undefined,
      { signal },
    );
    return response.data;
  },

  verifyVnpayReturn: async (
    params: Record<string, string>,
    signal?: AbortSignal,
  ): Promise<VerifyVnpayReturnResponse> => {
    const response = await apiClient.post<VerifyVnpayReturnResponse>(
      '/payments/vnpay/return',
      params,
      { signal },
    );
    return response.data;
  },

  previewBookingSeries: async (
    payload: PreviewBookingSeriesPayload,
    signal?: AbortSignal,
  ): Promise<PreviewBookingSeriesResponse> => {
    const response = await apiClient.post<PreviewBookingSeriesResponse>(
      '/bookings/series/preview',
      payload,
      { signal },
    );
    return response.data;
  },

  createBookingSeries: async (
    payload: CreateBookingSeriesPayload,
    signal?: AbortSignal,
    idempotencyKey?: string,
  ): Promise<CreateBookingSeriesResponse> => {
    const response = await apiClient.post<CreateBookingSeriesResponse>(
      '/bookings/series',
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
  ): Promise<GetBookingSeriesDetailResponse> => {
    const response = await apiClient.get<GetBookingSeriesDetailResponse>(
      `/bookings/series/${seriesId}`,
      { signal },
    );
    return response.data;
  },

  downloadBookingSeriesIcs: async (seriesId: string, signal?: AbortSignal): Promise<Blob> => {
    const response = await apiClient.get<Blob>(`/bookings/series/${seriesId}/calendar.ics`, {
      responseType: 'blob',
      signal,
    });
    return response.data;
  },

  cancelBookingSeries: async (
    seriesId: string,
    signal?: AbortSignal,
  ): Promise<CancelBookingSeriesResponse> => {
    const response = await apiClient.patch<CancelBookingSeriesResponse>(
      `/bookings/series/${seriesId}/cancel`,
      {},
      { signal },
    );
    return response.data;
  },

  rescheduleBookingSeries: async (
    seriesId: string,
    payload: RescheduleBookingSeriesPayload,
    signal?: AbortSignal,
  ): Promise<RescheduleBookingSeriesResponse> => {
    const response = await apiClient.patch<RescheduleBookingSeriesResponse>(
      `/bookings/series/${seriesId}`,
      payload,
      { signal },
    );
    return response.data;
  },
};
