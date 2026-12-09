import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { BookingForm } from '../components/BookingForm';
import { AdminGuestBookingForm } from '../components/AdminGuestBookingForm';
import { AdminBookingTable } from '../components/admin/bookings/AdminBookingTable';
import { AdminBookingsPage } from '../pages/AdminBookingsPage';
import { BookingDetailPage } from '../pages/BookingDetailPage';
import { RescheduleBookingDialog } from '../components/booking/RescheduleBookingDialog';
import { AuthContext } from '../context/auth-context-base';
import { ToastContext } from '../context/toast-context-base';
import { bookingApi } from '../services/booking.api';
import { adminBookingApi } from '../services/admin-booking.api';
import { adminRoomApi } from '../services/admin-room.api';
import { roomApi } from '../services/room.api';
import { formatVnDate } from '../utils/bookingTime';

vi.mock('../services/booking.api', () => ({
  bookingApi: {
    createBooking: vi.fn(),
    getBookingById: vi.fn(),
    downloadBookingIcs: vi.fn(),
    cancelBooking: vi.fn(),
    rescheduleBooking: vi.fn(),
    previewBookingSeries: vi.fn(),
    createBookingSeries: vi.fn(),
    getBookingSeriesById: vi.fn(),
    downloadBookingSeriesIcs: vi.fn(),
    cancelBookingSeries: vi.fn(),
    rescheduleBookingSeries: vi.fn(),
  },
}));

vi.mock('../services/room.api', () => ({
  roomApi: {
    getAvailability: vi.fn(),
    getRooms: vi.fn(),
    getRoomById: vi.fn(),
  },
}));

vi.mock('../services/admin-booking.api', () => ({
  adminBookingApi: {
    getBookings: vi.fn(),
    getRevenue: vi.fn(),
    previewBookingSeries: vi.fn(),
    createCustomerBookingSeries: vi.fn(),
    createGuestBookingSeries: vi.fn(),
    getBookingSeriesById: vi.fn(),
    downloadBookingSeriesIcs: vi.fn(),
    cancelBookingSeries: vi.fn(),
    rescheduleBooking: vi.fn(),
    rescheduleBookingSeries: vi.fn(),
  },
}));

vi.mock('../services/admin-room.api', () => ({
  adminRoomApi: {
    getAdminRooms: vi.fn(),
  },
}));

vi.mock('../services/admin-user.api', () => ({
  adminUserApi: {
    list: vi.fn(),
  },
}));

const showToast = vi.fn();

function makeAuthValue(role: 'CUSTOMER' | 'ADMIN', id = `${role.toLowerCase()}-1`) {
  return {
    token: 'mock-jwt',
    principal: {
      id,
      email: `${role.toLowerCase()}@example.com`,
      fullName: `Test ${role}`,
      role,
      emailVerifiedAt: '2026-01-01T00:00:00.000Z',
    },
    isAuthenticated: true,
    isLoading: false,
    sessionExpired: false,
    clearSessionExpiredNotice: vi.fn(),
    login: vi.fn().mockReturnValue(true),
    applyProfile: vi.fn(),
    refreshProfile: vi.fn().mockResolvedValue(undefined),
    clearLocalSession: vi.fn(),
    logout: vi.fn(),
  };
}

function makeAvailabilitySlots(dateStr: string) {
  const startOfDay = new Date(`${dateStr}T00:00:00.000+07:00`);
  return Array.from({ length: 48 }, (_, i) => {
    const start = new Date(startOfDay.getTime() + i * 30 * 60 * 1000);
    const end = new Date(start.getTime() + 30 * 60 * 1000);
    return {
      startTime: start.toISOString(),
      endTime: end.toISOString(),
      status: 'AVAILABLE' as const,
    };
  });
}

describe('Recurring Booking Frontend Flows (CWB-107)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(roomApi.getAvailability).mockImplementation(async (roomId: string, date: string) => ({
      success: true,
      message: 'OK',
      data: {
        roomId,
        date,
        timezone: 'Asia/Ho_Chi_Minh',
        maxAdvanceDays: 60,
        slots: makeAvailabilitySlots(date),
      },
    }));
    vi.mocked(roomApi.getRooms).mockResolvedValue({
      success: true,
      message: 'OK',
      data: {
        items: [
          {
            id: 'room-1',
            name: 'Phòng Định Kỳ',
            capacity: 6,
            pricePerHour: '100000.00',
            status: 'AVAILABLE',
            coverImage: null,
            amenities: [],
          },
        ],
        pagination: { page: 1, limit: 100, total: 1, totalPages: 1 },
      },
    });
    vi.mocked(roomApi.getRoomById).mockResolvedValue({
      success: true,
      message: 'OK',
      data: {
        id: 'room-1',
        name: 'Phòng Định Kỳ',
        description: null,
        capacity: 6,
        pricePerHour: '100000.00',
        status: 'AVAILABLE',
        images: [],
        amenities: [],
      },
    });
  });

  it('BookingForm previews series conflicts, requires SKIP_CONFLICTS checkbox, and submits series', async () => {
    const user = userEvent.setup();
    const tomorrow = formatVnDate(new Date(Date.now() + 2 * 86_400_000));

    vi.mocked(bookingApi.previewBookingSeries).mockResolvedValue({
      success: true,
      message: 'OK',
      data: {
        room: { id: 'room-1', name: 'Phòng Định Kỳ', pricePerHour: '100000.00' },
        intervalWeeks: 1,
        requestedOccurrences: 3,
        maxAdvanceDays: 60,
        hasOutOfHorizon: false,
        occurrences: [
          {
            seriesIndex: 1,
            startTime: `${tomorrow}T09:00:00+07:00`,
            endTime: `${tomorrow}T11:00:00+07:00`,
            status: 'AVAILABLE',
            reason: null,
            estimatedAmount: '200000.00',
          },
          {
            seriesIndex: 2,
            startTime: `${tomorrow}T09:00:00+07:00`,
            endTime: `${tomorrow}T11:00:00+07:00`,
            status: 'BOOKING_CONFLICT',
            reason: 'Khung giờ này đã có người đặt',
            estimatedAmount: null,
          },
          {
            seriesIndex: 3,
            startTime: `${tomorrow}T09:00:00+07:00`,
            endTime: `${tomorrow}T11:00:00+07:00`,
            status: 'AVAILABLE',
            reason: null,
            estimatedAmount: '200000.00',
          },
        ],
        summary: {
          totalRequested: 3,
          availableCount: 2,
          conflictCount: 1,
          outOfHorizonCount: 0,
          canCreateAllOrNothing: false,
          canCreateSkipConflicts: true,
          estimatedTotalAmount: '400000.00',
        },
      },
    });

    vi.mocked(bookingApi.createBookingSeries).mockResolvedValue({
      success: true,
      message: 'OK',
      data: {
        id: 'series-1',
        room: { id: 'room-1', name: 'Phòng Định Kỳ' },
        intervalWeeks: 1,
        requestedOccurrences: 3,
        anchorStartTime: `${tomorrow}T09:00:00+07:00`,
        anchorEndTime: `${tomorrow}T11:00:00+07:00`,
        createdAt: new Date().toISOString(),
        bookings: [
          {
            id: 'booking-first',
            bookingCode: 'CS-20261215-AAAA',
            room: { id: 'room-1', name: 'Phòng Định Kỳ' },
            startTime: `${tomorrow}T09:00:00+07:00`,
            endTime: `${tomorrow}T11:00:00+07:00`,
            totalAmount: '200000.00',
            checkedInAt: null,
            attendanceTrackingEnabled: true,
            note: null,
            status: 'CONFIRMED',
            paymentStatus: 'UNPAID',
            paymentMethod: null,
            seriesId: 'series-1',
            seriesIndex: 1,
            seriesCount: 2,
            seriesIntervalWeeks: 1,
          },
        ],
        summary: {
          totalCreated: 2,
          confirmedCount: 2,
          cancelledCount: 0,
          completedCount: 0,
          noShowCount: 0,
          paidCount: 0,
          unpaidCount: 2,
          totalAmount: '400000.00',
        },
      },
    });

    render(
      <ToastContext.Provider value={{ showToast, removeToast: vi.fn() }}>
        <MemoryRouter initialEntries={['/rooms/room-1']}>
          <AuthContext.Provider value={makeAuthValue('CUSTOMER', 'customer-1')}>
            <Routes>
              <Route
                path="/rooms/:id"
                element={
                  <BookingForm
                    roomId="room-1"
                    roomName="Phòng Định Kỳ"
                    roomStatus="AVAILABLE"
                    pricePerHour="100000.00"
                    isAuthenticated={true}
                    userRole="CUSTOMER"
                    userId="customer-1"
                  />
                }
              />
              <Route path="/bookings/:id" element={<div data-testid="booking-detail-route" />} />
            </Routes>
          </AuthContext.Provider>
        </MemoryRouter>
      </ToastContext.Provider>,
    );

    await waitFor(() => expect(roomApi.getAvailability).toHaveBeenCalled());

    await user.selectOptions(screen.getByTestId('booking-recurrence-select'), 'WEEKLY');
    await user.selectOptions(screen.getByTestId('booking-occurrences-select'), '3');

    const startInput = screen.getByTestId('booking-start-input') as HTMLInputElement;
    const endInput = screen.getByTestId('booking-end-input') as HTMLInputElement;
    await user.clear(startInput);
    await user.type(startInput, `${tomorrow}T09:00`);
    await user.clear(endInput);
    await user.type(endInput, `${tomorrow}T11:00`);

    await user.click(screen.getByTestId('booking-submit-btn'));

    await waitFor(() => expect(screen.getByTestId('series-preview-panel')).toBeInTheDocument());
    expect(screen.getByTestId('booking-confirm-btn')).toBeDisabled();

    await user.click(screen.getByTestId('series-skip-conflicts-checkbox'));
    expect(screen.getByTestId('booking-confirm-btn')).toBeEnabled();

    await user.click(screen.getByTestId('booking-confirm-btn'));

    await waitFor(() => expect(bookingApi.createBookingSeries).toHaveBeenCalledTimes(1));
    expect(bookingApi.createBookingSeries).toHaveBeenCalledWith(
      expect.objectContaining({ conflictMode: 'SKIP_CONFLICTS', intervalWeeks: 1, occurrences: 3 }),
      expect.any(AbortSignal),
      expect.any(String),
    );
    await waitFor(() => expect(screen.getByTestId('booking-detail-route')).toBeInTheDocument());
  });

  it('BookingDetailPage renders BookingSeriesCard and supports cancelling remaining series sessions', async () => {
    const user = userEvent.setup();
    const bookingId = '11111111-1111-4111-8111-111111111111';
    const seriesId = '22222222-2222-4222-8222-222222222222';
    const start = new Date(Date.now() + 3 * 86_400_000).toISOString();
    const end = new Date(Date.now() + 3 * 86_400_000 + 2 * 3_600_000).toISOString();

    const bookingObj = {
      id: bookingId,
      bookingCode: 'CS-20261215-AA11',
      room: { id: 'room-1', name: 'Phòng Định Kỳ' },
      startTime: start,
      endTime: end,
      totalAmount: '200000.00',
      checkedInAt: null,
      attendanceTrackingEnabled: true,
      note: null,
      status: 'CONFIRMED',
      paymentStatus: 'UNPAID',
      paymentMethod: null,
      seriesId,
      seriesIndex: 1,
      seriesCount: 2,
      seriesIntervalWeeks: 1,
    };

    const seriesObj = {
      id: seriesId,
      room: { id: 'room-1', name: 'Phòng Định Kỳ' },
      intervalWeeks: 1,
      requestedOccurrences: 2,
      anchorStartTime: start,
      anchorEndTime: end,
      createdAt: new Date().toISOString(),
      bookings: [
        bookingObj,
        {
          ...bookingObj,
          id: '33333333-3333-4333-8333-333333333333',
          bookingCode: 'CS-20261222-BB22',
          seriesIndex: 2,
        },
      ],
      summary: {
        totalCreated: 2,
        confirmedCount: 2,
        cancelledCount: 0,
        completedCount: 0,
        noShowCount: 0,
        paidCount: 0,
        unpaidCount: 2,
        totalAmount: '400000.00',
      },
    };

    vi.mocked(bookingApi.getBookingById).mockResolvedValue({
      success: true,
      message: 'OK',
      data: bookingObj,
    });
    vi.mocked(bookingApi.getBookingSeriesById).mockResolvedValue({
      success: true,
      message: 'OK',
      data: seriesObj,
    });
    vi.mocked(bookingApi.cancelBookingSeries).mockResolvedValue({
      success: true,
      message: 'OK',
      data: {
        series: {
          ...seriesObj,
          bookings: seriesObj.bookings.map((b) => ({ ...b, status: 'CANCELLED' })),
          summary: {
            ...seriesObj.summary,
            confirmedCount: 0,
            cancelledCount: 2,
            totalAmount: '0.00',
          },
        },
        cancelledBookings: seriesObj.bookings.map((b) => ({ ...b, status: 'CANCELLED' })),
        skippedBookings: [],
      },
    });

    render(
      <ToastContext.Provider value={{ showToast, removeToast: vi.fn() }}>
        <MemoryRouter initialEntries={[`/bookings/${bookingId}`]}>
          <AuthContext.Provider value={makeAuthValue('CUSTOMER', 'customer-1')}>
            <Routes>
              <Route path="/bookings/:id" element={<BookingDetailPage />} />
            </Routes>
          </AuthContext.Provider>
        </MemoryRouter>
      </ToastContext.Provider>,
    );

    await waitFor(() => expect(screen.getByTestId('booking-series-card')).toBeInTheDocument());
    expect(screen.getByTestId('series-cadence-badge')).toHaveTextContent('Hằng tuần');

    await user.click(screen.getByTestId('cancel-series-btn'));
    await waitFor(() =>
      expect(screen.getByTestId('cancel-series-confirm-box')).toBeInTheDocument(),
    );
    await user.click(screen.getByTestId('confirm-cancel-series-btn'));

    await waitFor(() =>
      expect(bookingApi.cancelBookingSeries).toHaveBeenCalledWith(
        seriesId,
        expect.any(AbortSignal),
      ),
    );
    await waitFor(() =>
      expect(screen.getByTestId('series-action-feedback')).toHaveTextContent(
        'Đã hủy 2 buổi còn lại trong chuỗi.',
      ),
    );
  });

  it('RescheduleBookingDialog renders scope toggle for series bookings and submits roomId + displays SERIES_RESCHEDULE_CONFLICT (R1-12 / R1-16)', async () => {
    const user = userEvent.setup();
    const startDate = formatVnDate(new Date(Date.now() + 3 * 86_400_000));
    const start = `${startDate}T09:00:00.000+07:00`;
    const end = `${startDate}T11:00:00.000+07:00`;

    vi.mocked(adminBookingApi.rescheduleBookingSeries)
      .mockRejectedValueOnce({
        response: {
          status: 409,
          data: {
            code: 'SERIES_RESCHEDULE_CONFLICT',
            message: 'Không thể đổi lịch chuỗi vì có buổi bị trùng lịch',
            details: {
              conflicts: [
                {
                  seriesIndex: 2,
                  bookingCode: 'CS-20261222-BB22',
                  startTime: start,
                  endTime: end,
                  reason: 'Khung giờ mới đã có người đặt',
                },
              ],
            },
          },
        },
      })
      .mockResolvedValueOnce({
        success: true,
        message: 'OK',
        data: {
          series: {
            id: 'series-1',
            room: { id: 'room-1', name: 'Phòng Định Kỳ' },
            intervalWeeks: 1,
            requestedOccurrences: 2,
            anchorStartTime: start,
            anchorEndTime: end,
            createdAt: new Date().toISOString(),
            customer: { kind: 'USER', name: 'Khách', phone: '0901234567', id: 'c1' },
            bookings: [],
            summary: {
              totalCreated: 2,
              confirmedCount: 2,
              cancelledCount: 0,
              completedCount: 0,
              noShowCount: 0,
              paidCount: 0,
              unpaidCount: 2,
              totalAmount: '400000.00',
            },
          },
          rescheduledBookings: [],
          skippedBookings: [],
        },
      });

    const onSeriesSuccess = vi.fn();
    render(
      <ToastContext.Provider value={{ showToast, removeToast: vi.fn() }}>
        <RescheduleBookingDialog
          mode="admin"
          isOpen={true}
          onOpenChange={vi.fn()}
          seriesId="series-1"
          initialScope="series"
          booking={{
            id: 'b-1',
            bookingCode: 'CS-20261215-AA11',
            room: { id: 'room-1', name: 'Phòng Định Kỳ' },
            startTime: start,
            endTime: end,
            totalAmount: '200000.00',
            checkedInAt: null,
            attendanceTrackingEnabled: true,
            note: null,
            status: 'CONFIRMED',
            paymentStatus: 'UNPAID',
            paymentMethod: null,
            seriesId: 'series-1',
            customer: { kind: 'USER', name: 'Khách', phone: '0901234567', id: 'c1' },
          }}
          onSuccess={vi.fn()}
          onSeriesSuccess={onSeriesSuccess}
        />
      </ToastContext.Provider>,
    );

    const dialog = await screen.findByTestId('reschedule-dialog-content');
    expect(within(dialog).getByTestId('reschedule-scope-group')).toBeInTheDocument();
    expect(within(dialog).getByTestId('reschedule-scope-series')).toBeChecked();

    await waitFor(() => expect(within(dialog).getByTestId('time-slot-09:00')).toBeInTheDocument());
    await user.click(within(dialog).getByTestId('time-slot-09:00'));
    await user.click(within(dialog).getByTestId('time-slot-10:30'));
    await user.type(within(dialog).getByTestId('reschedule-reason-input'), 'Đồng bộ phòng');
    await user.click(within(dialog).getByTestId('reschedule-confirm-btn'));

    // R1-12: isScheduleUnchanged did NOT block admin series submit & roomId IS sent even when matching anchor room
    await waitFor(() =>
      expect(within(dialog).getByTestId('reschedule-series-conflicts')).toBeInTheDocument(),
    );
    expect(within(dialog).getByTestId('reschedule-series-conflicts')).toHaveTextContent(
      'Buổi 2 (CS-20261222-BB22): Khung giờ mới đã có người đặt',
    );
    expect(adminBookingApi.rescheduleBookingSeries).toHaveBeenCalledWith(
      'series-1',
      expect.objectContaining({
        dayOffset: 0,
        startTimeOfDay: '09:00',
        endTimeOfDay: '11:00',
        roomId: 'room-1',
        reason: 'Đồng bộ phòng',
      }),
      expect.any(AbortSignal),
    );

    // Second submit succeeds
    await user.click(within(dialog).getByTestId('reschedule-confirm-btn'));
    await waitFor(() => expect(onSeriesSuccess).toHaveBeenCalledTimes(1));
  });

  it('BookingForm allows SKIP_CONFLICTS when day 1 is BOOKED and guards double-submit', async () => {
    const user = userEvent.setup();
    const tomorrow = formatVnDate(new Date(Date.now() + 2 * 86_400_000));

    vi.mocked(roomApi.getAvailability).mockImplementation(async (roomId: string, date: string) => {
      const slots = makeAvailabilitySlots(date).map((s) => {
        const hhmm = s.startTime.slice(11, 16); // 09:00..11:00 VN = 02:00..04:00Z
        if (date === tomorrow && hhmm >= '02:00' && hhmm < '04:00') {
          return { ...s, status: 'BOOKED' as const };
        }
        return s;
      });
      return {
        success: true,
        message: 'OK',
        data: { roomId, date, timezone: 'Asia/Ho_Chi_Minh', maxAdvanceDays: 60, slots },
      };
    });

    vi.mocked(bookingApi.previewBookingSeries).mockResolvedValue({
      success: true,
      message: 'OK',
      data: {
        room: { id: 'room-1', name: 'Phòng Định Kỳ', pricePerHour: '100000.00' },
        intervalWeeks: 1,
        requestedOccurrences: 3,
        maxAdvanceDays: 60,
        hasOutOfHorizon: false,
        occurrences: [
          {
            seriesIndex: 1,
            startTime: `${tomorrow}T09:00:00+07:00`,
            endTime: `${tomorrow}T11:00:00+07:00`,
            status: 'BOOKING_CONFLICT',
            reason: 'Khung giờ này đã có người đặt',
            estimatedAmount: null,
          },
          {
            seriesIndex: 2,
            startTime: `${tomorrow}T09:00:00+07:00`,
            endTime: `${tomorrow}T11:00:00+07:00`,
            status: 'AVAILABLE',
            reason: null,
            estimatedAmount: '200000.00',
          },
          {
            seriesIndex: 3,
            startTime: `${tomorrow}T09:00:00+07:00`,
            endTime: `${tomorrow}T11:00:00+07:00`,
            status: 'AVAILABLE',
            reason: null,
            estimatedAmount: '200000.00',
          },
        ],
        summary: {
          totalRequested: 3,
          availableCount: 2,
          conflictCount: 1,
          outOfHorizonCount: 0,
          canCreateAllOrNothing: false,
          canCreateSkipConflicts: true,
          estimatedTotalAmount: '400000.00',
        },
      },
    });
    let resolveCreateSeries!: (val: any) => void;
    vi.mocked(bookingApi.createBookingSeries).mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveCreateSeries = resolve;
        }),
    );

    render(
      <ToastContext.Provider value={{ showToast, removeToast: vi.fn() }}>
        <MemoryRouter initialEntries={['/rooms/room-1']}>
          <AuthContext.Provider value={makeAuthValue('CUSTOMER', 'customer-1')}>
            <Routes>
              <Route
                path="/rooms/:id"
                element={
                  <BookingForm
                    roomId="room-1"
                    roomName="Phòng Định Kỳ"
                    roomStatus="AVAILABLE"
                    pricePerHour="100000.00"
                    isAuthenticated={true}
                    userRole="CUSTOMER"
                    userId="customer-1"
                  />
                }
              />
              <Route path="/bookings/:id" element={<div data-testid="booking-detail-route" />} />
            </Routes>
          </AuthContext.Provider>
        </MemoryRouter>
      </ToastContext.Provider>,
    );

    await waitFor(() => expect(roomApi.getAvailability).toHaveBeenCalled());
    // Single-day conflict disables submit in NONE mode, then switching to WEEKLY clears conflict lock
    await user.type(screen.getByTestId('booking-start-input'), `${tomorrow}T09:00`);
    await user.type(screen.getByTestId('booking-end-input'), `${tomorrow}T11:00`);
    await user.click(screen.getByTestId('booking-submit-btn'));
    expect(screen.getByTestId('booking-submit-btn')).toBeDisabled();

    await user.selectOptions(screen.getByTestId('booking-recurrence-select'), 'WEEKLY');
    await user.selectOptions(screen.getByTestId('booking-occurrences-select'), '3');
    expect(screen.getByTestId('booking-submit-btn')).toBeEnabled();

    await user.click(screen.getByTestId('booking-submit-btn'));

    await waitFor(() => expect(screen.getByTestId('series-preview-panel')).toBeInTheDocument());
    await user.click(screen.getByTestId('series-skip-conflicts-checkbox'));
    await user.dblClick(screen.getByTestId('booking-confirm-btn'));

    expect(bookingApi.createBookingSeries).toHaveBeenCalledTimes(1);
    resolveCreateSeries({
      success: true,
      message: 'OK',
      data: {
        id: 'series-skip-1',
        room: { id: 'room-1', name: 'Phòng Định Kỳ' },
        intervalWeeks: 1,
        requestedOccurrences: 3,
        anchorStartTime: `${tomorrow}T09:00:00+07:00`,
        anchorEndTime: `${tomorrow}T11:00:00+07:00`,
        createdAt: new Date().toISOString(),
        bookings: [
          {
            id: 'b-2',
            bookingCode: 'CS-20261222-BBBB',
            room: { id: 'room-1', name: 'Phòng Định Kỳ' },
            startTime: `${tomorrow}T09:00:00+07:00`,
            endTime: `${tomorrow}T11:00:00+07:00`,
            totalAmount: '200000.00',
            checkedInAt: null,
            attendanceTrackingEnabled: true,
            note: null,
            status: 'CONFIRMED',
            paymentStatus: 'UNPAID',
            paymentMethod: null,
            seriesId: 'series-skip-1',
            seriesIndex: 2,
            seriesCount: 3,
            seriesIntervalWeeks: 1,
          },
        ],
        summary: {
          totalCreated: 2,
          confirmedCount: 2,
          cancelledCount: 0,
          completedCount: 0,
          noShowCount: 0,
          paidCount: 0,
          unpaidCount: 2,
          totalAmount: '400000.00',
        },
      },
    });
    await waitFor(() => expect(screen.getByTestId('booking-detail-route')).toBeInTheDocument());
  });

  it('BookingDetailPage refreshes series card on single cancel, blocks double-click cancel series, and anchors series reschedule on eligible session 2 (R1-05 / R1-06 / R1-08)', async () => {
    const user = userEvent.setup();
    const s1Id = '11111111-1111-4111-8111-111111111111';
    const s2Id = '22222222-2222-4222-8222-222222222222';
    const seriesId = '33333333-3333-4333-8333-333333333333';
    const s1Start = new Date(Date.now() + 2 * 86_400_000).toISOString();
    const s1End = new Date(Date.now() + 2 * 86_400_000 + 2 * 3_600_000).toISOString();
    const s2Start = new Date(Date.now() + 9 * 86_400_000).toISOString();
    const s2End = new Date(Date.now() + 9 * 86_400_000 + 2 * 3_600_000).toISOString();

    const s1Paid = {
      id: s1Id,
      bookingCode: 'CS-20261215-PAID',
      room: { id: 'room-1', name: 'Phòng Định Kỳ' },
      startTime: s1Start,
      endTime: s1End,
      totalAmount: '200000.00',
      checkedInAt: null,
      attendanceTrackingEnabled: true,
      note: null,
      status: 'CONFIRMED',
      paymentStatus: 'PAID',
      paymentMethod: 'CASH',
      seriesId,
      seriesIndex: 1,
      seriesCount: 2,
      seriesIntervalWeeks: 1,
    };
    const s2Unpaid = {
      ...s1Paid,
      id: s2Id,
      bookingCode: 'CS-20261222-UNPD',
      startTime: s2Start,
      endTime: s2End,
      paymentStatus: 'UNPAID',
      paymentMethod: null,
      seriesIndex: 2,
    };
    const seriesObj = {
      id: seriesId,
      room: { id: 'room-1', name: 'Phòng Định Kỳ' },
      intervalWeeks: 1,
      requestedOccurrences: 2,
      anchorStartTime: s1Start,
      anchorEndTime: s1End,
      createdAt: new Date().toISOString(),
      bookings: [s1Paid, s2Unpaid],
      summary: {
        totalCreated: 2,
        confirmedCount: 2,
        cancelledCount: 0,
        completedCount: 0,
        noShowCount: 0,
        paidCount: 1,
        unpaidCount: 1,
        totalAmount: '400000.00',
      },
    };

    vi.mocked(bookingApi.getBookingById).mockResolvedValue({
      success: true,
      message: 'OK',
      data: s1Paid,
    });
    vi.mocked(bookingApi.getBookingSeriesById).mockResolvedValue({
      success: true,
      message: 'OK',
      data: seriesObj,
    });
    vi.mocked(bookingApi.cancelBooking).mockResolvedValue({
      success: true,
      message: 'Đã hủy',
      data: { ...s1Paid, status: 'CANCELLED' },
    });

    let resolveCancelSeries!: (val: any) => void;
    vi.mocked(bookingApi.cancelBookingSeries).mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveCancelSeries = resolve;
        }),
    );

    render(
      <ToastContext.Provider value={{ showToast, removeToast: vi.fn() }}>
        <MemoryRouter initialEntries={[`/bookings/${s1Id}`]}>
          <AuthContext.Provider value={makeAuthValue('CUSTOMER', 'customer-1')}>
            <Routes>
              <Route path="/bookings/:id" element={<BookingDetailPage />} />
            </Routes>
          </AuthContext.Provider>
        </MemoryRouter>
      </ToastContext.Provider>,
    );

    await waitFor(() => expect(screen.getByTestId('booking-series-card')).toBeInTheDocument());

    // s1Paid is PAID (ineligible for single customer reschedule): anchor on s2Unpaid and hide single-session radio
    await user.click(screen.getByTestId('reschedule-series-btn'));
    const dialog = await screen.findByTestId('reschedule-dialog-content');
    expect(dialog).toHaveTextContent('CS-20261222-UNPD');
    expect(within(dialog).queryByTestId('reschedule-scope-single')).not.toBeInTheDocument();
    expect(within(dialog).getByTestId('reschedule-scope-series')).toBeChecked();
    await waitFor(() => expect(roomApi.getAvailability).toHaveBeenCalled());
    await user.keyboard('{Escape}');

    // R1-06: double clicking confirm-cancel-series-btn only calls cancelBookingSeries once
    await user.click(screen.getByTestId('cancel-series-btn'));
    const confirmSeriesBtn = await screen.findByTestId('confirm-cancel-series-btn');
    await user.dblClick(confirmSeriesBtn);
    expect(bookingApi.cancelBookingSeries).toHaveBeenCalledTimes(1);
    resolveCancelSeries({
      success: true,
      message: 'OK',
      data: { series: seriesObj, cancelledBookings: [s2Unpaid], skippedBookings: [] },
    });
    await waitFor(() =>
      expect(screen.getByTestId('series-action-feedback')).toHaveTextContent(
        'Đã hủy 1 buổi còn lại trong chuỗi.',
      ),
    );

    // R1-08: cancelling single booking refreshes series card
    const callsBeforeSingleCancel = vi.mocked(bookingApi.getBookingSeriesById).mock.calls.length;
    await user.click(screen.getByTestId('cancel-booking-init-btn'));
    await user.click(await screen.findByTestId('confirm-cancel-btn'));
    await waitFor(() =>
      expect(vi.mocked(bookingApi.getBookingSeriesById).mock.calls.length).toBeGreaterThan(
        callsBeforeSingleCancel,
      ),
    );
  });

  it('AdminGuestBookingForm enforces mandatory series preview step and resets stale preview on slot change (R1-04 / R1-16)', async () => {
    const user = userEvent.setup();
    const dayStr = formatVnDate(new Date(Date.now() + 3 * 86_400_000));
    vi.mocked(adminBookingApi.previewBookingSeries).mockResolvedValue({
      success: true,
      message: 'OK',
      data: {
        room: { id: 'room-1', name: 'Phòng Định Kỳ', pricePerHour: '100000.00' },
        intervalWeeks: 1,
        requestedOccurrences: 2,
        maxAdvanceDays: 60,
        hasOutOfHorizon: false,
        occurrences: [
          {
            seriesIndex: 1,
            startTime: `${dayStr}T09:00:00+07:00`,
            endTime: `${dayStr}T11:00:00+07:00`,
            status: 'AVAILABLE',
            reason: null,
            estimatedAmount: '200000.00',
          },
          {
            seriesIndex: 2,
            startTime: `${dayStr}T09:00:00+07:00`,
            endTime: `${dayStr}T11:00:00+07:00`,
            status: 'AVAILABLE',
            reason: null,
            estimatedAmount: '200000.00',
          },
        ],
        summary: {
          totalRequested: 2,
          availableCount: 2,
          conflictCount: 0,
          outOfHorizonCount: 0,
          canCreateAllOrNothing: true,
          canCreateSkipConflicts: true,
          estimatedTotalAmount: '400000.00',
        },
      },
    });
    vi.mocked(adminBookingApi.createGuestBookingSeries).mockResolvedValue({
      success: true,
      message: 'OK',
      data: {
        id: 'admin-series-1',
        room: { id: 'room-1', name: 'Phòng Định Kỳ' },
        intervalWeeks: 1,
        requestedOccurrences: 2,
        anchorStartTime: `${dayStr}T09:00:00+07:00`,
        anchorEndTime: `${dayStr}T11:00:00+07:00`,
        createdAt: new Date().toISOString(),
        customer: { kind: 'GUEST', name: 'Khách Chuỗi', phone: '0901112222' },
        bookings: [],
        summary: {
          totalCreated: 2,
          confirmedCount: 2,
          cancelledCount: 0,
          completedCount: 0,
          noShowCount: 0,
          paidCount: 0,
          unpaidCount: 2,
          totalAmount: '400000.00',
        },
      },
    });

    render(
      <ToastContext.Provider value={{ showToast, removeToast: vi.fn() }}>
        <AdminGuestBookingForm isOpen={true} onToggleOpen={vi.fn()} principalId="admin-1" />
      </ToastContext.Provider>,
    );

    await waitFor(() => expect(roomApi.getRooms).toHaveBeenCalled());
    await user.type(screen.getByTestId('guest-name-input'), 'Khách Chuỗi');
    await user.type(screen.getByTestId('guest-phone-input'), '0901112222');
    await user.selectOptions(screen.getByTestId('guest-room-select'), 'room-1');
    await waitFor(() => expect(roomApi.getAvailability).toHaveBeenCalled());

    await user.type(screen.getByTestId('guest-start-time-input'), `${dayStr}T09:00`);
    await user.type(screen.getByTestId('guest-end-time-input'), `${dayStr}T11:00`);
    await user.selectOptions(screen.getByTestId('admin-recurrence-select'), 'WEEKLY');
    await user.selectOptions(screen.getByTestId('admin-occurrences-select'), '2');

    // First submit without preview -> shows preview table and does NOT call createGuestBookingSeries yet
    await user.click(screen.getByTestId('guest-submit-btn'));
    await waitFor(() => expect(screen.getByTestId('series-preview-panel')).toBeInTheDocument());
    expect(adminBookingApi.createGuestBookingSeries).not.toHaveBeenCalled();

    // Changing end time resets stale preview
    await user.clear(screen.getByTestId('guest-end-time-input'));
    await user.type(screen.getByTestId('guest-end-time-input'), `${dayStr}T12:00`);
    expect(screen.queryByTestId('series-preview-panel')).not.toBeInTheDocument();

    // Preview again, then submit creates guest series
    await user.click(screen.getByTestId('admin-series-preview-btn'));
    await waitFor(() => expect(screen.getByTestId('series-preview-panel')).toBeInTheDocument());
    await user.click(screen.getByTestId('guest-submit-btn'));
    await waitFor(() => expect(adminBookingApi.createGuestBookingSeries).toHaveBeenCalledTimes(1));
  });

  it('AdminBookingTable renders requested seriesCount badge (R1-02 / R1-16)', () => {
    const start = new Date(Date.now() + 4 * 86_400_000).toISOString();
    const end = new Date(Date.now() + 4 * 86_400_000 + 2 * 3_600_000).toISOString();
    const adminRow = {
      id: 'b-admin-4',
      bookingCode: 'CS-20261229-S4',
      room: { id: 'room-1', name: 'Phòng Định Kỳ' },
      startTime: start,
      endTime: end,
      checkedInAt: null,
      attendanceTrackingEnabled: true,
      totalAmount: '200000.00',
      note: null,
      status: 'CONFIRMED',
      paymentStatus: 'UNPAID',
      paymentMethod: null,
      seriesId: 'series-admin-1',
      seriesIndex: 4,
      seriesCount: 4,
      seriesIntervalWeeks: 1,
      customer: { kind: 'GUEST' as const, name: 'Khách Chuỗi', phone: '0901112222' },
    };

    render(
      <AdminBookingTable
        bookings={[adminRow]}
        onConfirmPayment={vi.fn()}
        onCancel={vi.fn()}
        onComplete={vi.fn()}
        onNoShow={vi.fn()}
        onCheckIn={vi.fn()}
        onViewSeries={vi.fn()}
      />,
    );
    expect(screen.getByTestId('booking-series-badge-b-admin-4')).toHaveTextContent(
      'Định kỳ · Buổi 4/4',
    );
  });

  it('AdminBookingsPage guards series cancel double-submit and opens series modal (R1-06 / R1-16)', async () => {
    const user = userEvent.setup();
    const start = new Date(Date.now() + 4 * 86_400_000).toISOString();
    const end = new Date(Date.now() + 4 * 86_400_000 + 2 * 3_600_000).toISOString();

    const adminRow = {
      id: 'b-admin-4',
      bookingCode: 'CS-20261229-S4',
      room: { id: 'room-1', name: 'Phòng Định Kỳ' },
      startTime: start,
      endTime: end,
      checkedInAt: null,
      attendanceTrackingEnabled: true,
      totalAmount: '200000.00',
      note: null,
      status: 'CONFIRMED',
      paymentStatus: 'UNPAID',
      paymentMethod: null,
      seriesId: 'series-admin-1',
      seriesIndex: 4,
      seriesCount: 4,
      seriesIntervalWeeks: 1,
      customer: { kind: 'GUEST' as const, name: 'Khách Chuỗi', phone: '0901112222' },
    };

    vi.mocked(adminRoomApi.getAdminRooms).mockResolvedValue({
      success: true,
      message: 'OK',
      data: { items: [], pagination: { page: 1, limit: 100, total: 0, totalPages: 1 } },
    });
    vi.mocked(adminBookingApi.getBookings).mockResolvedValue({
      success: true,
      message: 'OK',
      data: { items: [adminRow], pagination: { page: 1, limit: 20, total: 1, totalPages: 1 } },
    });
    vi.mocked(adminBookingApi.getRevenue).mockResolvedValue({
      success: true,
      message: 'OK',
      data: {
        totalBookings: 1,
        paidBookings: 0,
        unpaidBookings: 1,
        cancelledBookings: 0,
        actualRevenue: '0.00',
        potentialRevenue: '200000.00',
        unpaidRevenue: '200000.00',
        period: { startDate: start, endDate: end },
      },
    });
    const seriesDetail = {
      id: 'series-admin-1',
      room: { id: 'room-1', name: 'Phòng Định Kỳ' },
      intervalWeeks: 1,
      requestedOccurrences: 4,
      anchorStartTime: start,
      anchorEndTime: end,
      createdAt: new Date().toISOString(),
      customer: { kind: 'GUEST' as const, name: 'Khách Chuỗi', phone: '0901112222' },
      bookings: [adminRow],
      summary: {
        totalCreated: 1,
        confirmedCount: 1,
        cancelledCount: 0,
        completedCount: 0,
        noShowCount: 0,
        paidCount: 0,
        unpaidCount: 1,
        totalAmount: '200000.00',
      },
    };
    vi.mocked(adminBookingApi.getBookingSeriesById).mockResolvedValue({
      success: true,
      message: 'OK',
      data: seriesDetail,
    });
    let resolveAdminCancel!: (val: any) => void;
    vi.mocked(adminBookingApi.cancelBookingSeries).mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveAdminCancel = resolve;
        }),
    );

    render(
      <ToastContext.Provider value={{ showToast, removeToast: vi.fn() }}>
        <MemoryRouter>
          <AuthContext.Provider value={makeAuthValue('ADMIN', 'admin-1')}>
            <AdminBookingsPage />
          </AuthContext.Provider>
        </MemoryRouter>
      </ToastContext.Provider>,
    );

    await waitFor(() =>
      expect(screen.getByTestId('view-series-btn-b-admin-4')).toBeInTheDocument(),
    );
    await user.click(screen.getByTestId('view-series-btn-b-admin-4'));
    const seriesModal = await screen.findByTestId('admin-series-modal');
    await user.click(within(seriesModal).getByTestId('cancel-series-btn'));

    const reasonInput = await screen.findByTestId('cancel-series-reason-input');
    await user.type(reasonInput, 'Khách đổi kế hoạch');
    await user.dblClick(screen.getByTestId('submit-cancel-series-btn'));
    expect(adminBookingApi.cancelBookingSeries).toHaveBeenCalledTimes(1);

    resolveAdminCancel({
      success: true,
      message: 'OK',
      data: {
        series: {
          ...seriesDetail,
          bookings: [{ ...adminRow, status: 'CANCELLED' }],
          summary: { ...seriesDetail.summary, confirmedCount: 0, cancelledCount: 1 },
        },
        cancelledBookings: [{ ...adminRow, status: 'CANCELLED' }],
        skippedBookings: [],
      },
    });
    await waitFor(() =>
      expect(screen.queryByTestId('submit-cancel-series-btn')).not.toBeInTheDocument(),
    );
  });

  it('AdminGuestBookingForm keeps inline error banner after 409 SERIES_CONFLICT refreshes preview', async () => {
    const user = userEvent.setup();
    const dayStr = formatVnDate(new Date(Date.now() + 3 * 86_400_000));
    const baseOccurrence = {
      seriesIndex: 1,
      startTime: `${dayStr}T09:00:00+07:00`,
      endTime: `${dayStr}T11:00:00+07:00`,
      status: 'AVAILABLE' as const,
      reason: null,
      estimatedAmount: '200000.00',
    };

    vi.mocked(adminBookingApi.previewBookingSeries)
      .mockResolvedValueOnce({
        success: true,
        message: 'OK',
        data: {
          room: { id: 'room-1', name: 'Phòng Định Kỳ', pricePerHour: '100000.00' },
          intervalWeeks: 1,
          requestedOccurrences: 2,
          maxAdvanceDays: 60,
          hasOutOfHorizon: false,
          occurrences: [baseOccurrence, { ...baseOccurrence, seriesIndex: 2 }],
          summary: {
            totalRequested: 2,
            availableCount: 2,
            conflictCount: 0,
            outOfHorizonCount: 0,
            canCreateAllOrNothing: true,
            canCreateSkipConflicts: true,
            estimatedTotalAmount: '400000.00',
          },
        },
      })
      .mockResolvedValueOnce({
        success: true,
        message: 'OK',
        data: {
          room: { id: 'room-1', name: 'Phòng Định Kỳ', pricePerHour: '100000.00' },
          intervalWeeks: 1,
          requestedOccurrences: 2,
          maxAdvanceDays: 60,
          hasOutOfHorizon: false,
          occurrences: [
            baseOccurrence,
            {
              ...baseOccurrence,
              seriesIndex: 2,
              status: 'BOOKING_CONFLICT',
              reason: 'Khung giờ vừa có người đặt',
              estimatedAmount: null,
            },
          ],
          summary: {
            totalRequested: 2,
            availableCount: 1,
            conflictCount: 1,
            outOfHorizonCount: 0,
            canCreateAllOrNothing: false,
            canCreateSkipConflicts: false,
            estimatedTotalAmount: '200000.00',
          },
        },
      });

    vi.mocked(adminBookingApi.createGuestBookingSeries).mockRejectedValueOnce({
      response: {
        status: 409,
        data: {
          code: 'SERIES_CONFLICT',
          message: 'Một hoặc nhiều buổi trong chuỗi bị trùng lịch vừa phát sinh',
        },
      },
    });

    render(
      <ToastContext.Provider value={{ showToast, removeToast: vi.fn() }}>
        <AdminGuestBookingForm isOpen={true} onToggleOpen={vi.fn()} principalId="admin-1" />
      </ToastContext.Provider>,
    );

    await waitFor(() => expect(roomApi.getRooms).toHaveBeenCalled());
    await user.type(screen.getByTestId('guest-name-input'), 'Khách Conflict');
    await user.type(screen.getByTestId('guest-phone-input'), '0901112233');
    await user.selectOptions(screen.getByTestId('guest-room-select'), 'room-1');
    await waitFor(() => expect(roomApi.getAvailability).toHaveBeenCalled());

    await user.type(screen.getByTestId('guest-start-time-input'), `${dayStr}T09:00`);
    await user.type(screen.getByTestId('guest-end-time-input'), `${dayStr}T11:00`);
    await user.selectOptions(screen.getByTestId('admin-recurrence-select'), 'WEEKLY');
    await user.selectOptions(screen.getByTestId('admin-occurrences-select'), '2');

    await user.click(screen.getByTestId('admin-series-preview-btn'));
    await waitFor(() => expect(screen.getByTestId('series-preview-panel')).toBeInTheDocument());

    await user.click(screen.getByTestId('guest-submit-btn'));
    await waitFor(() =>
      expect(screen.getByTestId('guest-booking-error-general')).toHaveTextContent(
        'Một hoặc nhiều buổi trong chuỗi bị trùng lịch vừa phát sinh',
      ),
    );
    await waitFor(() => expect(adminBookingApi.previewBookingSeries).toHaveBeenCalledTimes(2));
    expect(screen.getByTestId('guest-booking-error-general')).toHaveTextContent(
      'Một hoặc nhiều buổi trong chuỗi bị trùng lịch vừa phát sinh',
    );
  });

  it('AdminBookingsPage refreshes open series modal after single-session reschedule inside series modal', async () => {
    const user = userEvent.setup();
    const dayStr = formatVnDate(new Date(Date.now() + 4 * 86_400_000));
    const start = `${dayStr}T09:00:00.000+07:00`;
    const end = `${dayStr}T11:00:00.000+07:00`;
    const updatedStart = `${dayStr}T14:00:00.000+07:00`;
    const updatedEnd = `${dayStr}T16:00:00.000+07:00`;

    const adminRow = {
      id: 'b-admin-single',
      bookingCode: 'CS-20261229-S1',
      room: { id: 'room-1', name: 'Phòng Định Kỳ' },
      startTime: start,
      endTime: end,
      checkedInAt: null,
      attendanceTrackingEnabled: true,
      totalAmount: '200000.00',
      note: null,
      status: 'CONFIRMED',
      paymentStatus: 'UNPAID',
      paymentMethod: null,
      seriesId: 'series-admin-refresh',
      seriesIndex: 1,
      seriesCount: 2,
      seriesIntervalWeeks: 1,
      customer: { kind: 'GUEST' as const, name: 'Khách Chuỗi', phone: '0901112222' },
    };

    const initialSeries = {
      id: 'series-admin-refresh',
      room: { id: 'room-1', name: 'Phòng Định Kỳ' },
      intervalWeeks: 1,
      requestedOccurrences: 2,
      anchorStartTime: start,
      anchorEndTime: end,
      createdAt: new Date().toISOString(),
      customer: { kind: 'GUEST' as const, name: 'Khách Chuỗi', phone: '0901112222' },
      bookings: [adminRow],
      summary: {
        totalCreated: 1,
        confirmedCount: 1,
        cancelledCount: 0,
        completedCount: 0,
        noShowCount: 0,
        paidCount: 0,
        unpaidCount: 1,
        totalAmount: '200000.00',
      },
    };
    const updatedRow = { ...adminRow, startTime: updatedStart, endTime: updatedEnd };

    vi.mocked(adminRoomApi.getAdminRooms).mockResolvedValue({
      success: true,
      message: 'OK',
      data: { items: [], pagination: { page: 1, limit: 100, total: 0, totalPages: 1 } },
    });
    vi.mocked(adminBookingApi.getBookings).mockResolvedValue({
      success: true,
      message: 'OK',
      data: { items: [adminRow], pagination: { page: 1, limit: 20, total: 1, totalPages: 1 } },
    });
    vi.mocked(adminBookingApi.getRevenue).mockResolvedValue({
      success: true,
      message: 'OK',
      data: {
        totalBookings: 1,
        paidBookings: 0,
        unpaidBookings: 1,
        cancelledBookings: 0,
        actualRevenue: '0.00',
        potentialRevenue: '200000.00',
        unpaidRevenue: '200000.00',
        period: { startDate: start, endDate: end },
      },
    });
    vi.mocked(adminBookingApi.getBookingSeriesById)
      .mockResolvedValueOnce({ success: true, message: 'OK', data: initialSeries })
      .mockResolvedValueOnce({
        success: true,
        message: 'OK',
        data: { ...initialSeries, bookings: [updatedRow] },
      });
    vi.mocked(adminBookingApi.rescheduleBooking).mockResolvedValue({
      success: true,
      message: 'OK',
      data: updatedRow,
    });

    render(
      <ToastContext.Provider value={{ showToast, removeToast: vi.fn() }}>
        <MemoryRouter>
          <AuthContext.Provider value={makeAuthValue('ADMIN', 'admin-1')}>
            <AdminBookingsPage />
          </AuthContext.Provider>
        </MemoryRouter>
      </ToastContext.Provider>,
    );

    await waitFor(() =>
      expect(screen.getByTestId('view-series-btn-b-admin-single')).toBeInTheDocument(),
    );
    await user.click(screen.getByTestId('view-series-btn-b-admin-single'));
    const seriesModal = await screen.findByTestId('admin-series-modal');
    await user.click(within(seriesModal).getByTestId('reschedule-series-btn'));

    const dialog = await screen.findByTestId('reschedule-dialog-content');
    await waitFor(() => expect(within(dialog).getByTestId('time-slot-14:00')).toBeInTheDocument());
    await user.click(within(dialog).getByTestId('reschedule-scope-single'));
    await user.click(within(dialog).getByTestId('time-slot-14:00'));
    await user.click(within(dialog).getByTestId('time-slot-15:30'));
    await user.type(within(dialog).getByTestId('reschedule-reason-input'), 'Đổi riêng buổi 1');
    await user.click(within(dialog).getByTestId('reschedule-confirm-btn'));

    await waitFor(() => expect(adminBookingApi.getBookingSeriesById).toHaveBeenCalledTimes(2));
    expect(screen.getByTestId('admin-series-modal')).toHaveTextContent('14:00 – 16:00');
  });
});
