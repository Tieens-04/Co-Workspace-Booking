import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AdminAuditPage } from '../pages/AdminAuditPage';
import { describeChanges } from '../utils/auditChanges';
import { adminAuditApi, AuditEvent } from '../services/admin-audit.api';

vi.mock('../services/admin-audit.api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../services/admin-audit.api')>()),
  adminAuditApi: { list: vi.fn() },
}));

const payment: AuditEvent = {
  id: 'evt-1',
  actorId: 'admin-1',
  actorRole: 'ADMIN',
  action: 'BOOKING_PAYMENT_CONFIRMED',
  entityType: 'BOOKING',
  entityId: 'booking-1',
  before: { bookingCode: 'CS-20261103-AB12', paymentStatus: 'UNPAID', paymentMethod: null },
  after: { bookingCode: 'CS-20261103-AB12', paymentStatus: 'PAID', paymentMethod: 'CASH' },
  createdAt: '2026-11-03T03:15:00.000Z',
};
const page = (items: AuditEvent[], total = items.length, current = 1) => ({
  success: true as const,
  message: 'OK',
  data: {
    items,
    pagination: { page: current, limit: 20, total, totalPages: Math.max(1, Math.ceil(total / 20)) },
  },
});

describe('AdminAuditPage (CWB-67)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(adminAuditApi.list).mockResolvedValue(page([payment]));
  });

  it('lists events with action label, Vietnam time, actor and changed fields only', async () => {
    render(<AdminAuditPage />);

    const row = await screen.findByTestId('audit-row-evt-1');
    expect(row).toHaveTextContent('Xác nhận thanh toán');
    expect(row).toHaveTextContent('2026-11-03 10:15');
    expect(row).toHaveTextContent('admin-1 (ADMIN)');
    expect(row).toHaveTextContent('Thanh toán:UNPAID → PAID');
    expect(row).toHaveTextContent('Phương thức:— → CASH');
    expect(row).not.toHaveTextContent('Mã đặt phòng');
    expect(adminAuditApi.list).toHaveBeenCalledWith({ page: 1, limit: 20 }, expect.anything());
  });

  it('sends selected filters and resets to the first page', async () => {
    const user = userEvent.setup();
    vi.mocked(adminAuditApi.list)
      .mockResolvedValueOnce(page([payment], 45))
      .mockResolvedValue(page([payment], 45, 2));
    render(<AdminAuditPage />);
    await screen.findByTestId('audit-row-evt-1');

    await user.click(screen.getByRole('button', { name: /trang sau|tiếp/i }));
    await waitFor(() =>
      expect(adminAuditApi.list).toHaveBeenLastCalledWith(
        expect.objectContaining({ page: 2 }),
        expect.anything(),
      ),
    );

    await user.selectOptions(screen.getByLabelText('Đối tượng'), 'BOOKING');
    await user.selectOptions(screen.getByLabelText('Thao tác'), 'BOOKING_CANCELLED_BY_ADMIN');
    await user.type(screen.getByLabelText('Mã đối tượng (ID)'), '  booking-1 ');
    await user.click(screen.getByTestId('audit-apply'));

    await waitFor(() =>
      expect(adminAuditApi.list).toHaveBeenLastCalledWith(
        {
          page: 1,
          limit: 20,
          entityType: 'BOOKING',
          action: 'BOOKING_CANCELLED_BY_ADMIN',
          entityId: 'booking-1',
        },
        expect.anything(),
      ),
    );
  });

  it('shows empty and retryable error states', async () => {
    const user = userEvent.setup();
    vi.mocked(adminAuditApi.list)
      .mockRejectedValueOnce({ response: { data: { message: 'Lỗi máy chủ' } } })
      .mockResolvedValueOnce(page([]));
    render(<AdminAuditPage />);

    expect(await screen.findByText('Lỗi máy chủ')).toBeInTheDocument();
    await user.click(screen.getByTestId('audit-retry'));
    expect(await screen.findByText('Chưa có thao tác nào')).toBeInTheDocument();
  });

  it('lists every recorded field for a creation event', () => {
    const changes = describeChanges({
      before: null,
      after: { bookingCode: 'CS-20261103-ZZ99', totalAmount: '200.00' },
    });
    expect(changes).toEqual([
      { key: 'bookingCode', label: 'Mã đặt phòng', from: null, to: 'CS-20261103-ZZ99' },
      { key: 'totalAmount', label: 'Tổng tiền', from: null, to: '200.00' },
    ]);
  });

  it('renders CLOSURE audit events with Vietnamese labels and filters by CLOSURE entity (CWB-86)', async () => {
    const user = userEvent.setup();
    const closureCreated: AuditEvent = {
      id: 'evt-closure-1',
      actorId: 'admin-1',
      actorRole: 'ADMIN',
      action: 'CLOSURE_CREATED' as AuditEvent['action'],
      entityType: 'CLOSURE' as AuditEvent['entityType'],
      entityId: 'closure-1',
      before: null,
      after: {
        roomId: null,
        startTime: '2026-12-25T01:00:00.000Z',
        endTime: '2026-12-25T11:00:00.000Z',
        reason: 'Nghỉ Giáng Sinh',
        acknowledgeConflictingBookings: true,
      },
      createdAt: '2026-11-09T03:00:00.000Z',
    };
    vi.mocked(adminAuditApi.list).mockResolvedValue(page([closureCreated]));

    render(<AdminAuditPage />);

    const row = await screen.findByTestId('audit-row-evt-closure-1');
    expect(row).toHaveTextContent('Tạo khung đóng cửa');
    expect(row).toHaveTextContent('Khung đóng cửa');
    expect(row).toHaveTextContent('Lý do:Nghỉ Giáng Sinh');
    expect(row).toHaveTextContent('Xác nhận lịch đặt trùng:Có');

    await user.selectOptions(screen.getByLabelText('Đối tượng'), 'CLOSURE');
    await user.click(screen.getByTestId('audit-apply'));

    await waitFor(() =>
      expect(adminAuditApi.list).toHaveBeenLastCalledWith(
        expect.objectContaining({ entityType: 'CLOSURE' }),
        expect.anything(),
      ),
    );
  });

  it('omits structurally unchanged JSON arrays/objects and formats sessions, arrays, empty arrays, and plain objects without [object Object] (A01-06)', () => {
    const unchangedSession = {
      bookingCode: 'CS-20261110-S001',
      roomId: 'room-1',
      startTime: '2026-11-10T02:00:00.000Z',
      endTime: '2026-11-10T04:00:00.000Z',
      totalAmount: '200000.00',
    };

    const unchangedChanges = describeChanges({
      before: {
        sessions: [{ ...unchangedSession }],
        metadata: { tags: ['vip', 'quiet'], nested: { ok: true } },
        bookingCodes: ['CS-1', 'CS-2'],
      },
      after: {
        sessions: [{ ...unchangedSession }],
        metadata: { nested: { ok: true }, tags: ['vip', 'quiet'] },
        bookingCodes: ['CS-1', 'CS-2'],
        dayOffset: 0,
      },
    });
    expect(unchangedChanges).toEqual([
      { key: 'dayOffset', label: 'Độ lệch ngày', from: '—', to: '0' },
    ]);

    const roomOnlyRescheduleChanges = describeChanges({
      before: {
        sessions: [
          {
            bookingCode: 'CS-20261110-S001',
            roomId: 'room-a',
            startTime: '2026-11-10T02:00:00.000Z',
            endTime: '2026-11-10T04:00:00.000Z',
            totalAmount: '200000.00',
          },
        ],
      },
      after: {
        reason: 'Chuyển phòng rộng hơn',
        dayOffset: 0,
        startTimeOfDay: '09:00',
        endTimeOfDay: '11:00',
        sessions: [
          {
            bookingCode: 'CS-20261110-S001',
            roomId: 'room-b',
            startTime: '2026-11-10T02:00:00.000Z',
            endTime: '2026-11-10T04:00:00.000Z',
            totalAmount: '200000.00',
          },
        ],
      },
    });
    expect(roomOnlyRescheduleChanges).toEqual([
      {
        key: 'sessions',
        label: 'Danh sách buổi',
        from: 'CS-20261110-S001 (2026-11-10 09:00–11:00, phòng room-a, 200000.00)',
        to: 'CS-20261110-S001 (2026-11-10 09:00–11:00, phòng room-b, 200000.00)',
      },
      { key: 'reason', label: 'Lý do', from: '—', to: 'Chuyển phòng rộng hơn' },
      { key: 'dayOffset', label: 'Độ lệch ngày', from: '—', to: '0' },
      { key: 'startTimeOfDay', label: 'Giờ bắt đầu mới', from: '—', to: '09:00' },
      { key: 'endTimeOfDay', label: 'Giờ kết thúc mới', from: '—', to: '11:00' },
    ]);

    const miscChanges = describeChanges({
      before: null,
      after: {
        bookingCodes: [],
        extra: { note: 'custom', count: 2 },
      },
    });
    expect(miscChanges).toEqual([
      { key: 'bookingCodes', label: 'Danh sách mã đặt phòng', from: null, to: '—' },
      { key: 'extra', label: 'extra', from: null, to: '{"note":"custom","count":2}' },
    ]);
  });

  it('renders BOOKING_SERIES_*, BOOKING_REFUNDED, and USER_LOCKED/UNLOCKED events with Vietnamese labels and zero [object Object] (A01-06)', async () => {
    const events: AuditEvent[] = [
      {
        id: 'evt-series-resched',
        actorId: 'admin-1',
        actorRole: 'ADMIN',
        action: 'BOOKING_SERIES_RESCHEDULED',
        entityType: 'BOOKING_SERIES',
        entityId: 'series-1',
        before: {
          sessions: [
            {
              bookingCode: 'CS-20261110-S001',
              roomId: 'room-1',
              startTime: '2026-11-10T02:00:00.000Z',
              endTime: '2026-11-10T04:00:00.000Z',
              totalAmount: '200000.00',
            },
          ],
        },
        after: {
          reason: 'Khách dời sang buổi chiều',
          dayOffset: 1,
          startTimeOfDay: '14:00',
          endTimeOfDay: '16:00',
          sessions: [
            {
              bookingCode: 'CS-20261110-S001',
              roomId: 'room-1',
              startTime: '2026-11-11T07:00:00.000Z',
              endTime: '2026-11-11T09:00:00.000Z',
              totalAmount: '200000.00',
            },
          ],
        },
        createdAt: '2026-11-09T03:00:00.000Z',
      },
      {
        id: 'evt-series-create',
        actorId: 'admin-1',
        actorRole: 'ADMIN',
        action: 'BOOKING_SERIES_CREATED_BY_ADMIN',
        entityType: 'BOOKING_SERIES',
        entityId: 'series-2',
        before: null,
        after: {
          intervalWeeks: 1,
          requestedOccurrences: 3,
          createdCount: 2,
          bookingCodes: ['CS-20261110-A111', 'CS-20261117-B222'],
          conflictMode: 'SKIP_CONFLICTS',
        },
        createdAt: '2026-11-09T04:00:00.000Z',
      },
      {
        id: 'evt-series-cancel',
        actorId: 'admin-1',
        actorRole: 'ADMIN',
        action: 'BOOKING_SERIES_CANCELLED_BY_ADMIN',
        entityType: 'BOOKING_SERIES',
        entityId: 'series-2',
        before: null,
        after: {
          reason: 'Bảo trì định kỳ',
          cancelledBookingIds: ['b-1', 'b-2'],
          cancelledBookingCodes: ['CS-20261110-A111', 'CS-20261117-B222'],
        },
        createdAt: '2026-11-09T05:00:00.000Z',
      },
      {
        id: 'evt-refund',
        actorId: 'admin-1',
        actorRole: 'ADMIN',
        action: 'BOOKING_REFUNDED',
        entityType: 'BOOKING',
        entityId: 'booking-2',
        before: { paymentStatus: 'PAID', refundedAmount: '0.00' },
        after: {
          paymentStatus: 'REFUNDED',
          refundedAmount: '200000.00',
          refundAmount: '200000.00',
          method: 'CASH',
          reason: 'Hoàn tiền đầy đủ',
        },
        createdAt: '2026-11-09T06:00:00.000Z',
      },
      {
        id: 'evt-user-unlock',
        actorId: 'admin-1',
        actorRole: 'ADMIN',
        action: 'USER_UNLOCKED',
        entityType: 'USER',
        entityId: 'user-1',
        before: { status: 'LOCKED', lockReason: 'Vi phạm nội quy' },
        after: { status: 'ACTIVE', reason: 'Đã xác minh lại' },
        createdAt: '2026-11-09T07:00:00.000Z',
      },
    ];
    vi.mocked(adminAuditApi.list).mockResolvedValue(page(events));

    render(<AdminAuditPage />);

    const reschedRow = await screen.findByTestId('audit-row-evt-series-resched');
    expect(screen.getByTestId('audit-list').textContent).not.toContain('[object Object]');
    expect(reschedRow).toHaveTextContent('Danh sách buổi:');
    expect(reschedRow).toHaveTextContent(
      'CS-20261110-S001 (2026-11-10 09:00–11:00, phòng room-1, 200000.00)',
    );
    expect(reschedRow).toHaveTextContent(
      'CS-20261110-S001 (2026-11-11 14:00–16:00, phòng room-1, 200000.00)',
    );
    expect(reschedRow).toHaveTextContent('Độ lệch ngày:— → 1');
    expect(reschedRow).toHaveTextContent('Giờ bắt đầu mới:— → 14:00');
    expect(reschedRow).toHaveTextContent('Giờ kết thúc mới:— → 16:00');

    const createRow = screen.getByTestId('audit-row-evt-series-create');
    expect(createRow).toHaveTextContent('Chu kỳ lặp (tuần):1');
    expect(createRow).toHaveTextContent('Số buổi yêu cầu:3');
    expect(createRow).toHaveTextContent('Số buổi đã tạo:2');
    expect(createRow).toHaveTextContent(
      'Danh sách mã đặt phòng:CS-20261110-A111, CS-20261117-B222',
    );
    expect(createRow).toHaveTextContent('Chế độ xử lý trùng lịch:SKIP_CONFLICTS');

    const cancelRow = screen.getByTestId('audit-row-evt-series-cancel');
    expect(cancelRow).toHaveTextContent('Danh sách ID đơn đã hủy:b-1, b-2');
    expect(cancelRow).toHaveTextContent(
      'Danh sách mã đơn đã hủy:CS-20261110-A111, CS-20261117-B222',
    );

    const refundRow = screen.getByTestId('audit-row-evt-refund');
    expect(refundRow).toHaveTextContent('Tổng tiền đã hoàn:0.00 → 200000.00');
    expect(refundRow).toHaveTextContent('Số tiền hoàn lần này:— → 200000.00');
    expect(refundRow).toHaveTextContent('Phương thức hoàn tiền:— → CASH');

    const unlockRow = screen.getByTestId('audit-row-evt-user-unlock');
    expect(unlockRow).toHaveTextContent('Lý do khóa:Vi phạm nội quy → —');
  });
});
