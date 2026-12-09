import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { AdminBookingsPage } from '../pages/AdminBookingsPage';
import { adminBookingApi } from '../services/admin-booking.api';
import { adminRoomApi } from '../services/admin-room.api';
import { roomApi } from '../services/room.api';
import { AdminBookingItem } from '../types/admin-booking';
import { RoomAvailabilitySlot } from '../types/room';
import { formatVnDateTimeLocal, formatVnDate, isWithinOperatingHours } from '../utils/bookingTime';

const create48Slots = (dateStr: string): RoomAvailabilitySlot[] => {
  const slots: RoomAvailabilitySlot[] = [];
  const startOfDay = new Date(`${dateStr}T00:00:00.000+07:00`);
  for (let i = 0; i < 48; i++) {
    const slotStart = new Date(startOfDay.getTime() + i * 30 * 60 * 1000);
    const slotEnd = new Date(slotStart.getTime() + 30 * 60 * 1000);
    slots.push({
      startTime: slotStart.toISOString(),
      endTime: slotEnd.toISOString(),
      status: 'AVAILABLE',
    });
  }
  return slots;
};

const getFutureSlot = (hoursAhead = 3, durationHours = 2) => {
  const base = new Date(Date.now() + hoursAhead * 60 * 60 * 1000);
  base.setUTCMinutes(0, 0, 0);
  let start = new Date(base.getTime());
  let end = new Date(base.getTime() + durationHours * 60 * 60 * 1000);
  if (!isWithinOperatingHours(start, end)) {
    const nextDay = formatVnDate(new Date(base.getTime() + 24 * 60 * 60 * 1000));
    start = new Date(`${nextDay}T09:00:00+07:00`);
    end = new Date(start.getTime() + durationHours * 60 * 60 * 1000);
  }
  return {
    startTime: formatVnDateTimeLocal(start),
    endTime: formatVnDateTimeLocal(end),
    startDate: start,
    endDate: end,
  };
};

vi.mock('../hooks/useAuth', () => ({
  useAuth: () => ({
    principal: {
      id: 'admin-uuid-1',
      email: 'admin@cospace.com',
      fullName: 'System Admin',
      role: 'ADMIN',
    },
    logout: vi.fn(),
  }),
}));

vi.mock('../services/admin-booking.api', () => ({
  adminBookingApi: {
    getBookings: vi.fn(),
    createGuestBooking: vi.fn(),
    confirmPayment: vi.fn(),
    cancelBooking: vi.fn(),
    completeBooking: vi.fn(),
    checkInBooking: vi.fn(),
    markNoShow: vi.fn(),
    getRevenue: vi.fn(),
    recordRefund: vi.fn(),
    rescheduleBooking: vi.fn(),
  },
}));

vi.mock('../services/room.api', () => ({
  roomApi: {
    getRooms: vi.fn(),
    getAvailability: vi.fn(),
  },
}));

vi.mock('../services/admin-room.api', () => ({
  adminRoomApi: {
    getAdminRooms: vi.fn(),
  },
}));

const mockBookingsList: AdminBookingItem[] = [
  {
    id: 'booking-1',
    bookingCode: 'CS-20261003-USER',
    room: {
      id: 'room-1',
      name: 'Phòng Hội Thảo A',
    },
    startTime: '2026-10-03T02:00:00.000Z',
    endTime: '2026-10-03T04:00:00.000Z',
    totalAmount: '400000.00',
    refundedAmount: '0.00',
    checkedInAt: null,
    attendanceTrackingEnabled: false,
    note: 'Yêu cầu micro không dây',
    status: 'CONFIRMED',
    paymentStatus: 'PAID',
    paymentMethod: 'QR',
    customer: {
      kind: 'USER',
      name: 'Trần Văn Khách',
      phone: '0901234567',
    },
  },
  {
    id: 'booking-2',
    bookingCode: 'CS-20261003-GUEST',
    room: {
      id: 'room-2',
      name: 'Phòng Họp Nhóm B',
    },
    startTime: '2026-10-03T07:00:00.000Z',
    endTime: '2026-10-03T09:00:00.000Z',
    totalAmount: '300000.00',
    refundedAmount: '0.00',
    checkedInAt: null,
    attendanceTrackingEnabled: false,
    note: null,
    status: 'COMPLETED',
    paymentStatus: 'UNPAID',
    paymentMethod: null,
    customer: {
      kind: 'GUEST',
      name: 'Lê Vãng Lai',
      phone: '0988776655',
    },
  },
];

const mockBookingsResponse = (
  items: AdminBookingItem[] = mockBookingsList,
  total = 2,
  totalPages = 1,
  page = 1,
) => ({
  success: true,
  message: 'Thành công',
  data: {
    items,
    pagination: {
      page,
      limit: 10,
      total,
      totalPages,
    },
  },
});

describe('AdminBookingsPage - Booking Management & Search', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(adminBookingApi.getBookings).mockResolvedValue(mockBookingsResponse());
    vi.mocked(adminBookingApi.getRevenue).mockResolvedValue({
      success: true,
      message: 'Lấy dữ liệu doanh thu thành công',
      data: {
        actualRevenue: '500000.00',
        potentialRevenue: '800000.00',
        unpaidRevenue: '300000.00',
        totalBookings: 2,
        paidBookings: 1,
        unpaidBookings: 1,
        cancelledBookings: 0,
        period: {
          startDate: null,
          endDate: null,
        },
      },
    });
    vi.mocked(adminBookingApi.completeBooking).mockResolvedValue({
      success: true,
      message: 'Đã hoàn tất ca sử dụng thành công',
      data: {
        ...mockBookingsList[0],
        status: 'COMPLETED',
      },
    });
    vi.mocked(adminBookingApi.markNoShow).mockResolvedValue({
      success: true,
      message: 'Đã đánh dấu khách không đến thành công',
      data: {
        ...mockBookingsList[0],
        status: 'NO_SHOW',
      },
    });
    vi.mocked(roomApi.getRooms).mockResolvedValue({
      success: true,
      message: 'OK',
      data: {
        items: [],
        pagination: { page: 1, limit: 10, total: 0, totalPages: 1 },
      },
    });
    vi.mocked(adminRoomApi.getAdminRooms).mockResolvedValue({
      success: true,
      message: 'OK',
      data: {
        items: [
          {
            id: '11111111-1111-4111-8111-111111111111',
            name: 'Phòng Hội Thảo A',
            capacity: 10,
            pricePerHour: '200000.00',
            status: 'AVAILABLE',
            coverImage: null,
            amenities: [],
          },
          {
            id: '22222222-2222-4222-8222-222222222222',
            name: 'Phòng Họp Nhóm B',
            capacity: 6,
            pricePerHour: '150000.00',
            status: 'MAINTENANCE',
            coverImage: null,
            amenities: [],
          },
        ],
        pagination: { page: 1, limit: 100, total: 2, totalPages: 1 },
      },
    });
  });

  const renderComponent = (initialPath = '/admin/bookings') => {
    return render(
      <MemoryRouter initialEntries={[initialPath]}>
        <AdminBookingsPage />
      </MemoryRouter>,
    );
  };

  it('renders loading state and displays list of bookings with customer kind indicators', async () => {
    renderComponent();

    expect(screen.getByTestId('admin-bookings-loading')).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText('CS-20261003-USER')).toBeInTheDocument();
    });

    expect(screen.getByText('CS-20261003-GUEST')).toBeInTheDocument();
    expect(screen.getByText('Trần Văn Khách')).toBeInTheDocument();
    expect(screen.getByText('Lê Vãng Lai')).toBeInTheDocument();
    expect(screen.getByText('Tài khoản')).toBeInTheDocument();
    expect(screen.getByText('Vãng lai')).toBeInTheDocument();
    const table = screen.getByRole('table');
    expect(within(table).getByText('Phòng Hội Thảo A')).toBeInTheDocument();
    expect(within(table).getByText('Phòng Họp Nhóm B')).toBeInTheDocument();
    expect(screen.getByTestId('total-bookings-count')).toHaveTextContent('(2 đơn)');
  });

  it('renders empty state when no bookings match filter criteria', async () => {
    vi.mocked(adminBookingApi.getBookings).mockResolvedValueOnce(mockBookingsResponse([], 0, 0, 1));

    renderComponent();

    await waitFor(() => {
      expect(screen.getByTestId('admin-bookings-empty')).toBeInTheDocument();
    });
    expect(screen.getByText('Không tìm thấy đơn đặt phòng')).toBeInTheDocument();
  });

  it('renders error state and retries on button click', async () => {
    vi.mocked(adminBookingApi.getBookings).mockRejectedValueOnce(new Error('Network failure'));

    renderComponent();

    await waitFor(() => {
      expect(screen.getByTestId('admin-bookings-error')).toBeInTheDocument();
    });

    vi.mocked(adminBookingApi.getBookings).mockResolvedValueOnce(mockBookingsResponse());
    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));

    await waitFor(() => {
      expect(screen.getByText('CS-20261003-USER')).toBeInTheDocument();
    });
  });

  it('submits search filter by bookingCode and updates list query', async () => {
    const user = userEvent.setup();
    renderComponent();

    await waitFor(() => {
      expect(screen.getByText('CS-20261003-USER')).toBeInTheDocument();
    });

    const codeInput = screen.getByTestId('filter-booking-code-input');
    await user.type(codeInput, '  cs-20261003-user  ');

    const searchBtn = screen.getByTestId('apply-filters-btn');
    await user.click(searchBtn);

    await waitFor(() => {
      expect(adminBookingApi.getBookings).toHaveBeenCalledWith(
        expect.objectContaining({
          bookingCode: 'CS-20261003-USER',
          page: 1,
        }),
        expect.any(AbortSignal),
      );
    });
  });

  it('submits a trimmed customer filter that also covers walk-in guests (CWB-79)', async () => {
    const user = userEvent.setup();
    renderComponent();

    await waitFor(() => {
      expect(screen.getByText('CS-20261003-USER')).toBeInTheDocument();
    });

    await user.type(screen.getByTestId('filter-customer-input'), '  an@example.com ');
    await user.click(screen.getByTestId('apply-filters-btn'));

    await waitFor(() => {
      expect(adminBookingApi.getBookings).toHaveBeenCalledWith(
        expect.objectContaining({ customer: 'an@example.com', page: 1 }),
        expect.any(AbortSignal),
      );
    });

    await user.click(screen.getByTestId('clear-filters-btn'));
    expect(screen.getByTestId('filter-customer-input')).toHaveValue('');
  });

  it('submits search filter by date range (from/to), room, paymentStatus, and status, syncing RevenueSummary', async () => {
    const user = userEvent.setup();
    renderComponent();

    await waitFor(() => {
      expect(screen.getByText('CS-20261003-USER')).toBeInTheDocument();
    });

    const roomSelect = screen.getByTestId('filter-room-select');
    await waitFor(() => {
      expect(screen.getByRole('option', { name: 'Phòng Hội Thảo A' })).toBeInTheDocument();
    });
    await user.selectOptions(roomSelect, '11111111-1111-4111-8111-111111111111');

    fireEvent.change(screen.getByTestId('filter-from-input'), {
      target: { value: '2026-10-01' },
    });
    fireEvent.change(screen.getByTestId('filter-to-input'), {
      target: { value: '2026-10-03' },
    });

    await user.selectOptions(screen.getByTestId('filter-status-select'), 'CONFIRMED');
    await user.selectOptions(screen.getByTestId('filter-payment-status-select'), 'UNPAID');

    await user.click(screen.getByTestId('apply-filters-btn'));

    await waitFor(() => {
      expect(adminBookingApi.getBookings).toHaveBeenCalledWith(
        expect.objectContaining({
          roomId: '11111111-1111-4111-8111-111111111111',
          from: '2026-10-01',
          to: '2026-10-03',
          status: 'CONFIRMED',
          paymentStatus: 'UNPAID',
          page: 1,
        }),
        expect.any(AbortSignal),
      );
      expect(adminBookingApi.getRevenue).toHaveBeenCalledWith(
        expect.objectContaining({
          startDate: '2026-10-01',
          endDate: '2026-10-03',
          roomId: '11111111-1111-4111-8111-111111111111',
        }),
        expect.any(AbortSignal),
      );
    });
  });

  it('clears all filters when "Xóa bộ lọc" is clicked', async () => {
    const user = userEvent.setup();
    renderComponent(
      '/admin/bookings?bookingCode=CS-20261003-USER&roomId=11111111-1111-4111-8111-111111111111&from=2026-10-01&to=2026-10-03&status=CONFIRMED&paymentStatus=PAID&needsRefund=true&page=2',
    );

    await waitFor(() => {
      expect(screen.getByTestId('clear-filters-btn')).toBeInTheDocument();
    });

    const clearBtn = screen.getByTestId('clear-filters-btn');
    await user.click(clearBtn);

    await waitFor(() => {
      expect(adminBookingApi.getBookings).toHaveBeenCalledWith(
        expect.objectContaining({
          bookingCode: undefined,
          roomId: undefined,
          from: undefined,
          to: undefined,
          status: undefined,
          paymentStatus: undefined,
          page: 1,
        }),
        expect.any(AbortSignal),
      );
    });
    const lastBookingsCall = vi.mocked(adminBookingApi.getBookings).mock.calls.at(-1)?.[0];
    expect(lastBookingsCall).not.toHaveProperty('needsRefund');
    expect(adminBookingApi.getRevenue).toHaveBeenLastCalledWith(
      {
        startDate: undefined,
        endDate: undefined,
        roomId: undefined,
      },
      expect.any(AbortSignal),
    );
    expect(screen.getByTestId('filter-needs-refund')).not.toBeChecked();
  });

  it('supports partial 4-char bookingCode, legacy ?date= URL normalization, and needsRefund checkbox (CWB-100)', async () => {
    const user = userEvent.setup();
    renderComponent('/admin/bookings?date=2026-10-03');

    await waitFor(() => {
      expect(adminBookingApi.getBookings).toHaveBeenCalledWith(
        expect.objectContaining({
          from: '2026-10-03',
          to: '2026-10-03',
        }),
        expect.any(AbortSignal),
      );
    });
    expect(screen.getByTestId('filter-from-input')).toHaveValue('2026-10-03');
    expect(screen.getByTestId('filter-to-input')).toHaveValue('2026-10-03');

    await user.type(screen.getByTestId('filter-booking-code-input'), 'ou3q');
    await user.click(screen.getByTestId('filter-needs-refund'));

    await waitFor(() => {
      expect(adminBookingApi.getBookings).toHaveBeenLastCalledWith(
        expect.objectContaining({
          bookingCode: 'OU3Q',
          needsRefund: true,
        }),
        expect.any(AbortSignal),
      );
    });
  });

  it('handles pagination next and previous buttons', async () => {
    vi.mocked(adminBookingApi.getBookings).mockResolvedValue(
      mockBookingsResponse(mockBookingsList, 25, 3, 1),
    );
    const user = userEvent.setup();
    renderComponent();

    await waitFor(() => {
      expect(screen.getByTestId('pagination-next-btn')).toBeInTheDocument();
    });

    const nextBtn = screen.getByTestId('pagination-next-btn');
    expect(nextBtn).not.toBeDisabled();
    const prevBtn = screen.getByTestId('pagination-prev-btn');
    expect(prevBtn).toBeDisabled();

    await user.click(nextBtn);

    await waitFor(() => {
      expect(adminBookingApi.getBookings).toHaveBeenCalledWith(
        expect.objectContaining({
          page: 2,
        }),
        expect.any(AbortSignal),
      );
    });
  });

  it('toggles the guest booking form on toggle button click', async () => {
    const user = userEvent.setup();
    renderComponent();

    await waitFor(() => {
      expect(screen.getByTestId('toggle-guest-form-btn')).toBeInTheDocument();
    });

    expect(screen.queryByTestId('guest-name-input')).not.toBeInTheDocument();

    const toggleBtn = screen.getByTestId('toggle-guest-form-btn');
    await user.click(toggleBtn);

    expect(screen.getByTestId('guest-name-input')).toBeInTheDocument();
  });

  it('refreshes bookings with the CURRENT filters after guest booking creation, without using stale query (F1 Regression)', async () => {
    vi.mocked(adminBookingApi.getBookings).mockResolvedValue(
      mockBookingsResponse(mockBookingsList, 2, 1, 1),
    );
    vi.mocked(roomApi.getRooms).mockResolvedValue({
      success: true,
      message: 'OK',
      data: {
        items: [
          {
            id: 'room-1',
            name: 'Phòng Hội Thảo A',
            capacity: 10,
            pricePerHour: '200.00',
            status: 'AVAILABLE',
            coverImage: null,
            amenities: [],
          },
        ],
        pagination: { page: 1, limit: 10, total: 1, totalPages: 1 },
      },
    });
    const slot = getFutureSlot(4, 2);
    vi.mocked(roomApi.getAvailability).mockImplementation(async (roomId, date) => ({
      success: true,
      message: 'OK',
      data: {
        roomId,
        date,
        timezone: 'Asia/Ho_Chi_Minh',
        slots: create48Slots(date),
      },
    }));

    let resolveGuestCreate: (value: any) => void;
    const guestCreatePromise = new Promise((resolve) => {
      resolveGuestCreate = resolve;
    });
    vi.mocked(adminBookingApi.createGuestBooking).mockReturnValue(guestCreatePromise as any);

    const user = userEvent.setup();
    renderComponent();

    await waitFor(() => {
      expect(screen.getByTestId('toggle-guest-form-btn')).toBeInTheDocument();
    });

    // Open guest form
    await user.click(screen.getByTestId('toggle-guest-form-btn'));
    await screen.findByTestId('guest-name-input');

    // Fill form
    await user.type(screen.getByTestId('guest-name-input'), 'Khách Hàng Mới');
    await user.type(screen.getByTestId('guest-phone-input'), '0988776655');
    await user.selectOptions(screen.getByTestId('guest-room-select'), 'room-1');

    // Pick valid start/end times
    const startInput = screen.getByTestId('guest-start-time-input');
    const endInput = screen.getByTestId('guest-end-time-input');
    fireEvent.change(startInput, { target: { value: slot.startTime } });
    fireEvent.change(endInput, { target: { value: slot.endTime } });

    // Click submit in guest form (creates pending POST)
    await user.click(screen.getByTestId('guest-submit-btn'));

    // While POST is pending, user changes filter in AdminBookingsPage to CANCELLED and clicks search
    const statusSelect = screen.getByTestId('filter-status-select');
    await user.selectOptions(statusSelect, 'CANCELLED');
    await user.click(screen.getByTestId('apply-filters-btn'));

    // Wait for the CANCELLED query to be requested
    await waitFor(() => {
      expect(adminBookingApi.getBookings).toHaveBeenCalledWith(
        expect.objectContaining({ status: 'CANCELLED' }),
        expect.any(AbortSignal),
      );
    });

    // Clear mock calls to accurately track what happens when guest booking finishes
    vi.mocked(adminBookingApi.getBookings).mockClear();
    vi.mocked(adminBookingApi.getBookings).mockResolvedValue(mockBookingsResponse([], 0, 1, 1));

    // Now resolve guest booking creation
    resolveGuestCreate!({
      success: true,
      message: 'OK',
      data: {
        id: 'new-guest-booking-id',
        bookingCode: 'CS-20261003-NEWG',
        customer: { kind: 'GUEST', name: 'Khách Hàng Mới', phone: '0988776655' },
        room: { id: 'room-1', name: 'Phòng Hội Thảo A' },
        startTime: slot.startDate.toISOString(),
        endTime: slot.endDate.toISOString(),
        totalAmount: '400000.00',
        checkedInAt: null,
        attendanceTrackingEnabled: false,
        status: 'CONFIRMED',
        paymentStatus: 'UNPAID',
        paymentMethod: null,
      },
    });

    // The refresh triggered by guest booking creation MUST query CANCELLED, NOT the old query (empty status)
    await waitFor(() => {
      expect(adminBookingApi.getBookings).toHaveBeenCalledWith(
        expect.objectContaining({
          status: 'CANCELLED',
        }),
        expect.any(AbortSignal),
      );
    });

    // Must NOT have called getBookings with empty status after guest create
    const calls = vi.mocked(adminBookingApi.getBookings).mock.calls;
    for (const call of calls) {
      expect(call[0]?.status).toBe('CANCELLED');
    }
  });

  describe('Check-in', () => {
    const activeBooking = (): AdminBookingItem => ({
      ...mockBookingsList[0],
      attendanceTrackingEnabled: true,
      checkedInAt: null,
      startTime: new Date(Date.now() - 60_000).toISOString(),
      endTime: new Date(Date.now() + 3_600_000).toISOString(),
    });

    it('prevents repeat requests and refreshes bookings and revenue after success', async () => {
      const item = activeBooking();
      let finish!: (value: Awaited<ReturnType<typeof adminBookingApi.checkInBooking>>) => void;
      vi.mocked(adminBookingApi.checkInBooking).mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finish = resolve;
          }),
      );
      vi.mocked(adminBookingApi.getBookings).mockResolvedValueOnce(mockBookingsResponse([item]));
      const updated = { ...item, checkedInAt: new Date().toISOString() };
      vi.mocked(adminBookingApi.getBookings).mockResolvedValue(mockBookingsResponse([updated]));
      renderComponent();
      const button = await screen.findByTestId('check-in-booking-btn-booking-1');
      fireEvent.click(button);
      fireEvent.click(button);
      expect(adminBookingApi.checkInBooking).toHaveBeenCalledExactlyOnceWith('booking-1');
      expect(button).toBeDisabled();
      expect(screen.getByTestId('admin-bookings-table')).toBeInTheDocument();
      finish({ success: true, message: 'OK', data: updated });
      await waitFor(() => expect(adminBookingApi.getBookings).toHaveBeenCalledTimes(2));
      expect(adminBookingApi.getRevenue).toHaveBeenCalledTimes(2);
      expect(screen.getByTestId('admin-action-success-banner')).toHaveTextContent('Đã check-in');
      expect(screen.queryByTestId('check-in-booking-btn-booking-1')).not.toBeInTheDocument();
    });

    it.each([409, 500])('retains the table and reports check-in failure (%s)', async (status) => {
      const item = activeBooking();
      vi.mocked(adminBookingApi.getBookings).mockResolvedValue(mockBookingsResponse([item]));
      vi.mocked(adminBookingApi.checkInBooking).mockRejectedValueOnce({
        response: { status, data: { message: 'Không thể check-in đơn này' } },
      });
      renderComponent();
      fireEvent.click(await screen.findByTestId('check-in-booking-btn-booking-1'));
      expect(await screen.findByRole('alert')).toHaveTextContent('Không thể check-in đơn này');
      expect(screen.getByTestId('admin-bookings-table')).toBeInTheDocument();
      await waitFor(() =>
        expect(adminBookingApi.getBookings).toHaveBeenCalledTimes(status === 409 ? 2 : 1),
      );
      expect(adminBookingApi.getRevenue).toHaveBeenCalledTimes(status === 409 ? 2 : 1);
      expect(screen.queryByTestId('admin-action-success-banner')).not.toBeInTheDocument();
    });
  });

  describe('Payment Confirmation & Admin Cancellation Actions', () => {
    const unconfirmedBooking: AdminBookingItem = {
      id: 'booking-unpaid-confirmed',
      bookingCode: 'CS-20261003-ACT1',
      room: { id: 'room-1', name: 'Phòng VIP 1' },
      startTime: '2026-10-03T10:00:00.000Z',
      endTime: '2026-10-03T12:00:00.000Z',
      totalAmount: '500000.00',
      checkedInAt: null,
      attendanceTrackingEnabled: false,
      note: null,
      status: 'CONFIRMED',
      paymentStatus: 'UNPAID',
      paymentMethod: null,
      customer: { kind: 'USER', name: 'Nguyễn Văn Test', phone: '0901234567' },
    };

    it('opens confirm payment modal, chooses QR, submits successfully, and refetches bookings', async () => {
      const user = userEvent.setup();
      vi.mocked(adminBookingApi.getBookings).mockResolvedValue(
        mockBookingsResponse([unconfirmedBooking], 1, 1, 1),
      );
      vi.mocked(adminBookingApi.confirmPayment).mockResolvedValue({
        success: true,
        message: 'Xác nhận thanh toán thành công',
        data: {
          ...unconfirmedBooking,
          paymentStatus: 'PAID',
          paymentMethod: 'QR',
        },
      });

      renderComponent();

      await waitFor(() => {
        expect(screen.getByText('CS-20261003-ACT1')).toBeInTheDocument();
      });

      const confirmBtn = screen.getByTestId('confirm-payment-btn-booking-unpaid-confirmed');
      await user.click(confirmBtn);

      expect(screen.getByTestId('confirm-payment-modal')).toBeInTheDocument();

      const methodSelect = screen.getByTestId('payment-method-select');
      await user.selectOptions(methodSelect, 'QR');

      const submitBtn = screen.getByTestId('submit-payment-btn');
      await user.click(submitBtn);

      await waitFor(() => {
        expect(adminBookingApi.confirmPayment).toHaveBeenCalledWith('booking-unpaid-confirmed', {
          paymentMethod: 'QR',
        });
      });

      // Refetches bookings after payment confirmation
      await waitFor(() => {
        expect(adminBookingApi.getBookings).toHaveBeenCalledTimes(2);
      });
    });

    it('opens cancel modal, validates required reason, submits successfully, and refetches bookings', async () => {
      const user = userEvent.setup();
      vi.mocked(adminBookingApi.getBookings).mockResolvedValue(
        mockBookingsResponse([unconfirmedBooking], 1, 1, 1),
      );
      vi.mocked(adminBookingApi.cancelBooking).mockResolvedValue({
        success: true,
        message: 'Hủy đơn đặt phòng thành công',
        data: {
          ...unconfirmedBooking,
          status: 'CANCELLED',
          cancellationReason: 'Khách có việc bận đột xuất',
        },
      });

      renderComponent();

      await waitFor(() => {
        expect(screen.getByText('CS-20261003-ACT1')).toBeInTheDocument();
      });

      const cancelBtn = screen.getByTestId('cancel-booking-btn-booking-unpaid-confirmed');
      await user.click(cancelBtn);

      expect(screen.getByTestId('admin-cancel-modal')).toBeInTheDocument();

      // Submit without reason -> validation error
      const submitBtn = screen.getByTestId('submit-cancel-btn');
      await user.click(submitBtn);

      expect(screen.getByText('Vui lòng nhập lý do hủy')).toBeInTheDocument();
      expect(adminBookingApi.cancelBooking).not.toHaveBeenCalled();

      // Enter reason and submit
      const reasonInput = screen.getByTestId('cancel-reason-input');
      await user.type(reasonInput, 'Khách có việc bận đột xuất');
      await user.click(submitBtn);

      await waitFor(() => {
        expect(adminBookingApi.cancelBooking).toHaveBeenCalledWith('booking-unpaid-confirmed', {
          reason: 'Khách có việc bận đột xuất',
        });
      });

      // Refetches bookings after cancellation
      await waitFor(() => {
        expect(adminBookingApi.getBookings).toHaveBeenCalledTimes(2);
      });
    });

    it('displays error message when confirm payment fails', async () => {
      const user = userEvent.setup();
      vi.mocked(adminBookingApi.getBookings).mockResolvedValue(
        mockBookingsResponse([unconfirmedBooking], 1, 1, 1),
      );
      vi.mocked(adminBookingApi.confirmPayment).mockRejectedValue({
        response: {
          data: {
            message: 'Đơn đặt phòng đã bị hủy, không thể thanh toán',
          },
        },
      });

      renderComponent();

      await waitFor(() => {
        expect(screen.getByText('CS-20261003-ACT1')).toBeInTheDocument();
      });

      const confirmBtn = screen.getByTestId('confirm-payment-btn-booking-unpaid-confirmed');
      await user.click(confirmBtn);

      const submitBtn = screen.getByTestId('submit-payment-btn');
      await user.click(submitBtn);

      await waitFor(() => {
        expect(
          screen.getByText('Đơn đặt phòng đã bị hủy, không thể thanh toán'),
        ).toBeInTheDocument();
      });
    });
  });

  describe('Revenue KPI Summary and State Transition Actions (Complete / No-Show)', () => {
    it('retains the list and reports both errors if refreshing after a conflict fails', async () => {
      const user = userEvent.setup();
      vi.mocked(adminBookingApi.completeBooking).mockRejectedValueOnce({
        response: { status: 409, data: { message: 'Chưa đến giờ kết thúc' } },
      });
      vi.mocked(adminBookingApi.getBookings)
        .mockResolvedValueOnce(mockBookingsResponse())
        .mockRejectedValueOnce(new Error('Network unavailable'));
      renderComponent();
      await user.click(await screen.findByTestId('complete-booking-btn-booking-1'));
      await user.click(await screen.findByTestId('lifecycle-confirm-submit-btn'));
      await waitFor(() =>
        expect(screen.getByRole('alert')).toHaveTextContent(
          'Không thể tải danh sách đặt phòng. Vui lòng thử lại.',
        ),
      );
      expect(screen.getByRole('alert')).toHaveTextContent('Chưa đến giờ kết thúc');
      expect(screen.getByTestId('admin-bookings-table')).toBeInTheDocument();
      expect(screen.queryByTestId('admin-bookings-error')).not.toBeInTheDocument();
    });

    it.each([
      ['completeBooking', 'complete-booking-btn-booking-1'],
      ['markNoShow', 'no-show-booking-btn-booking-1'],
    ] as const)('keeps the table and refreshes after %s returns 409', async (method, buttonId) => {
      const user = userEvent.setup();
      vi.mocked(adminBookingApi[method]).mockRejectedValueOnce({
        response: { status: 409, data: { message: 'Trạng thái đặt phòng đã thay đổi' } },
      });
      vi.mocked(adminBookingApi.getBookings)
        .mockResolvedValueOnce(mockBookingsResponse())
        .mockResolvedValue(
          mockBookingsResponse([
            { ...mockBookingsList[0], status: 'NO_SHOW' },
            mockBookingsList[1],
          ]),
        );

      renderComponent();
      await user.click(await screen.findByTestId(buttonId));
      await user.click(await screen.findByTestId('lifecycle-confirm-submit-btn'));

      await waitFor(() => expect(adminBookingApi.getBookings).toHaveBeenCalledTimes(2));
      expect(await screen.findByTestId('admin-bookings-table')).toBeInTheDocument();
      expect(screen.getByRole('alert')).toHaveTextContent('Trạng thái đặt phòng đã thay đổi');
      expect(screen.queryByTestId('admin-bookings-error')).not.toBeInTheDocument();
      expect(screen.queryByTestId(buttonId)).not.toBeInTheDocument();
      expect(
        screen.queryByText(/Đã hoàn tất ca cho đơn|Đã đánh dấu không đến cho đơn/),
      ).not.toBeInTheDocument();
    });

    it('renders revenue KPI summary card with correct formatted amounts', async () => {
      renderComponent();

      await waitFor(() => {
        expect(screen.getByTestId('revenue-summary-card')).toBeInTheDocument();
      });

      expect(screen.getByTestId('actual-revenue')).toHaveTextContent('500.000 đ');
      expect(screen.getByTestId('potential-revenue')).toHaveTextContent('800.000 đ');
      expect(screen.getByTestId('unpaid-revenue')).toHaveTextContent('300.000 đ');
      expect(screen.getByText(/Đã thanh toán: 1 đơn/)).toBeInTheDocument();
      expect(screen.getByText(/Chưa thanh toán: 1 đơn/)).toBeInTheDocument();
    });

    it('completes confirmed booking when admin clicks Hoàn tất button', async () => {
      const user = userEvent.setup();
      renderComponent();

      await waitFor(() => {
        expect(screen.getByTestId('complete-booking-btn-booking-1')).toBeInTheDocument();
      });

      const completeBtn = screen.getByTestId('complete-booking-btn-booking-1');
      await user.click(completeBtn);
      await user.click(await screen.findByTestId('lifecycle-confirm-submit-btn'));

      await waitFor(() => {
        expect(adminBookingApi.completeBooking).toHaveBeenCalledWith('booking-1');
      });

      expect(screen.getByText('Đã hoàn tất ca cho đơn CS-20261003-USER')).toBeInTheDocument();
    });

    it('marks booking as no-show when admin clicks Không đến button', async () => {
      const user = userEvent.setup();
      renderComponent();

      await waitFor(() => {
        expect(screen.getByTestId('no-show-booking-btn-booking-1')).toBeInTheDocument();
      });

      const noShowBtn = screen.getByTestId('no-show-booking-btn-booking-1');
      await user.click(noShowBtn);
      await user.click(await screen.findByTestId('lifecycle-confirm-submit-btn'));

      await waitFor(() => {
        expect(adminBookingApi.markNoShow).toHaveBeenCalledWith('booking-1');
      });

      expect(
        screen.getByText('Đã đánh dấu không đến cho đơn CS-20261003-USER'),
      ).toBeInTheDocument();
    });

    it('displays error message when completing booking fails', async () => {
      const user = userEvent.setup();
      vi.mocked(adminBookingApi.completeBooking).mockRejectedValueOnce({
        response: {
          data: {
            message: 'Đơn đặt phòng đã bị hủy hoặc khách vắng mặt',
          },
        },
      });

      renderComponent();

      await waitFor(() => {
        expect(screen.getByTestId('complete-booking-btn-booking-1')).toBeInTheDocument();
      });

      const completeBtn = screen.getByTestId('complete-booking-btn-booking-1');
      await user.click(completeBtn);
      await user.click(await screen.findByTestId('lifecycle-confirm-submit-btn'));

      await waitFor(() => {
        expect(screen.getByText('Đơn đặt phòng đã bị hủy hoặc khách vắng mặt')).toBeInTheDocument();
      });
    });

    it('displays error message when marking no-show fails', async () => {
      const user = userEvent.setup();
      vi.mocked(adminBookingApi.markNoShow).mockRejectedValueOnce({
        response: {
          data: {
            message: 'Đơn đặt phòng đã bị hủy hoặc đã hoàn tất',
          },
        },
      });

      renderComponent();

      await waitFor(() => {
        expect(screen.getByTestId('no-show-booking-btn-booking-1')).toBeInTheDocument();
      });

      const noShowBtn = screen.getByTestId('no-show-booking-btn-booking-1');
      await user.click(noShowBtn);
      await user.click(await screen.findByTestId('lifecycle-confirm-submit-btn'));

      await waitFor(() => {
        expect(screen.getByText('Đơn đặt phòng đã bị hủy hoặc đã hoàn tất')).toBeInTheDocument();
      });
    });
  });

  describe('Complete / No-show confirmation dialog (CWB-55)', () => {
    it.each([
      ['complete-booking-btn-booking-1', 'Xác nhận hoàn tất ca'],
      ['no-show-booking-btn-booking-1', 'Xác nhận khách không đến'],
    ])(
      'opens a named alertdialog for %s and Escape returns focus without calling the API',
      async (buttonId, title) => {
        const user = userEvent.setup();
        renderComponent();

        const trigger = await screen.findByTestId(buttonId);
        await user.click(trigger);

        const dialog = await screen.findByRole('alertdialog', { name: title });
        expect(dialog).toHaveTextContent('CS-20261003-USER');
        expect(dialog).toContainElement(document.activeElement as HTMLElement);

        // Tab stays trapped inside the dialog
        await user.tab();
        expect(dialog).toContainElement(document.activeElement as HTMLElement);
        await user.tab();
        expect(dialog).toContainElement(document.activeElement as HTMLElement);

        await user.keyboard('{Escape}');
        await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
        expect(trigger).toHaveFocus();
        expect(adminBookingApi.completeBooking).not.toHaveBeenCalled();
        expect(adminBookingApi.markNoShow).not.toHaveBeenCalled();
      },
    );

    it('closes on "Quay lại" without changing the booking', async () => {
      const user = userEvent.setup();
      renderComponent();

      await user.click(await screen.findByTestId('no-show-booking-btn-booking-1'));
      await user.click(await screen.findByTestId('lifecycle-confirm-cancel-btn'));

      await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
      expect(adminBookingApi.markNoShow).not.toHaveBeenCalled();
    });

    it('returns focus to the trigger when the payment dialog is dismissed with Escape', async () => {
      const user = userEvent.setup();
      vi.mocked(adminBookingApi.getBookings).mockResolvedValue(
        mockBookingsResponse([
          { ...mockBookingsList[0], paymentStatus: 'UNPAID', paymentMethod: null },
        ]),
      );
      renderComponent();

      const trigger = await screen.findByTestId('confirm-payment-btn-booking-1');
      await user.click(trigger);
      const dialog = await screen.findByRole('dialog', { name: 'Xác nhận thanh toán' });
      expect(dialog).toContainElement(document.activeElement as HTMLElement);

      await user.keyboard('{Escape}');
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      expect(trigger).toHaveFocus();
    });

    it('submits once, shows pending state and blocks Escape while the request is in flight', async () => {
      const user = userEvent.setup();
      let resolveComplete!: (value: unknown) => void;
      vi.mocked(adminBookingApi.completeBooking).mockReturnValueOnce(
        new Promise((resolve) => {
          resolveComplete = resolve;
        }) as never,
      );
      renderComponent();

      await user.click(await screen.findByTestId('complete-booking-btn-booking-1'));
      const confirmBtn = await screen.findByTestId('lifecycle-confirm-submit-btn');
      await user.dblClick(confirmBtn);

      await waitFor(() => expect(confirmBtn).toHaveTextContent('Đang hoàn tất…'));
      expect(confirmBtn).toBeDisabled();
      expect(screen.getByTestId('lifecycle-confirm-cancel-btn')).toBeDisabled();
      expect(screen.getByTestId('complete-booking-btn-booking-1')).toBeDisabled();
      expect(adminBookingApi.completeBooking).toHaveBeenCalledTimes(1);

      await user.keyboard('{Escape}');
      expect(screen.getByRole('alertdialog')).toBeInTheDocument();

      resolveComplete({
        success: true,
        message: 'OK',
        data: { ...mockBookingsList[0], status: 'COMPLETED' },
      });
      await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
      expect(adminBookingApi.completeBooking).toHaveBeenCalledTimes(1);
      expect(
        await screen.findByText('Đã hoàn tất ca cho đơn CS-20261003-USER'),
      ).toBeInTheDocument();
    });

    it('lets the admin retry after a failed attempt', async () => {
      const user = userEvent.setup();
      vi.mocked(adminBookingApi.markNoShow).mockRejectedValueOnce({
        response: { status: 500, data: { message: 'Máy chủ tạm thời lỗi' } },
      });
      renderComponent();

      await user.click(await screen.findByTestId('no-show-booking-btn-booking-1'));
      await user.click(await screen.findByTestId('lifecycle-confirm-submit-btn'));
      expect(await screen.findByText('Máy chủ tạm thời lỗi')).toBeInTheDocument();
      await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());

      await user.click(screen.getByTestId('no-show-booking-btn-booking-1'));
      await user.click(await screen.findByTestId('lifecycle-confirm-submit-btn'));

      await waitFor(() => expect(adminBookingApi.markNoShow).toHaveBeenCalledTimes(2));
      expect(
        await screen.findByText('Đã đánh dấu không đến cho đơn CS-20261003-USER'),
      ).toBeInTheDocument();
    });

    describe('Refund Recording Action (CWB-83)', () => {
      it('opens refund modal for cancelled paid booking, submits refund, and refetches bookings', async () => {
        const user = userEvent.setup();
        const cancelledPaidBooking: AdminBookingItem = {
          id: 'booking-refund-test',
          bookingCode: 'CS-20261003-RFND',
          room: { id: 'room-1', name: 'Phòng Hội Thảo A' },
          startTime: '2026-10-03T02:00:00.000Z',
          endTime: '2026-10-03T04:00:00.000Z',
          totalAmount: '400000.00',
          refundedAmount: '0.00',
          checkedInAt: null,
          attendanceTrackingEnabled: false,
          note: null,
          status: 'CANCELLED',
          paymentStatus: 'PAID',
          paymentMethod: 'CASH',
          customer: { kind: 'USER', name: 'Khách Hoàn Tiền', phone: '0901234567' },
        };

        vi.mocked(adminBookingApi.getBookings).mockResolvedValueOnce(
          mockBookingsResponse([cancelledPaidBooking], 1, 1),
        );
        vi.mocked(adminBookingApi.recordRefund).mockResolvedValueOnce({
          success: true,
          message: 'Ghi nhận hoàn tiền thành công',
          data: {
            ...cancelledPaidBooking,
            paymentStatus: 'REFUNDED',
            refundedAmount: '400000.00',
          },
        });
        vi.mocked(adminBookingApi.getBookings).mockResolvedValueOnce(
          mockBookingsResponse(
            [
              {
                ...cancelledPaidBooking,
                paymentStatus: 'REFUNDED',
                refundedAmount: '400000.00',
              },
            ],
            1,
            1,
          ),
        );

        renderComponent();

        // Click refund button in row
        const refundBtn = await screen.findByTestId('refund-booking-btn-booking-refund-test');
        await user.click(refundBtn);

        // Modal is open
        expect(await screen.findByTestId('admin-refund-modal')).toBeInTheDocument();

        // Enter reason and confirmation keyword
        await user.type(screen.getByTestId('refund-reason-input'), 'Khách yêu cầu hủy hoàn tiền');
        await user.type(screen.getByTestId('refund-confirm-keyword'), 'HOÀN TIỀN');

        // Submit refund
        const submitBtn = screen.getByTestId('submit-refund-btn');
        expect(submitBtn).toBeEnabled();
        await user.click(submitBtn);

        await waitFor(() => {
          expect(adminBookingApi.recordRefund).toHaveBeenCalledWith('booking-refund-test', {
            amount: 400000,
            method: 'CASH',
            reason: 'Khách yêu cầu hủy hoàn tiền',
          });
        });

        // Modal should close and success banner appears
        await waitFor(() => {
          expect(screen.queryByTestId('admin-refund-modal')).not.toBeInTheDocument();
        });
        expect(
          await screen.findByText('Đã ghi nhận hoàn tiền cho đơn CS-20261003-RFND'),
        ).toBeInTheDocument();
      });

      it('displays payment method badge for PARTIALLY_REFUNDED and REFUNDED bookings (F7 Regression)', async () => {
        const partiallyRefundedBooking: AdminBookingItem = {
          id: 'booking-partially-refunded',
          bookingCode: 'CS-20261003-PART',
          room: { id: 'room-1', name: 'Phòng Hội Thảo A' },
          startTime: '2026-10-03T02:00:00.000Z',
          endTime: '2026-10-03T04:00:00.000Z',
          totalAmount: '400000.00',
          refundedAmount: '100000.00',
          checkedInAt: null,
          attendanceTrackingEnabled: false,
          note: null,
          status: 'CANCELLED',
          paymentStatus: 'PARTIALLY_REFUNDED',
          paymentMethod: 'QR',
          customer: { kind: 'USER', name: 'Khách Đã Hoàn Một Phần', phone: '0901234567' },
        };

        vi.mocked(adminBookingApi.getBookings).mockResolvedValueOnce(
          mockBookingsResponse([partiallyRefundedBooking], 1, 1),
        );

        renderComponent();

        const badge = await screen.findByTestId('paid-method-label-booking-partially-refunded');
        expect(badge).toBeInTheDocument();
        expect(badge).toHaveTextContent('QR');
      });

      it('sets pendingBookingId and blocks concurrent actions while refund is in-flight (F1 Regression)', async () => {
        const user = userEvent.setup();
        const cancelledPaidBooking: AdminBookingItem = {
          id: 'booking-pending-test',
          bookingCode: 'CS-20261003-PEND',
          room: { id: 'room-1', name: 'Phòng Hội Thảo A' },
          startTime: '2026-10-03T02:00:00.000Z',
          endTime: '2026-10-03T04:00:00.000Z',
          totalAmount: '400000.00',
          refundedAmount: '0.00',
          checkedInAt: null,
          attendanceTrackingEnabled: false,
          note: null,
          status: 'CANCELLED',
          paymentStatus: 'PAID',
          paymentMethod: 'CASH',
          customer: { kind: 'USER', name: 'Khách Pending Test', phone: '0901234567' },
        };

        vi.mocked(adminBookingApi.getBookings).mockResolvedValueOnce(
          mockBookingsResponse([cancelledPaidBooking], 1, 1),
        );

        let resolveRefund!: (val: any) => void;
        const refundPromise = new Promise<any>((resolve) => {
          resolveRefund = resolve;
        });
        vi.mocked(adminBookingApi.recordRefund).mockReturnValueOnce(refundPromise);

        renderComponent();

        const refundBtn = await screen.findByTestId('refund-booking-btn-booking-pending-test');
        await user.click(refundBtn);

        expect(await screen.findByTestId('admin-refund-modal')).toBeInTheDocument();
        await user.type(screen.getByTestId('refund-reason-input'), 'Khách yêu cầu hoàn');
        await user.type(screen.getByTestId('refund-confirm-keyword'), 'HOÀN TIỀN');

        const submitBtn = screen.getByTestId('submit-refund-btn');
        await user.click(submitBtn);

        // While request is in flight, refund button in row should be disabled due to pendingBookingId
        await waitFor(() => {
          expect(refundBtn).toBeDisabled();
        });

        // Resolve request
        resolveRefund({
          success: true,
          message: 'Hoàn tiền thành công',
          data: { ...cancelledPaidBooking, paymentStatus: 'REFUNDED', refundedAmount: '400000.00' },
        });

        await waitFor(() => {
          expect(screen.queryByTestId('admin-refund-modal')).not.toBeInTheDocument();
        });
      });
    });
  });

  describe('CWB-91: Unavailable booking warnings and needsAttention filter', () => {
    it('displays needs-attention badge/reason on affected rows and filters by needsAttention=true', async () => {
      const user = userEvent.setup();
      const affectedBooking: AdminBookingItem = {
        ...mockBookingsList[0],
        id: 'booking-needs-attention',
        bookingCode: 'CS-ATTN-0001',
        status: 'CONFIRMED',
        roomUnavailable: true,
        roomUnavailableCause: 'ROOM_MAINTENANCE',
        roomUnavailableReason: 'Phòng đang bảo trì',
      };

      vi.mocked(adminBookingApi.getBookings)
        .mockResolvedValueOnce(mockBookingsResponse([affectedBooking, mockBookingsList[1]], 2, 1))
        .mockResolvedValueOnce(mockBookingsResponse([affectedBooking], 1, 1));

      renderComponent();

      const warnBadge = await screen.findByTestId(
        'admin-booking-unavailable-badge-booking-needs-attention',
      );
      expect(warnBadge).toBeInTheDocument();
      expect(screen.getByText('Phòng đang bảo trì')).toBeInTheDocument();
      expect(
        screen.queryByTestId('admin-booking-unavailable-badge-booking-2'),
      ).not.toBeInTheDocument();

      const toggle = screen.getByTestId('filter-needs-attention');
      await user.click(toggle);

      await waitFor(() => {
        expect(adminBookingApi.getBookings).toHaveBeenLastCalledWith(
          expect.objectContaining({
            needsAttention: true,
          }),
          expect.any(AbortSignal),
        );
      });
    });

    it('R06: preserves unsubmitted draft search inputs when toggling needsAttention checkbox', async () => {
      const user = userEvent.setup();
      vi.mocked(adminBookingApi.getBookings).mockResolvedValue(mockBookingsResponse());

      renderComponent();

      await screen.findByText('CS-20261003-USER');

      const customerInput = screen.getByTestId('filter-customer-input') as HTMLInputElement;
      const codeInput = screen.getByTestId('filter-booking-code-input') as HTMLInputElement;
      await user.type(customerInput, 'Nguyễn Văn Draft');
      await user.type(codeInput, ' cs-draft-01 ');

      await user.click(screen.getByTestId('filter-needs-attention'));

      await waitFor(() => {
        expect(adminBookingApi.getBookings).toHaveBeenLastCalledWith(
          expect.objectContaining({
            bookingCode: 'CS-DRAFT-01',
            customer: 'Nguyễn Văn Draft',
            needsAttention: true,
          }),
          expect.any(AbortSignal),
        );
      });
      expect(customerInput.value).toBe('Nguyễn Văn Draft');
      expect(codeInput.value).toBe('CS-DRAFT-01');
    });

    it('cleanses impossible/invalid filter query params and blocks invalid code/date-range submission (CWB-100, CWB-120)', async () => {
      const user = userEvent.setup();
      renderComponent('/admin/bookings?date=2027-02-31&bookingCode=ABC');

      await screen.findByText('CS-20261003-USER');
      expect(adminBookingApi.getBookings).not.toHaveBeenCalledWith(
        expect.objectContaining({ bookingCode: 'ABC' }),
        expect.anything(),
      );
      expect(adminBookingApi.getRevenue).not.toHaveBeenCalledWith(
        expect.objectContaining({ startDate: '2027-02-31' }),
        expect.anything(),
      );

      await user.type(screen.getByTestId('filter-booking-code-input'), 'ab');
      await user.click(screen.getByTestId('apply-filters-btn'));
      expect(await screen.findByText('Mã đặt phòng phải có ít nhất 4 ký tự')).toBeInTheDocument();

      await user.clear(screen.getByTestId('filter-booking-code-input'));

      const fromInput = screen.getByTestId('filter-from-input');
      const toInput = screen.getByTestId('filter-to-input');
      fireEvent.change(fromInput, { target: { value: '2026-10-01' } });
      await user.click(screen.getByTestId('apply-filters-btn'));
      expect(await screen.findByText('Vui lòng chọn cả Từ ngày và Đến ngày')).toBeInTheDocument();
      expect(toInput).toHaveAttribute('aria-invalid', 'true');
      expect(toInput).toHaveAttribute('aria-describedby', 'filter-date-range-error');

      fireEvent.change(fromInput, { target: { value: '' } });
      fireEvent.change(toInput, { target: { value: '2026-10-01' } });
      await user.click(screen.getByTestId('apply-filters-btn'));
      expect(await screen.findByText('Vui lòng chọn cả Từ ngày và Đến ngày')).toBeInTheDocument();

      fireEvent.change(fromInput, { target: { value: '2026-10-05' } });
      fireEvent.change(toInput, { target: { value: '2026-10-01' } });
      await user.click(screen.getByTestId('apply-filters-btn'));
      expect(await screen.findByText('Từ ngày không được sau Đến ngày')).toBeInTheDocument();

      fromInput.setAttribute('type', 'text');
      fireEvent.change(fromInput, { target: { value: '2027-02-31' } });
      fireEvent.change(toInput, { target: { value: '2027-03-01' } });
      await user.click(screen.getByTestId('apply-filters-btn'));

      expect(await screen.findByText('Ngày lọc không hợp lệ')).toBeInTheDocument();

      fireEvent.change(fromInput, { target: { value: '2026-01-01' } });
      fireEvent.change(toInput, { target: { value: '2026-04-03' } });
      await user.click(screen.getByTestId('apply-filters-btn'));
      expect(await screen.findByText('Khoảng ngày lọc tối đa 92 ngày')).toBeInTheDocument();
    });

    it('keeps quick-filter checkbox unchecked when another draft filter fails validation (R1-02)', async () => {
      const user = userEvent.setup();
      renderComponent();

      await screen.findByText('CS-20261003-USER');
      await user.type(screen.getByTestId('filter-booking-code-input'), 'ab');
      const refundCheckbox = screen.getByTestId('filter-needs-refund');
      await user.click(refundCheckbox);

      expect(await screen.findByText('Mã đặt phòng phải có ít nhất 4 ký tự')).toBeInTheDocument();
      expect(refundCheckbox).not.toBeChecked();
      expect(adminBookingApi.getBookings).not.toHaveBeenCalledWith(
        expect.objectContaining({ needsRefund: true }),
        expect.anything(),
      );
    });

    it('normalizes uppercase roomId and preserves selection via fallback option if room loading fails (R1-03)', async () => {
      const uppercaseId = '11111111-1111-4111-8111-111111111111'.toUpperCase();
      vi.mocked(adminRoomApi.getAdminRooms).mockRejectedValueOnce(new Error('Network down'));

      renderComponent(`/admin/bookings?roomId=${uppercaseId}`);

      await waitFor(() => {
        expect(adminBookingApi.getBookings).toHaveBeenCalledWith(
          expect.objectContaining({ roomId: uppercaseId.toLowerCase() }),
          expect.any(AbortSignal),
        );
      });
      expect(screen.getByTestId('filter-room-select')).toHaveValue(uppercaseId.toLowerCase());
    });

    it('clears stale revenue figures when getRevenue fails on filter change (R1-04)', async () => {
      const user = userEvent.setup();
      renderComponent();

      expect(await screen.findByTestId('revenue-summary-card')).toBeInTheDocument();

      vi.mocked(adminBookingApi.getRevenue).mockRejectedValueOnce({
        response: { data: { message: 'Lỗi tải doanh thu mới' } },
      });

      await user.selectOptions(
        screen.getByTestId('filter-room-select'),
        '11111111-1111-4111-8111-111111111111',
      );
      await user.click(screen.getByTestId('apply-filters-btn'));

      expect(await screen.findByTestId('revenue-error-message')).toHaveTextContent(
        'Lỗi tải doanh thu mới',
      );
      expect(screen.queryByTestId('revenue-summary-card')).not.toBeInTheDocument();
    });

    it('reschedules a PAID booking via dialog with required reason and price-delta confirmation (CWB-98)', async () => {
      const user = userEvent.setup();
      const futureDay = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);
      const vnDateStr = formatVnDate(futureDay);
      const origStart = new Date(`${vnDateStr}T09:00:00.000+07:00`).toISOString();
      const origEnd = new Date(`${vnDateStr}T11:00:00.000+07:00`).toISOString();

      const paidBooking: AdminBookingItem = {
        ...mockBookingsList[0],
        id: 'booking-paid-resched',
        bookingCode: 'CS-20261205-PAID',
        room: { id: 'room-1', name: 'Phòng Hội Thảo A' },
        startTime: origStart,
        endTime: origEnd,
        totalAmount: '400000.00',
        status: 'CONFIRMED',
        paymentStatus: 'PAID',
        paymentMethod: 'QR',
      };

      vi.mocked(adminBookingApi.getBookings).mockResolvedValue({
        success: true,
        message: 'OK',
        data: {
          items: [paidBooking],
          pagination: { page: 1, limit: 10, total: 1, totalPages: 1 },
        },
      });

      vi.mocked(roomApi.getRooms).mockResolvedValue({
        success: true,
        message: 'OK',
        data: {
          items: [
            {
              id: 'room-1',
              name: 'Phòng Hội Thảo A',
              capacity: 6,
              pricePerHour: '200000.00',
              status: 'AVAILABLE',
              coverImage: null,
              amenities: [],
            },
            {
              id: 'room-2',
              name: 'Phòng VIP B',
              capacity: 10,
              pricePerHour: '300000.00',
              status: 'AVAILABLE',
              coverImage: null,
              amenities: [],
            },
          ],
          pagination: { page: 1, limit: 100, total: 2, totalPages: 1 },
        },
      });

      vi.mocked(roomApi.getAvailability).mockResolvedValue({
        success: true,
        message: 'OK',
        data: {
          roomId: 'room-2',
          date: vnDateStr,
          timezone: 'Asia/Ho_Chi_Minh',
          slots: create48Slots(vnDateStr),
          maxAdvanceDays: 60,
        },
      });

      vi.mocked(adminBookingApi.rescheduleBooking).mockResolvedValue({
        success: true,
        message: 'Đổi lịch đặt phòng thành công',
        data: {
          ...paidBooking,
          room: { id: 'room-2', name: 'Phòng VIP B' },
          totalAmount: '600000.00',
        },
      });

      renderComponent();

      const trigger = await screen.findByTestId('reschedule-booking-btn-booking-paid-resched');
      await user.click(trigger);

      expect(await screen.findByTestId('reschedule-dialog-content')).toBeInTheDocument();
      const roomSelect = await screen.findByTestId('reschedule-room-select');
      await user.selectOptions(roomSelect, 'room-2');

      const slot1300 = await screen.findByTestId('time-slot-13:00');
      const slot1430 = await screen.findByTestId('time-slot-14:30');
      await user.click(slot1300);
      await user.click(slot1430);

      expect(await screen.findByTestId('reschedule-paid-delta-warning')).toBeInTheDocument();
      expect(screen.getByTestId('reschedule-confirm-btn')).toBeDisabled();

      await user.click(screen.getByTestId('reschedule-ack-price-delta'));
      await user.type(screen.getByTestId('reschedule-reason-input'), 'Khách nâng cấp phòng VIP');

      const confirmBtn = screen.getByTestId('reschedule-confirm-btn');
      expect(confirmBtn).toBeEnabled();
      await user.click(confirmBtn);

      await waitFor(() => {
        expect(adminBookingApi.rescheduleBooking).toHaveBeenCalledWith(
          'booking-paid-resched',
          expect.objectContaining({
            roomId: 'room-2',
            reason: 'Khách nâng cấp phòng VIP',
            acknowledgePriceDelta: true,
          }),
          expect.any(AbortSignal),
        );
      });

      await waitFor(() => {
        expect(adminBookingApi.getBookings).toHaveBeenCalledTimes(2);
        expect(adminBookingApi.getRevenue).toHaveBeenCalledTimes(2);
      });
    });

    it('blocks submit with whitespace-only reason and shows inline error (CWB-98)', async () => {
      const user = userEvent.setup();
      const futureDay = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);
      const vnDateStr = formatVnDate(futureDay);
      const unpaidBooking: AdminBookingItem = {
        ...mockBookingsList[0],
        id: 'booking-unpaid-reason',
        bookingCode: 'CS-20261205-RSN',
        room: { id: 'room-1', name: 'Phòng Hội Thảo A' },
        startTime: new Date(`${vnDateStr}T09:00:00.000+07:00`).toISOString(),
        endTime: new Date(`${vnDateStr}T11:00:00.000+07:00`).toISOString(),
        totalAmount: '400000.00',
        status: 'CONFIRMED',
        paymentStatus: 'UNPAID',
      };

      vi.mocked(adminBookingApi.getBookings).mockResolvedValue(
        mockBookingsResponse([unpaidBooking], 1),
      );
      vi.mocked(roomApi.getRooms).mockResolvedValue({
        success: true,
        message: 'OK',
        data: {
          items: [
            {
              id: 'room-1',
              name: 'Phòng Hội Thảo A',
              capacity: 6,
              pricePerHour: '200000.00',
              status: 'AVAILABLE',
              coverImage: null,
              amenities: [],
            },
          ],
          pagination: { page: 1, limit: 100, total: 1, totalPages: 1 },
        },
      });
      vi.mocked(roomApi.getAvailability).mockResolvedValue({
        success: true,
        message: 'OK',
        data: {
          roomId: 'room-1',
          date: vnDateStr,
          timezone: 'Asia/Ho_Chi_Minh',
          slots: create48Slots(vnDateStr),
          maxAdvanceDays: 60,
        },
      });

      renderComponent();

      await user.click(await screen.findByTestId('reschedule-booking-btn-booking-unpaid-reason'));
      await user.click(await screen.findByTestId('time-slot-13:00'));
      await user.click(await screen.findByTestId('time-slot-14:30'));
      await user.type(screen.getByTestId('reschedule-reason-input'), '   ');
      await user.click(screen.getByTestId('reschedule-confirm-btn'));

      expect(await screen.findByText('Vui lòng nhập lý do đổi lịch')).toBeInTheDocument();
      expect(adminBookingApi.rescheduleBooking).not.toHaveBeenCalled();
    });

    it('handles 409 PAID_BOOKING_PRICE_MISMATCH fallback with server previousTotal and negative PAID delta (CWB-98)', async () => {
      const user = userEvent.setup();
      const futureDay = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);
      const vnDateStr = formatVnDate(futureDay);
      const paidBooking: AdminBookingItem = {
        ...mockBookingsList[0],
        id: 'booking-paid-409',
        bookingCode: 'CS-20261205-P409',
        room: { id: 'room-1', name: 'Phòng Hội Thảo A' },
        startTime: new Date(`${vnDateStr}T09:00:00.000+07:00`).toISOString(),
        endTime: new Date(`${vnDateStr}T11:00:00.000+07:00`).toISOString(),
        totalAmount: '400000.00',
        status: 'CONFIRMED',
        paymentStatus: 'PAID',
        paymentMethod: 'QR',
      };

      vi.mocked(adminBookingApi.getBookings).mockResolvedValue(
        mockBookingsResponse([paidBooking], 1),
      );
      vi.mocked(roomApi.getRooms).mockResolvedValue({
        success: true,
        message: 'OK',
        data: {
          items: [
            {
              id: 'room-1',
              name: 'Phòng Hội Thảo A',
              capacity: 6,
              pricePerHour: '200000.00',
              status: 'AVAILABLE',
              coverImage: null,
              amenities: [],
            },
          ],
          pagination: { page: 1, limit: 100, total: 1, totalPages: 1 },
        },
      });
      vi.mocked(roomApi.getAvailability).mockResolvedValue({
        success: true,
        message: 'OK',
        data: {
          roomId: 'room-1',
          date: vnDateStr,
          timezone: 'Asia/Ho_Chi_Minh',
          slots: create48Slots(vnDateStr),
          maxAdvanceDays: 60,
        },
      });

      vi.mocked(adminBookingApi.rescheduleBooking)
        .mockRejectedValueOnce({
          response: {
            status: 409,
            data: {
              code: 'PAID_BOOKING_PRICE_MISMATCH',
              message: 'Tổng tiền mới khác số tiền đã thanh toán',
              details: {
                previousTotal: '450000.00',
                newTotal: '600000.00',
                difference: '150000.00',
              },
            },
          },
        })
        .mockResolvedValueOnce({
          success: true,
          message: 'OK',
          data: { ...paidBooking, totalAmount: '600000.00' },
        });

      renderComponent();

      await user.click(await screen.findByTestId('reschedule-booking-btn-booking-paid-409'));
      // First check negative delta wording (1h on 200k/h = 200k vs 400k paid -> -200k)
      await user.click(await screen.findByTestId('time-slot-12:00'));
      await user.click(await screen.findByTestId('time-slot-12:30'));
      const negWarning = await screen.findByTestId('reschedule-paid-delta-warning');
      expect(negWarning).toHaveTextContent('Cần hoàn trả cho khách tại quầy:');
      expect(negWarning).toHaveTextContent(/-\s*200\.000/);
      expect(screen.getByTestId('reschedule-confirm-btn')).toBeDisabled();

      // Switch to 2h slot (same client estimate 400k -> no pre-submit delta warning), then hit server 409 fallback
      await user.click(await screen.findByTestId('time-slot-13:00'));
      await user.click(await screen.findByTestId('time-slot-14:30'));
      expect(screen.queryByTestId('reschedule-paid-delta-warning')).not.toBeInTheDocument();

      await user.type(screen.getByTestId('reschedule-reason-input'), 'Đổi sang buổi chiều');
      await user.click(screen.getByTestId('reschedule-confirm-btn'));

      const fallbackWarning = await screen.findByTestId('reschedule-paid-delta-warning');
      expect(fallbackWarning).toHaveTextContent('450.000');
      expect(fallbackWarning).toHaveTextContent(/\+\s*150\.000/);
      expect(screen.getByTestId('reschedule-confirm-btn')).toBeDisabled();

      await user.click(screen.getByTestId('reschedule-ack-price-delta'));
      expect(screen.getByTestId('reschedule-confirm-btn')).toBeEnabled();
      await user.click(screen.getByTestId('reschedule-confirm-btn'));

      await waitFor(() => {
        expect(adminBookingApi.rescheduleBooking).toHaveBeenNthCalledWith(
          2,
          'booking-paid-409',
          expect.objectContaining({
            reason: 'Đổi sang buổi chiều',
            acknowledgePriceDelta: true,
          }),
          expect.any(AbortSignal),
        );
      });
    });

    it('renders neutral zero-net delta copy on 409 PAID_BOOKING_PRICE_MISMATCH with 0.00 difference (CWB-126)', async () => {
      const user = userEvent.setup();
      const futureDay = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);
      const vnDateStr = formatVnDate(futureDay);
      const paidBooking: AdminBookingItem = {
        ...mockBookingsList[0],
        id: 'booking-paid-zero-409',
        bookingCode: 'CS-20261205-Z409',
        room: { id: 'room-1', name: 'Phòng Hội Thảo A' },
        startTime: new Date(`${vnDateStr}T09:00:00.000+07:00`).toISOString(),
        endTime: new Date(`${vnDateStr}T11:00:00.000+07:00`).toISOString(),
        totalAmount: '400000.00',
        status: 'CONFIRMED',
        paymentStatus: 'PAID',
        paymentMethod: 'QR',
      };

      vi.mocked(adminBookingApi.getBookings).mockResolvedValue(
        mockBookingsResponse([paidBooking], 1),
      );
      vi.mocked(roomApi.getRooms).mockResolvedValue({
        success: true,
        message: 'OK',
        data: {
          items: [
            {
              id: 'room-1',
              name: 'Phòng Hội Thảo A',
              capacity: 6,
              pricePerHour: '200000.00',
              status: 'AVAILABLE',
              coverImage: null,
              amenities: [],
            },
          ],
          pagination: { page: 1, limit: 100, total: 1, totalPages: 1 },
        },
      });
      vi.mocked(roomApi.getAvailability).mockResolvedValue({
        success: true,
        message: 'OK',
        data: {
          roomId: 'room-1',
          date: vnDateStr,
          timezone: 'Asia/Ho_Chi_Minh',
          slots: create48Slots(vnDateStr),
          maxAdvanceDays: 60,
        },
      });

      vi.mocked(adminBookingApi.rescheduleBooking)
        .mockRejectedValueOnce({
          response: {
            status: 409,
            data: {
              code: 'PAID_BOOKING_PRICE_MISMATCH',
              message: 'Tổng tiền mới khác số tiền đã thanh toán',
              details: {
                previousTotal: '400000.00',
                newTotal: '400000.00',
                difference: '0.00',
              },
            },
          },
        })
        .mockResolvedValueOnce({
          success: true,
          message: 'OK',
          data: { ...paidBooking, totalAmount: '400000.00' },
        });

      renderComponent();

      await user.click(await screen.findByTestId('reschedule-booking-btn-booking-paid-zero-409'));
      await user.click(await screen.findByTestId('time-slot-13:00'));
      await user.click(await screen.findByTestId('time-slot-14:30'));
      await user.type(screen.getByTestId('reschedule-reason-input'), 'Đổi lịch không đổi tổng');
      await user.click(screen.getByTestId('reschedule-confirm-btn'));

      const zeroDeltaWarning = await screen.findByTestId('reschedule-paid-delta-warning');
      expect(zeroDeltaWarning).toHaveTextContent('Chênh lệch ròng:');
      expect(zeroDeltaWarning).toHaveTextContent('0 đ');
      expect(zeroDeltaWarning).not.toHaveTextContent('Cần hoàn trả cho khách tại quầy');
      expect(zeroDeltaWarning).not.toHaveTextContent('- 0');
      expect(screen.getByTestId('reschedule-confirm-btn')).toBeDisabled();

      await user.click(screen.getByTestId('reschedule-ack-price-delta'));
      expect(screen.getByTestId('reschedule-confirm-btn')).toBeEnabled();
      await user.click(screen.getByTestId('reschedule-confirm-btn'));

      await waitFor(() => {
        expect(adminBookingApi.rescheduleBooking).toHaveBeenNthCalledWith(
          2,
          'booking-paid-zero-409',
          expect.objectContaining({
            acknowledgePriceDelta: true,
          }),
          expect.any(AbortSignal),
        );
      });
    });
  });
});
