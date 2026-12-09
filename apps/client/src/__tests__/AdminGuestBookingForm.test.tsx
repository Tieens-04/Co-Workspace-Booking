import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AdminGuestBookingForm } from '../components/AdminGuestBookingForm';
import { roomApi } from '../services/room.api';
import { adminBookingApi } from '../services/admin-booking.api';
import { adminUserApi, AdminUserItem } from '../services/admin-user.api';
import { RoomListItem, RoomAvailabilitySlot } from '../types/room';
import { AdminBookingItem } from '../types/admin-booking';
import {
  formatVnDate,
  formatVnDateTimeLocal,
  getCoveredVnDates,
  getVietnamTodayString,
  isWithinOperatingHours,
} from '../utils/bookingTime';

vi.mock('../services/room.api', () => ({
  roomApi: {
    getRooms: vi.fn(),
    getAvailability: vi.fn(),
  },
}));

vi.mock('../services/admin-booking.api', () => ({
  adminBookingApi: {
    createGuestBooking: vi.fn(),
    createCustomerBooking: vi.fn(),
  },
}));

vi.mock('../services/admin-user.api', () => ({
  adminUserApi: {
    list: vi.fn(),
  },
}));

const mockRooms: RoomListItem[] = [
  {
    id: 'room-uuid-1',
    name: 'Phòng Hội Thảo Alpha',
    capacity: 12,
    pricePerHour: '200.00',
    status: 'AVAILABLE',
    coverImage: null,
    amenities: [],
  },
  {
    id: 'room-uuid-2',
    name: 'Phòng Bảo Trì Beta',
    capacity: 4,
    pricePerHour: '100.00',
    status: 'MAINTENANCE',
    coverImage: null,
    amenities: [],
  },
];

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

describe('AdminGuestBookingForm Component Tests', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(roomApi.getRooms).mockResolvedValue({
      success: true,
      message: 'OK',
      data: {
        items: mockRooms,
        pagination: { page: 1, limit: 10, total: 2, totalPages: 1 },
      },
    });
    vi.mocked(roomApi.getAvailability).mockImplementation(async (rId, date) => ({
      success: true,
      message: 'OK',
      data: {
        roomId: rId,
        date: date as string,
        timezone: 'Asia/Ho_Chi_Minh',
        slots: create48Slots(date as string),
      },
    }));
  });

  const renderComponent = (props?: {
    isOpen?: boolean;
    onToggleOpen?: () => void;
    onBookingCreated?: (b: AdminBookingItem) => void;
    principalId?: string;
  }) => {
    return render(
      <AdminGuestBookingForm
        isOpen={props?.isOpen ?? true}
        onToggleOpen={props?.onToggleOpen ?? vi.fn()}
        onBookingCreated={props?.onBookingCreated}
        principalId={props?.principalId}
      />,
    );
  };

  it('renders contact fields, room selector, and disables MAINTENANCE rooms', async () => {
    renderComponent();

    await waitFor(() => {
      expect(screen.getByTestId('guest-room-select')).toBeInTheDocument();
    });

    expect(screen.getByTestId('guest-name-input')).toBeInTheDocument();
    expect(screen.getByTestId('guest-phone-input')).toBeInTheDocument();

    const options = screen.getAllByRole('option');
    // First option: -- Chọn phòng --
    // Second option: Alpha (AVAILABLE, enabled)
    // Third option: Beta (MAINTENANCE, disabled)
    expect(options).toHaveLength(3);
    expect(options[1]).toHaveTextContent('Phòng Hội Thảo Alpha');
    expect(options[1]).not.toBeDisabled();
    expect(options[2]).toHaveTextContent(/Phòng Bảo Trì Beta.*Đang bảo trì/);
    expect(options[2]).toBeDisabled();
  });

  it('validates required fields and shows error messages when submitted empty', async () => {
    const user = userEvent.setup();
    renderComponent();

    await waitFor(() => {
      expect(screen.getByTestId('guest-submit-btn')).toBeInTheDocument();
    });

    const submitBtn = screen.getByTestId('guest-submit-btn');
    await user.click(submitBtn);

    expect(screen.getByText('Tên khách hàng không được để trống')).toBeInTheDocument();
    expect(screen.getByText('Số điện thoại không được để trống')).toBeInTheDocument();
    expect(screen.getByText('Vui lòng chọn phòng làm việc')).toBeInTheDocument();
  });

  it('validates phone number format ("abc") client-side and has inputMode="tel" (CWB-74)', async () => {
    const user = userEvent.setup();
    renderComponent();

    const phoneInput = screen.getByTestId('guest-phone-input');
    expect(phoneInput).toHaveAttribute('inputMode', 'tel');

    await user.type(screen.getByTestId('guest-name-input'), 'Khách A');
    await user.type(phoneInput, 'abc');

    const submitBtn = screen.getByTestId('guest-submit-btn');
    await user.click(submitBtn);

    expect(screen.getByText('Số điện thoại không đúng định dạng')).toBeInTheDocument();
    expect(adminBookingApi.createGuestBooking).not.toHaveBeenCalled();

    // Verify punctuation-only input is rejected
    await user.clear(phoneInput);
    await user.type(phoneInput, '- .');
    await user.click(submitBtn);
    expect(screen.getByText('Số điện thoại không đúng định dạng')).toBeInTheDocument();
    expect(adminBookingApi.createGuestBooking).not.toHaveBeenCalled();
  });

  it('submits valid guest booking payload and displays success summary', async () => {
    const slot = getFutureSlot(4, 2);
    const mockCreatedBooking: AdminBookingItem = {
      id: 'created-guest-id-1',
      bookingCode: 'CS-20261003-WXYZ',
      room: {
        id: 'room-uuid-1',
        name: 'Phòng Hội Thảo Alpha',
      },
      startTime: slot.startDate.toISOString(),
      endTime: slot.endDate.toISOString(),
      totalAmount: '400000.00',
      checkedInAt: null,
      attendanceTrackingEnabled: false,
      note: 'Khách vãng lai VIP',
      status: 'CONFIRMED',
      paymentStatus: 'UNPAID',
      paymentMethod: null,
      customer: {
        kind: 'GUEST',
        name: 'Nguyễn Văn Vãng Lai',
        phone: '0912345678',
      },
    };

    vi.mocked(adminBookingApi.createGuestBooking).mockResolvedValueOnce({
      success: true,
      message: 'Đặt phòng cho khách vãng lai thành công',
      data: mockCreatedBooking,
    });

    const onBookingCreated = vi.fn();
    const user = userEvent.setup();
    renderComponent({ onBookingCreated });

    await waitFor(() => {
      expect(screen.getByTestId('guest-room-select')).toBeInTheDocument();
    });

    // Fill contact
    await user.type(screen.getByTestId('guest-name-input'), 'Nguyễn Văn Vãng Lai');
    await user.type(screen.getByTestId('guest-phone-input'), '0912345678');

    // Select room
    await user.selectOptions(screen.getByTestId('guest-room-select'), 'room-uuid-1');

    // Fill start and end times
    await waitFor(() => {
      expect(screen.getByTestId('guest-start-time-input')).toBeInTheDocument();
    });

    fireEvent.change(screen.getByTestId('guest-start-time-input'), {
      target: { value: slot.startTime },
    });
    fireEvent.change(screen.getByTestId('guest-end-time-input'), {
      target: { value: slot.endTime },
    });

    // Fill note
    await user.type(screen.getByTestId('guest-note-input'), 'Khách vãng lai VIP');

    // Submit
    const submitBtn = screen.getByTestId('guest-submit-btn');
    await user.click(submitBtn);

    await waitFor(() => {
      expect(screen.getByTestId('guest-booking-success-box')).toBeInTheDocument();
    });

    expect(screen.getByText('CS-20261003-WXYZ')).toBeInTheDocument();
    expect(screen.getByText('Nguyễn Văn Vãng Lai')).toBeInTheDocument();
    expect(onBookingCreated).toHaveBeenCalledWith(mockCreatedBooking);

    // Assert exact arguments passed to createGuestBooking
    expect(adminBookingApi.createGuestBooking).toHaveBeenCalledWith(
      {
        roomId: 'room-uuid-1',
        startTime: slot.startDate.toISOString(),
        endTime: slot.endDate.toISOString(),
        guestName: 'Nguyễn Văn Vãng Lai',
        guestPhone: '0912345678',
        note: 'Khách vãng lai VIP',
      },
      expect.any(AbortSignal),
      expect.stringMatching(/^[A-Za-z0-9_-]{8,64}$/),
    );
  });

  it('handles 409 BOOKING_CONFLICT by showing conflict error and refreshing availability', async () => {
    const slot = getFutureSlot(4, 2);

    vi.mocked(adminBookingApi.createGuestBooking).mockRejectedValueOnce({
      response: {
        status: 409,
        data: {
          code: 'BOOKING_CONFLICT',
          message: 'Khung giờ này đã có người đặt, vui lòng chọn khung giờ khác.',
        },
      },
    });

    const user = userEvent.setup();
    renderComponent();

    await waitFor(() => {
      expect(screen.getByTestId('guest-room-select')).toBeInTheDocument();
    });

    await user.type(screen.getByTestId('guest-name-input'), 'Khách B');
    await user.type(screen.getByTestId('guest-phone-input'), '0988776655');
    await user.selectOptions(screen.getByTestId('guest-room-select'), 'room-uuid-1');

    await waitFor(() => {
      expect(screen.getByTestId('guest-start-time-input')).toBeInTheDocument();
    });

    fireEvent.change(screen.getByTestId('guest-start-time-input'), {
      target: { value: slot.startTime },
    });
    fireEvent.change(screen.getByTestId('guest-end-time-input'), {
      target: { value: slot.endTime },
    });

    // Wait for availability to finish loading so submit button is enabled
    await waitFor(() => {
      expect(screen.getByTestId('guest-submit-btn')).not.toBeDisabled();
    });

    const callsBeforeSubmit = vi.mocked(roomApi.getAvailability).mock.calls.length;

    const submitBtn = screen.getByTestId('guest-submit-btn');
    await user.click(submitBtn);

    await waitFor(() => {
      expect(screen.getByTestId('guest-booking-error-general')).toBeInTheDocument();
    });

    expect(screen.getByText(/Khung giờ này đã có người đặt/i)).toBeInTheDocument();

    // Verify availability was refreshed after conflict for all covered dates (N1 Regression)
    const coveredDates = getCoveredVnDates(slot.startDate, slot.endDate);
    await waitFor(() => {
      const callsAfterSubmit = vi
        .mocked(roomApi.getAvailability)
        .mock.calls.slice(callsBeforeSubmit);
      expect(callsAfterSubmit.length).toBeGreaterThanOrEqual(coveredDates.length);
      const refreshedDates = callsAfterSubmit.map((c) => c[1]);
      for (const d of coveredDates) {
        expect(refreshedDates).toContain(d);
      }
    });
  });

  it('rejects overnight guest booking before calling the API', async () => {
    const user = userEvent.setup();
    renderComponent();
    await user.type(screen.getByTestId('guest-name-input'), 'Khách Đêm');
    await user.type(screen.getByTestId('guest-phone-input'), '0988776655');
    await user.selectOptions(await screen.findByTestId('guest-room-select'), 'room-uuid-1');
    const baseDate = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const tomorrow = formatVnDate(baseDate);
    const dayAfter = formatVnDate(new Date(baseDate.getTime() + 24 * 60 * 60 * 1000));
    fireEvent.change(screen.getByTestId('guest-start-time-input'), {
      target: { value: `${tomorrow}T23:00` },
    });
    fireEvent.change(screen.getByTestId('guest-end-time-input'), {
      target: { value: `${dayAfter}T01:00` },
    });
    await waitFor(() => expect(screen.getByTestId('guest-submit-btn')).toBeEnabled());
    await user.click(screen.getByTestId('guest-submit-btn'));
    expect(await screen.findByText(/Chỉ được đặt phòng từ 07:00 đến 22:00/)).toBeInTheDocument();
    expect(screen.queryByTestId('guest-booking-price-preview')).not.toBeInTheDocument();
    expect(adminBookingApi.createGuestBooking).not.toHaveBeenCalled();
  });

  it('resets form and clears previous session state when principalId changes (F2 Regression)', async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <AdminGuestBookingForm isOpen={true} onToggleOpen={vi.fn()} principalId="admin-session-1" />,
    );

    await waitFor(() => {
      expect(screen.getByTestId('guest-room-select')).toBeInTheDocument();
    });

    await user.type(screen.getByTestId('guest-name-input'), 'Draft Name A');
    await user.type(screen.getByTestId('guest-phone-input'), '0911223344');
    await user.selectOptions(screen.getByTestId('guest-room-select'), 'room-uuid-1');

    expect(screen.getByTestId('guest-name-input')).toHaveValue('Draft Name A');
    expect(screen.getByTestId('guest-phone-input')).toHaveValue('0911223344');
    expect(screen.getByTestId('guest-room-select')).toHaveValue('room-uuid-1');

    // Admin switches account
    rerender(
      <AdminGuestBookingForm isOpen={true} onToggleOpen={vi.fn()} principalId="admin-session-2" />,
    );

    // Form inputs and selection must be reset to protect previous session draft
    expect(screen.getByTestId('guest-name-input')).toHaveValue('');
    expect(screen.getByTestId('guest-phone-input')).toHaveValue('');
    expect(screen.getByTestId('guest-room-select')).toHaveValue('');
  });

  it('aborts in-flight request and suppresses submission if admin session switches during preflight (F2 Regression)', async () => {
    const baseDate = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const tomorrowStr = formatVnDate(baseDate);
    const startIsoLocal = `${tomorrowStr}T10:00`;
    const endIsoLocal = `${tomorrowStr}T12:00`;

    let isInitialLoaded = false;
    let preflightSignal: AbortSignal | undefined;
    let resolvePreflight: (value: any) => void;
    const preflightPromise = new Promise((resolve) => {
      resolvePreflight = resolve;
    });

    vi.mocked(roomApi.getAvailability).mockImplementation(async (rId, date, signal) => {
      if (!isInitialLoaded) {
        return {
          success: true,
          message: 'OK',
          data: {
            roomId: rId,
            date: date as string,
            timezone: 'Asia/Ho_Chi_Minh',
            slots: create48Slots(date as string),
          },
        };
      }
      preflightSignal = signal;
      return preflightPromise as any;
    });

    const user = userEvent.setup();
    const { rerender } = render(
      <AdminGuestBookingForm isOpen={true} onToggleOpen={vi.fn()} principalId="admin-session-1" />,
    );

    await waitFor(() => {
      expect(screen.getByTestId('guest-room-select')).toBeInTheDocument();
    });

    await user.type(screen.getByTestId('guest-name-input'), 'Guest of Admin 1');
    await user.type(screen.getByTestId('guest-phone-input'), '0911223344');
    await user.selectOptions(screen.getByTestId('guest-room-select'), 'room-uuid-1');

    await waitFor(() => {
      expect(screen.getByTestId('guest-start-time-input')).toBeInTheDocument();
    });

    fireEvent.change(screen.getByTestId('guest-start-time-input'), {
      target: { value: startIsoLocal },
    });
    fireEvent.change(screen.getByTestId('guest-end-time-input'), {
      target: { value: endIsoLocal },
    });

    // Wait for initial availability to load and submit button to be enabled
    await waitFor(() => {
      expect(screen.getByTestId('guest-submit-btn')).not.toBeDisabled();
    });

    // Enable preflight interception
    isInitialLoaded = true;

    // Click submit in session 1
    await user.click(screen.getByTestId('guest-submit-btn'));

    // Verify preflight actually started and captured signal
    await waitFor(() => {
      expect(preflightSignal).toBeDefined();
    });
    expect(preflightSignal?.aborted).toBe(false);

    // Admin switches to session 2 while preflight is in flight
    rerender(
      <AdminGuestBookingForm isOpen={true} onToggleOpen={vi.fn()} principalId="admin-session-2" />,
    );

    // Verify preflight signal was aborted by session switch cleanup
    expect(preflightSignal?.aborted).toBe(true);

    // Resolve preflight from session 1
    resolvePreflight!({
      success: true,
      message: 'OK',
      data: {
        roomId: 'room-uuid-1',
        date: tomorrowStr,
        timezone: 'Asia/Ho_Chi_Minh',
        slots: create48Slots(tomorrowStr),
      },
    });

    // Wait a tick
    await new Promise((r) => setTimeout(r, 50));

    // Must NOT have executed createGuestBooking under the new session
    expect(adminBookingApi.createGuestBooking).not.toHaveBeenCalled();
  });

  it('displays error message and retry button when room fetch fails, and recovers on retry (F3 Regression)', async () => {
    vi.mocked(roomApi.getRooms).mockRejectedValueOnce(new Error('Network error'));
    const user = userEvent.setup();
    renderComponent();

    await waitFor(() => {
      expect(screen.getByTestId('guest-rooms-error')).toBeInTheDocument();
    });
    expect(screen.getByTestId('guest-retry-rooms-btn')).toBeInTheDocument();

    // Now allow rooms fetch to succeed on retry
    vi.mocked(roomApi.getRooms).mockResolvedValueOnce({
      success: true,
      message: 'OK',
      data: {
        items: mockRooms,
        pagination: { page: 1, limit: 10, total: 2, totalPages: 1 },
      },
    });

    await user.click(screen.getByTestId('guest-retry-rooms-btn'));

    await waitFor(() => {
      expect(screen.queryByTestId('guest-rooms-error')).not.toBeInTheDocument();
    });
    expect(screen.getByText(/Phòng Hội Thảo Alpha.*200.*12 người/)).toBeInTheDocument();
  });

  it('displays error message and retry button when availability fetch fails, and disables submit button (F3 Regression)', async () => {
    vi.mocked(roomApi.getAvailability).mockRejectedValueOnce(
      new Error('Failed to load availability slots'),
    );
    const user = userEvent.setup();
    renderComponent();

    await waitFor(() => {
      expect(screen.getByTestId('guest-room-select')).toBeInTheDocument();
    });

    await user.selectOptions(screen.getByTestId('guest-room-select'), 'room-uuid-1');

    await waitFor(() => {
      expect(screen.getByTestId('guest-availability-error')).toBeInTheDocument();
    });
    expect(screen.getByTestId('guest-retry-availability-btn')).toBeInTheDocument();

    // Submit button must be disabled while availability has error
    expect(screen.getByTestId('guest-submit-btn')).toBeDisabled();

    const todayStr = getVietnamTodayString();

    // Mock successful availability retry
    vi.mocked(roomApi.getAvailability).mockResolvedValueOnce({
      success: true,
      message: 'OK',
      data: {
        roomId: 'room-uuid-1',
        date: todayStr,
        timezone: 'Asia/Ho_Chi_Minh',
        slots: create48Slots(todayStr),
      },
    });

    await user.click(screen.getByTestId('guest-retry-availability-btn'));

    // Assert error alert disappears AND loading state clears
    await waitFor(() => {
      expect(screen.queryByTestId('guest-availability-error')).not.toBeInTheDocument();
      expect(screen.queryByTestId('guest-availability-loading')).not.toBeInTheDocument();
    });

    // Select valid time and verify submit button becomes enabled, proving recovery is complete
    fireEvent.change(screen.getByTestId('guest-start-time-input'), {
      target: { value: `${todayStr}T10:00` },
    });
    fireEvent.change(screen.getByTestId('guest-end-time-input'), {
      target: { value: `${todayStr}T12:00` },
    });

    await waitFor(() => {
      expect(screen.getByTestId('guest-submit-btn')).not.toBeDisabled();
    });
  });

  it('shows closure-specific message when preflight finds CLOSED_SLOT and refreshes availability on 409 ROOM_CLOSED (CWB-86)', async () => {
    const slot = getFutureSlot(4, 2);
    const dateStr = slot.startTime.split('T')[0];
    const user = userEvent.setup();
    renderComponent();

    await waitFor(() => {
      expect(screen.getByTestId('guest-room-select')).toBeInTheDocument();
    });

    await user.type(screen.getByTestId('guest-name-input'), 'Khách Đóng Cửa');
    await user.type(screen.getByTestId('guest-phone-input'), '0912345678');
    await user.selectOptions(screen.getByTestId('guest-room-select'), 'room-uuid-1');

    await waitFor(() => {
      expect(screen.getByTestId('guest-start-time-input')).toBeInTheDocument();
    });

    fireEvent.change(screen.getByTestId('guest-start-time-input'), {
      target: { value: slot.startTime },
    });
    fireEvent.change(screen.getByTestId('guest-end-time-input'), {
      target: { value: slot.endTime },
    });

    await waitFor(() => {
      expect(screen.getByTestId('guest-submit-btn')).not.toBeDisabled();
    });

    // 1. Preflight returns a CLOSED slot inside the selected range
    const closedSlots = create48Slots(dateStr).map((s) =>
      s.startTime === slot.startDate.toISOString()
        ? { ...s, status: 'CLOSED' as const, reason: 'Bảo trì điện' }
        : s,
    );
    vi.mocked(roomApi.getAvailability).mockImplementation(async (rId, d) => ({
      success: true,
      message: 'OK',
      data: {
        roomId: rId,
        date: d as string,
        timezone: 'Asia/Ho_Chi_Minh',
        slots: d === dateStr ? closedSlots : create48Slots(d as string),
      },
    }));

    await user.click(screen.getByTestId('guest-submit-btn'));

    const errBox = await screen.findByTestId('guest-booking-error-general');
    expect(errBox).toHaveTextContent(/đóng cửa/i);
    expect(errBox).not.toHaveTextContent(/đã có người đặt/i);

    // 2. Now preflight returns AVAILABLE, but POST returns 409 ROOM_CLOSED
    vi.mocked(roomApi.getAvailability).mockImplementation(async (rId, d) => ({
      success: true,
      message: 'OK',
      data: {
        roomId: rId,
        date: d as string,
        timezone: 'Asia/Ho_Chi_Minh',
        slots: create48Slots(d as string),
      },
    }));
    vi.mocked(adminBookingApi.createGuestBooking).mockRejectedValueOnce({
      response: {
        status: 409,
        data: {
          code: 'ROOM_CLOSED',
          message: 'Phòng hoặc cơ sở đang đóng cửa trong khoảng thời gian này (Nghỉ lễ)',
        },
      },
    });

    const callsBefore = vi.mocked(roomApi.getAvailability).mock.calls.length;
    await user.click(screen.getByTestId('guest-submit-btn'));

    await waitFor(() => {
      expect(screen.getByTestId('guest-booking-error-general')).toHaveTextContent(
        'Phòng hoặc cơ sở đang đóng cửa trong khoảng thời gian này (Nghỉ lễ)',
      );
    });
    expect(vi.mocked(roomApi.getAvailability).mock.calls.length).toBeGreaterThanOrEqual(
      callsBefore + 2,
    );
  });

  it('switches to registered customer mode, preserves room/time, disables locked/unverified users, and submits createCustomerBooking', async () => {
    const user = userEvent.setup();
    const slot = getFutureSlot(4, 2);

    const eligibleUser: AdminUserItem = {
      id: 'cust-uuid-1',
      email: 'alice@example.com',
      fullName: 'Nguyễn Thị Alice',
      phoneNumber: null,
      role: 'CUSTOMER',
      status: 'ACTIVE',
      emailVerified: true,
      lockedAt: null,
      lockReason: null,
      createdAt: '2026-10-01T00:00:00.000Z',
      bookingCount: 2,
      noShowCount: 0,
      upcomingBookingCount: 1,
      lastBookingAt: null,
    };
    const lockedUser: AdminUserItem = {
      ...eligibleUser,
      id: 'cust-uuid-locked',
      email: 'locked@example.com',
      fullName: 'Khách Bị Khóa',
      status: 'LOCKED',
      lockedAt: '2026-10-02T00:00:00.000Z',
    };
    const unverifiedUser: AdminUserItem = {
      ...eligibleUser,
      id: 'cust-uuid-unverified',
      email: 'unverified@example.com',
      fullName: 'Khách Chưa Xác Thực',
      emailVerified: false,
      upcomingBookingCount: 5,
    };

    vi.mocked(adminUserApi.list).mockResolvedValue({
      success: true,
      message: 'OK',
      data: {
        items: [eligibleUser, lockedUser, unverifiedUser],
        pagination: { page: 1, limit: 10, total: 3, totalPages: 1 },
      },
    });

    const mockCreated: AdminBookingItem = {
      id: 'booking-cust-1',
      bookingCode: 'CS-20261128-C991',
      room: { id: 'room-uuid-1', name: 'Phòng Hội Thảo Alpha' },
      startTime: slot.startDate.toISOString(),
      endTime: slot.endDate.toISOString(),
      checkedInAt: null,
      attendanceTrackingEnabled: true,
      totalAmount: '400.00',
      note: 'Đặt qua quầy',
      status: 'CONFIRMED',
      paymentStatus: 'UNPAID',
      paymentMethod: null,
      customer: {
        kind: 'USER',
        id: eligibleUser.id,
        name: eligibleUser.fullName,
        email: eligibleUser.email,
        phone: null,
      },
    };
    vi.mocked(adminBookingApi.createCustomerBooking).mockResolvedValueOnce({
      success: true,
      message: 'Đặt phòng hộ khách hàng thành công',
      data: mockCreated,
    });

    render(<AdminGuestBookingForm isOpen={true} onToggleOpen={vi.fn()} />);

    await waitFor(() => {
      expect(screen.getByTestId('guest-room-select')).toBeInTheDocument();
    });

    // Pick room, times, and note in default GUEST mode first
    await user.selectOptions(screen.getByTestId('guest-room-select'), 'room-uuid-1');
    await waitFor(() => {
      expect(screen.getByTestId('guest-start-time-input')).toBeInTheDocument();
    });
    fireEvent.change(screen.getByTestId('guest-start-time-input'), {
      target: { value: slot.startTime },
    });
    fireEvent.change(screen.getByTestId('guest-end-time-input'), {
      target: { value: slot.endTime },
    });
    await user.type(screen.getByTestId('guest-note-input'), 'Đặt qua quầy');

    // Switch to registered customer mode and verify room/time/note are preserved
    await user.click(screen.getByTestId('booking-mode-customer'));
    expect((screen.getByTestId('guest-room-select') as HTMLSelectElement).value).toBe(
      'room-uuid-1',
    );
    expect((screen.getByTestId('guest-start-time-input') as HTMLInputElement).value).toBe(
      slot.startTime,
    );
    expect((screen.getByTestId('guest-end-time-input') as HTMLInputElement).value).toBe(
      slot.endTime,
    );
    expect((screen.getByTestId('guest-note-input') as HTMLTextAreaElement).value).toBe(
      'Đặt qua quầy',
    );

    // Verify label associates directly to search input (R1-01) and submit without customer fails
    const searchInput = screen.getByLabelText(/Tìm tài khoản khách/i);
    expect(searchInput).toBe(screen.getByTestId('customer-search-input'));
    await user.click(screen.getByTestId('guest-submit-btn'));
    expect(await screen.findByText('Vui lòng chọn tài khoản khách hàng')).toBeInTheDocument();

    // Search customer via CWB-79 adminUserApi.list
    await user.type(searchInput, 'example.com');
    await waitFor(() => {
      expect(adminUserApi.list).toHaveBeenCalledWith(
        { q: 'example.com', role: 'CUSTOMER', limit: 10 },
        expect.any(AbortSignal),
      );
    });

    const resultsList = screen.getByTestId('customer-search-results');
    expect(resultsList.tagName).toBe('UL');
    expect(resultsList).not.toHaveAttribute('role', 'listbox');

    expect(screen.getByTestId('customer-option-cust-uuid-locked')).toBeDisabled();
    expect(screen.getByTestId('customer-option-cust-uuid-unverified')).toBeDisabled();
    expect(screen.getByText('Đã khóa')).toBeInTheDocument();
    expect(screen.getByText('Chưa xác thực email')).toBeInTheDocument();
    expect(screen.getByText('5/5 đơn sắp tới')).toBeInTheDocument();

    // Select eligible customer and submit
    await user.click(screen.getByTestId('customer-option-cust-uuid-1'));
    expect(screen.getByTestId('selected-customer-card')).toHaveTextContent('alice@example.com');

    await user.click(screen.getByTestId('guest-submit-btn'));

    await waitFor(() => {
      expect(adminBookingApi.createCustomerBooking).toHaveBeenCalledWith(
        {
          customerId: 'cust-uuid-1',
          roomId: 'room-uuid-1',
          startTime: slot.startDate.toISOString(),
          endTime: slot.endDate.toISOString(),
          note: 'Đặt qua quầy',
        },
        expect.any(AbortSignal),
        expect.stringMatching(/^[A-Za-z0-9_-]{8,64}$/),
      );
    });

    const successBox = await screen.findByTestId('guest-booking-success-box');
    expect(successBox).toHaveTextContent('Đặt phòng hộ khách có tài khoản thành công!');
    expect(successBox).toHaveTextContent('alice@example.com');
    expect(successBox).toHaveTextContent(
      'Đơn đã gắn vào lịch sử đặt phòng của khách và email xác nhận đang được gửi qua hàng đợi.',
    );
    expect(successBox).not.toHaveTextContent('()');
    expect(screen.getByTestId('create-another-guest-booking-btn')).toHaveTextContent(
      'Đặt đơn khác hộ khách hàng',
    );
  });

  it('surfaces 409 ACTIVE_BOOKING_LIMIT once and clears alert when switching customer', async () => {
    const user = userEvent.setup();
    const slot = getFutureSlot(4, 2);
    vi.mocked(adminUserApi.list).mockResolvedValue({
      success: true,
      message: 'OK',
      data: {
        items: [
          {
            id: 'cust-cap-1',
            email: 'cap@example.com',
            fullName: 'Khách Đầy Quota',
            phoneNumber: '0911223344',
            role: 'CUSTOMER',
            status: 'ACTIVE',
            emailVerified: true,
            lockedAt: null,
            lockReason: null,
            createdAt: '2026-10-01T00:00:00.000Z',
            bookingCount: 5,
            noShowCount: 0,
            upcomingBookingCount: 5,
            lastBookingAt: null,
          },
        ],
        pagination: { page: 1, limit: 10, total: 1, totalPages: 1 },
      },
    });
    vi.mocked(adminBookingApi.createCustomerBooking).mockRejectedValueOnce({
      response: {
        status: 409,
        data: {
          code: 'ACTIVE_BOOKING_LIMIT',
          message: 'Bạn đã đạt giới hạn 5 lượt đặt phòng sắp tới.',
        },
      },
    });

    render(<AdminGuestBookingForm isOpen={true} onToggleOpen={vi.fn()} />);
    await waitFor(() => expect(screen.getByTestId('guest-room-select')).toBeInTheDocument());

    await user.click(screen.getByTestId('booking-mode-customer'));
    await user.type(screen.getByTestId('customer-search-input'), 'cap@example.com');
    await waitFor(() =>
      expect(screen.getByTestId('customer-option-cust-cap-1')).toBeInTheDocument(),
    );
    await user.click(screen.getByTestId('customer-option-cust-cap-1'));

    await user.selectOptions(screen.getByTestId('guest-room-select'), 'room-uuid-1');
    await waitFor(() => expect(screen.getByTestId('guest-start-time-input')).toBeInTheDocument());
    fireEvent.change(screen.getByTestId('guest-start-time-input'), {
      target: { value: slot.startTime },
    });
    fireEvent.change(screen.getByTestId('guest-end-time-input'), {
      target: { value: slot.endTime },
    });
    await waitFor(() => expect(screen.getByTestId('guest-submit-btn')).not.toBeDisabled());
    await user.click(screen.getByTestId('guest-submit-btn'));

    expect(await screen.findByTestId('guest-booking-error-general')).toHaveTextContent(
      'Bạn đã đạt giới hạn 5 lượt đặt phòng sắp tới.',
    );
    expect(screen.getAllByText('Bạn đã đạt giới hạn 5 lượt đặt phòng sắp tới.')).toHaveLength(1);

    await user.click(screen.getByTestId('clear-selected-customer-btn'));
    expect(screen.queryByTestId('guest-booking-error-general')).not.toBeInTheDocument();
  });

  it('clears hasBookingConflict and syncs viewDate when manually editing startTime after 409 BOOKING_CONFLICT (CWB-126)', async () => {
    const day1 = formatVnDate(new Date(Date.now() + 2 * 24 * 60 * 60 * 1000));
    const day2 = formatVnDate(new Date(Date.now() + 3 * 24 * 60 * 60 * 1000));

    vi.mocked(adminBookingApi.createGuestBooking).mockRejectedValueOnce({
      response: {
        status: 409,
        data: {
          code: 'BOOKING_CONFLICT',
          message: 'Khung giờ này đã có người đặt, vui lòng chọn khung giờ khác.',
        },
      },
    });

    const user = userEvent.setup();
    renderComponent();

    await waitFor(() => expect(screen.getByTestId('guest-room-select')).toBeInTheDocument());
    await user.type(screen.getByTestId('guest-name-input'), 'Khách C');
    await user.type(screen.getByTestId('guest-phone-input'), '0988776655');
    await user.selectOptions(screen.getByTestId('guest-room-select'), 'room-uuid-1');

    fireEvent.change(await screen.findByTestId('guest-start-time-input'), {
      target: { value: `${day1}T09:00` },
    });
    fireEvent.change(screen.getByTestId('guest-end-time-input'), {
      target: { value: `${day1}T11:00` },
    });

    await waitFor(() => expect(screen.getByTestId('guest-submit-btn')).not.toBeDisabled());
    await user.click(screen.getByTestId('guest-submit-btn'));

    expect(await screen.findByTestId('guest-booking-error-general')).toBeInTheDocument();
    expect(screen.queryByTestId('guest-booking-price-preview')).not.toBeInTheDocument();

    // Manually edit ONLY startTime first -> independently clears conflict + general error and restores preview
    fireEvent.change(screen.getByTestId('guest-start-time-input'), {
      target: { value: `${day1}T09:30` },
    });

    expect(screen.queryByTestId('guest-booking-error-general')).not.toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByTestId('guest-booking-price-preview')).toBeInTheDocument();
    });

    // Then move startTime & endTime to day2 -> syncs viewDate and refetches availability
    fireEvent.change(screen.getByTestId('guest-start-time-input'), {
      target: { value: `${day2}T09:00` },
    });
    fireEvent.change(screen.getByTestId('guest-end-time-input'), {
      target: { value: `${day2}T11:00` },
    });

    expect(screen.getByTestId('guest-view-date-input')).toHaveValue(day2);
    await waitFor(() => {
      expect(screen.getByTestId('guest-booking-price-preview')).toBeInTheDocument();
      expect(roomApi.getAvailability).toHaveBeenCalledWith(
        'room-uuid-1',
        day2,
        expect.any(AbortSignal),
      );
    });
  });

  it('clears hasBookingConflict on manual endTime edit and syncs viewDate only when startTime is empty and date is valid (CWB-126)', async () => {
    const day1 = formatVnDate(new Date(Date.now() + 2 * 24 * 60 * 60 * 1000));
    const day2 = formatVnDate(new Date(Date.now() + 3 * 24 * 60 * 60 * 1000));
    const todayVn = getVietnamTodayString();

    vi.mocked(adminBookingApi.createGuestBooking).mockRejectedValueOnce({
      response: {
        status: 409,
        data: {
          code: 'BOOKING_CONFLICT',
          message: 'Khung giờ này đã có người đặt, vui lòng chọn khung giờ khác.',
        },
      },
    });

    const user = userEvent.setup();
    renderComponent();

    await waitFor(() => expect(screen.getByTestId('guest-room-select')).toBeInTheDocument());
    await user.type(screen.getByTestId('guest-name-input'), 'Khách D');
    await user.type(screen.getByTestId('guest-phone-input'), '0988776655');
    await user.selectOptions(screen.getByTestId('guest-room-select'), 'room-uuid-1');

    // Empty startTime + invalid calendar date in endTime must not corrupt viewDate
    fireEvent.change(await screen.findByTestId('guest-end-time-input'), {
      target: { value: '2027-02-31T10:00' },
    });
    expect(screen.getByTestId('guest-view-date-input')).toHaveValue(todayVn);

    // Empty startTime + valid calendar date in endTime syncs viewDate
    fireEvent.change(screen.getByTestId('guest-end-time-input'), {
      target: { value: `${day2}T11:00` },
    });
    expect(screen.getByTestId('guest-view-date-input')).toHaveValue(day2);

    // Trigger 409 conflict on day1 then edit only endTime -> clears conflict & restores preview
    fireEvent.change(screen.getByTestId('guest-start-time-input'), {
      target: { value: `${day1}T09:00` },
    });
    fireEvent.change(screen.getByTestId('guest-end-time-input'), {
      target: { value: `${day1}T11:00` },
    });

    await waitFor(() => expect(screen.getByTestId('guest-submit-btn')).not.toBeDisabled());
    await user.click(screen.getByTestId('guest-submit-btn'));

    expect(await screen.findByTestId('guest-booking-error-general')).toBeInTheDocument();
    expect(screen.queryByTestId('guest-booking-price-preview')).not.toBeInTheDocument();

    fireEvent.change(screen.getByTestId('guest-end-time-input'), {
      target: { value: `${day1}T12:00` },
    });

    expect(screen.queryByTestId('guest-booking-error-general')).not.toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByTestId('guest-booking-price-preview')).toBeInTheDocument();
    });

    // Editing endTime to day2 when startTime is already populated on day1 must preserve viewDate = day1
    fireEvent.change(screen.getByTestId('guest-end-time-input'), {
      target: { value: `${day2}T12:00` },
    });
    expect(screen.getByTestId('guest-view-date-input')).toHaveValue(day1);
  });
});
