import type { AuditEvent } from '../services/admin-audit.api';
import { formatVnDate, formatVnTime } from './bookingTime';

const FIELD_LABELS: Record<string, string> = {
  customerId: 'ID khách hàng',
  bookingCode: 'Mã đặt phòng',
  status: 'Trạng thái',
  paymentStatus: 'Thanh toán',
  paymentMethod: 'Phương thức',
  paidAt: 'Thanh toán lúc',
  txnRef: 'Mã giao dịch',
  providerTxnNo: 'Mã GD cổng thanh toán',
  bankCode: 'Ngân hàng',
  duplicateProvider: 'Cổng trùng kênh',
  intentAmount: 'Số tiền giao dịch',
  bookingTotal: 'Tổng tiền đơn hiện tại',
  checkedInAt: 'Check-in lúc',
  cancellationReason: 'Lý do hủy',
  roomId: 'Phòng',
  startTime: 'Bắt đầu',
  endTime: 'Kết thúc',
  totalAmount: 'Tổng tiền',
  note: 'Ghi chú',
  priceDelta: 'Chênh lệch giá',
  acknowledgePriceDelta: 'Xác nhận chênh lệch giá',
  acknowledgeFutureBookings: 'Xác nhận lịch đặt tương lai',
  reason: 'Lý do',
  acknowledgeConflictingBookings: 'Xác nhận lịch đặt trùng',
  lockReason: 'Lý do khóa',
  refundedAmount: 'Tổng tiền đã hoàn',
  refundAmount: 'Số tiền hoàn lần này',
  method: 'Phương thức hoàn tiền',
  intervalWeeks: 'Chu kỳ lặp (tuần)',
  requestedOccurrences: 'Số buổi yêu cầu',
  createdCount: 'Số buổi đã tạo',
  bookingCodes: 'Danh sách mã đặt phòng',
  conflictMode: 'Chế độ xử lý trùng lịch',
  cancelledBookingIds: 'Danh sách ID đơn đã hủy',
  cancelledBookingCodes: 'Danh sách mã đơn đã hủy',
  sessions: 'Danh sách buổi',
  dayOffset: 'Độ lệch ngày',
  startTimeOfDay: 'Giờ bắt đầu mới',
  endTimeOfDay: 'Giờ kết thúc mới',
};

const ISO_DATE_PREFIX = /^\d{4}-\d{2}-\d{2}T/;

export const formatAuditTime = (iso: string) => {
  const date = new Date(iso);
  return `${formatVnDate(date)} ${formatVnTime(date)}`;
};

function isAuditValueEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    return (
      Array.isArray(a) &&
      Array.isArray(b) &&
      a.length === b.length &&
      a.every((item, index) => isAuditValueEqual(item, b[index]))
    );
  }
  const objA = a as Record<string, unknown>;
  const objB = b as Record<string, unknown>;
  const keysA = Object.keys(objA);
  const keysB = Object.keys(objB);
  return (
    keysA.length === keysB.length &&
    keysA.every(
      (key) =>
        Object.prototype.hasOwnProperty.call(objB, key) && isAuditValueEqual(objA[key], objB[key]),
    )
  );
}

function formatSessionObject(record: Record<string, unknown>): string | null {
  if (
    typeof record.bookingCode !== 'string' ||
    typeof record.startTime !== 'string' ||
    typeof record.endTime !== 'string' ||
    !ISO_DATE_PREFIX.test(record.startTime) ||
    !ISO_DATE_PREFIX.test(record.endTime)
  ) {
    return null;
  }
  const start = new Date(record.startTime);
  const end = new Date(record.endTime);
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime())) {
    return null;
  }
  const timeRange =
    formatVnDate(start) === formatVnDate(end)
      ? `${formatVnDate(start)} ${formatVnTime(start)}–${formatVnTime(end)}`
      : `${formatAuditTime(record.startTime)}–${formatAuditTime(record.endTime)}`;
  const parts = [timeRange];
  if (typeof record.roomId === 'string' && record.roomId !== '') {
    parts.push(`phòng ${record.roomId}`);
  }
  if (
    (typeof record.totalAmount === 'string' && record.totalAmount !== '') ||
    typeof record.totalAmount === 'number'
  ) {
    parts.push(String(record.totalAmount));
  }
  return `${record.bookingCode} (${parts.join(', ')})`;
}

const display = (value: unknown): string => {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'string' && ISO_DATE_PREFIX.test(value)) return formatAuditTime(value);
  if (typeof value === 'boolean') return value ? 'Có' : 'Không';
  if (Array.isArray(value)) return value.length === 0 ? '—' : value.map(display).join(', ');
  if (typeof value === 'object') {
    const sessionSummary = formatSessionObject(value as Record<string, unknown>);
    if (sessionSummary !== null) return sessionSummary;
    return JSON.stringify(value) ?? '—';
  }
  return String(value);
};

/** Fields whose value changed; a create (no `before`) lists every recorded field. */
export function describeChanges(event: Pick<AuditEvent, 'before' | 'after'>) {
  const before = event.before ?? {};
  const after = event.after ?? {};
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])];
  return keys
    .filter((key) => event.before === null || !isAuditValueEqual(before[key], after[key]))
    .map((key) => ({
      key,
      label: FIELD_LABELS[key] ?? key,
      from: event.before === null ? null : display(before[key]),
      to: display(after[key]),
    }));
}
