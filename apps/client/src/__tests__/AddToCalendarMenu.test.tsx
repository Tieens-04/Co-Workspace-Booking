import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AddToCalendarMenu } from '../components/booking/AddToCalendarMenu';
import { bookingApi } from '../services/booking.api';
import * as blobUtils from '../utils/blob';
import type { BookingResult } from '../types/booking';

const mockShowToast = vi.fn();

vi.mock('../hooks/useToast', () => ({
  useToast: () => ({ showToast: mockShowToast }),
}));

vi.mock('../hooks/useSiteConfig', () => ({
  useSiteConfig: () => ({
    contact: {
      address: '123 Nguyễn Huệ, Quận 1',
      hotline: '028 3822 8899',
      email: 'desk@cospace.example',
      mapsUrl: null,
    },
    isLoading: false,
  }),
}));

const makeBooking = (id: string, code: string): BookingResult => ({
  id,
  bookingCode: code,
  room: { id: 'room-1', name: 'Phòng Hội Thảo Alpha' },
  startTime: '2026-10-25T03:00:00.000Z',
  endTime: '2026-10-25T05:00:00.000Z',
  totalAmount: '400000.00',
  checkedInAt: null,
  attendanceTrackingEnabled: false,
  note: null,
  status: 'CONFIRMED',
  paymentStatus: 'UNPAID',
  paymentMethod: null,
});

describe('AddToCalendarMenu (CWB-105 R1-03)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    mockShowToast.mockReset();
  });

  it('shows JSON error message from Blob response via toast', async () => {
    const user = userEvent.setup();
    vi.spyOn(bookingApi, 'downloadBookingIcs').mockRejectedValue({
      response: {
        status: 409,
        data: new Blob([JSON.stringify({ message: 'Đơn đặt phòng đã bị hủy.' })], {
          type: 'application/json',
        }),
      },
    });
    const saveSpy = vi.spyOn(blobUtils, 'saveBlob').mockImplementation(() => {});

    render(<AddToCalendarMenu booking={makeBooking('booking-1', 'CS-20261025-AAA1')} />);

    await user.click(screen.getByTestId('add-to-calendar-btn'));
    await user.click(screen.getByTestId('download-ics-item'));

    await waitFor(() => {
      expect(mockShowToast).toHaveBeenCalledWith('Đơn đặt phòng đã bị hủy.', 'error');
    });
    expect(saveSpy).not.toHaveBeenCalled();
  });

  it('shows fallback error message when error response is non-JSON Blob', async () => {
    const user = userEvent.setup();
    vi.spyOn(bookingApi, 'downloadBookingIcs').mockRejectedValue({
      response: {
        status: 500,
        data: new Blob(['plain-error'], { type: 'text/plain' }),
      },
    });

    render(<AddToCalendarMenu booking={makeBooking('booking-1', 'CS-20261025-AAA1')} />);

    await user.click(screen.getByTestId('add-to-calendar-btn'));
    await user.click(screen.getByTestId('download-ics-item'));

    await waitFor(() => {
      expect(mockShowToast).toHaveBeenCalledWith(
        'Không thể tải file lịch. Vui lòng thử lại.',
        'error',
      );
    });
  });

  it('aborts in-flight download on unmount without saving blob or showing toast', async () => {
    const user = userEvent.setup();
    let capturedSignal: AbortSignal | undefined;
    let rejectPending!: (err: unknown) => void;

    vi.spyOn(bookingApi, 'downloadBookingIcs').mockImplementation((_id, signal) => {
      capturedSignal = signal;
      return new Promise((_, reject) => {
        rejectPending = reject;
      });
    });
    const saveSpy = vi.spyOn(blobUtils, 'saveBlob').mockImplementation(() => {});

    const { unmount } = render(
      <AddToCalendarMenu booking={makeBooking('booking-1', 'CS-20261025-AAA1')} />,
    );

    await user.click(screen.getByTestId('add-to-calendar-btn'));
    await user.click(screen.getByTestId('download-ics-item'));

    expect(capturedSignal).toBeDefined();
    expect(capturedSignal?.aborted).toBe(false);

    unmount();
    expect(capturedSignal?.aborted).toBe(true);

    rejectPending({ name: 'CanceledError', code: 'ERR_CANCELED' });
    await Promise.resolve();
    await Promise.resolve();

    expect(saveSpy).not.toHaveBeenCalled();
    expect(mockShowToast).not.toHaveBeenCalled();
  });

  it('aborts previous request when booking.id changes mid-download and allows downloading the new booking', async () => {
    const user = userEvent.setup();
    const signals: Array<AbortSignal | undefined> = [];
    let resolveSecond!: (blob: Blob) => void;

    vi.spyOn(bookingApi, 'downloadBookingIcs').mockImplementation((id, signal) => {
      signals.push(signal);
      if (id === 'booking-1') {
        return new Promise(() => {});
      }
      return new Promise((resolve) => {
        resolveSecond = resolve;
      });
    });
    const saveSpy = vi.spyOn(blobUtils, 'saveBlob').mockImplementation(() => {});

    const { rerender } = render(
      <AddToCalendarMenu booking={makeBooking('booking-1', 'CS-20261025-AAA1')} />,
    );

    await user.click(screen.getByTestId('add-to-calendar-btn'));
    await user.click(screen.getByTestId('download-ics-item'));

    expect(signals[0]?.aborted).toBe(false);

    rerender(<AddToCalendarMenu booking={makeBooking('booking-2', 'CS-20261025-BBB2')} />);
    expect(signals[0]?.aborted).toBe(true);

    await user.click(screen.getByTestId('add-to-calendar-btn'));
    await user.click(screen.getByTestId('download-ics-item'));

    expect(bookingApi.downloadBookingIcs).toHaveBeenCalledTimes(2);
    expect(bookingApi.downloadBookingIcs).toHaveBeenLastCalledWith(
      'booking-2',
      expect.any(AbortSignal),
    );

    const secondBlob = new Blob(['BEGIN:VCALENDAR'], { type: 'text/calendar' });
    resolveSecond(secondBlob);

    await waitFor(() => {
      expect(saveSpy).toHaveBeenCalledWith(secondBlob, 'CS-20261025-BBB2.ics');
    });
    expect(mockShowToast).not.toHaveBeenCalled();
  });
});
