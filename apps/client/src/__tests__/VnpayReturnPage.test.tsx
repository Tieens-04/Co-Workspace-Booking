import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { VnpayReturnPage } from '../pages/VnpayReturnPage';
import { bookingApi } from '../services/booking.api';

describe('VnpayReturnPage (CWB-104)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const renderAt = (search: string) =>
    render(
      <MemoryRouter initialEntries={[`/payment/vnpay-return${search}`]}>
        <Routes>
          <Route path="/payment/vnpay-return" element={<VnpayReturnPage />} />
        </Routes>
      </MemoryRouter>,
    );

  it('shows error state when VNPay return parameters are missing', () => {
    renderAt('');
    expect(screen.getByTestId('vnpay-return-error')).toBeInTheDocument();
    expect(screen.getByTestId('vnpay-return-history-link')).toHaveAttribute('href', '/bookings');
  });

  it('verifies valid return callback and shows PAID status with VNPay method', async () => {
    const verifySpy = vi.spyOn(bookingApi, 'verifyVnpayReturn').mockResolvedValue({
      success: true,
      message: 'OK',
      data: {
        bookingId: 'b-1',
        bookingCode: 'CS-20261202-ABCD',
        bookingStatus: 'CONFIRMED',
        paymentStatus: 'PAID',
        paymentMethod: 'VNPAY',
        paidAt: '2026-12-02T03:00:00.000Z',
        intentStatus: 'SUCCEEDED',
        responseCode: '00',
      },
    });

    renderAt('?vnp_TxnRef=REF1&vnp_ResponseCode=00&vnp_SecureHash=abc');

    await waitFor(() => {
      expect(screen.getByTestId('vnpay-return-headline')).toHaveTextContent(
        'Thanh toán VNPay thành công',
      );
    });
    expect(verifySpy).toHaveBeenCalledWith(
      { vnp_TxnRef: 'REF1', vnp_ResponseCode: '00', vnp_SecureHash: 'abc' },
      expect.any(AbortSignal),
    );
    expect(screen.getByTestId('vnpay-return-payment-method')).toHaveTextContent('VNPay');
    expect(screen.getByTestId('vnpay-return-booking-link')).toHaveAttribute(
      'href',
      '/bookings/b-1',
    );
  });

  it('shows cancelled notice when responseCode is 24', async () => {
    vi.spyOn(bookingApi, 'verifyVnpayReturn').mockResolvedValue({
      success: true,
      message: 'OK',
      data: {
        bookingId: 'b-2',
        bookingCode: 'CS-20261202-EFGH',
        bookingStatus: 'CONFIRMED',
        paymentStatus: 'UNPAID',
        paymentMethod: null,
        paidAt: null,
        intentStatus: 'CANCELLED',
        responseCode: '24',
      },
    });

    renderAt('?vnp_TxnRef=REF2&vnp_ResponseCode=24&vnp_SecureHash=abc');

    await waitFor(() => {
      expect(screen.getByTestId('vnpay-return-headline')).toHaveTextContent(
        'Bạn đã hủy giao dịch thanh toán VNPay',
      );
    });
    expect(screen.getByTestId('vnpay-return-booking-link')).toHaveAttribute(
      'href',
      '/bookings/b-2',
    );
  });

  it('shows refund warning notice when late IPN paid an already CANCELLED booking', async () => {
    vi.spyOn(bookingApi, 'verifyVnpayReturn').mockResolvedValue({
      success: true,
      message: 'OK',
      data: {
        bookingId: 'b-3',
        bookingCode: 'CS-20261202-CANC',
        bookingStatus: 'CANCELLED',
        paymentStatus: 'PAID',
        paymentMethod: 'VNPAY',
        paidAt: '2026-12-02T04:00:00.000Z',
        intentStatus: 'SUCCEEDED',
        responseCode: '00',
      },
    });

    renderAt('?vnp_TxnRef=REF3&vnp_ResponseCode=00&vnp_SecureHash=abc');

    await waitFor(() => {
      expect(screen.getByTestId('vnpay-return-headline')).toHaveTextContent(
        'Đơn đặt phòng đã hủy — khoản thanh toán sẽ được hoàn',
      );
    });
    expect(screen.getByTestId('vnpay-return-headline')).not.toHaveTextContent(
      'Thanh toán VNPay thành công',
    );
    expect(screen.getByTestId('vnpay-return-payment-method')).toHaveTextContent('VNPay');
  });
});
