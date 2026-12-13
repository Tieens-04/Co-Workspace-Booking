import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import {
  CalendarX,
  CircleAlert,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  Building2,
  DoorOpen,
} from 'lucide-react';
import { PageHeader } from '@/components/common/PageHeader';
import { Field } from '@/components/common/Field';
import { EmptyState, ErrorState } from '@/components/common/EmptyState';
import { NativeSelect, Checkbox } from '@/components/common/NativeSelect';
import { Pagination } from '@/components/common/Pagination';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { adminHeadClass, stackedTable as st } from '../components/admin/stackedTable';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { usePageTitle } from '../hooks/usePageTitle';
import { useToast } from '../hooks/useToast';
import { adminClosureApi } from '../services/admin-closure.api';
import { adminRoomApi } from '../services/admin-room.api';
import {
  ClosureItem,
  ConflictingBooking,
  CreateClosurePayload,
  UpdateClosurePayload,
} from '../types/closure';
import { PaginationMeta, RoomListItem } from '../types/room';
import {
  formatVnDate,
  formatVnDateTimeLocal,
  formatVnTime,
  isSlotAligned,
  parseVnDateTimeLocalToUtc,
} from '../utils/bookingTime';

const PAGE_SIZE = 10;
const CLOSURE_DATETIME_MIN = '1970-01-01T00:00';
const CLOSURE_SLOT_ALIGNED_STEP_SECONDS = 1800;

interface ConflictData {
  count: number;
  bookings: ConflictingBooking[];
}

interface ClosureFieldErrors {
  roomId?: string;
  startTime?: string;
  endTime?: string;
  reason?: string;
}

type PendingClosureSubmission =
  | { mode: 'create'; payload: CreateClosurePayload }
  | { mode: 'edit'; id: string; payload: UpdateClosurePayload };

interface ServerErrorPayload {
  code?: string;
  message?: string;
  details?:
    | { conflictingBookingCount?: number; bookings?: ConflictingBooking[] }
    | Array<{ field?: string; message?: string }>;
}

const CLOSURE_TIME_FIELD_LABELS = {
  startTime: { lower: 'thời gian bắt đầu', capitalized: 'Thời gian bắt đầu' },
  endTime: { lower: 'thời gian kết thúc', capitalized: 'Thời gian kết thúc' },
} as const;
const CLOSURE_RANGE_ORDER_ERROR = 'Thời gian kết thúc phải sau thời gian bắt đầu.';

function validateClosureTimeBound(
  field: 'startTime' | 'endTime',
  rawValue: string,
): { date: Date | null; error?: string } {
  const { lower, capitalized } = CLOSURE_TIME_FIELD_LABELS[field];
  if (!rawValue) {
    return { date: null, error: `Vui lòng chọn ${lower}.` };
  }
  const date = parseVnDateTimeLocalToUtc(rawValue);
  if (!date) {
    return { date: null, error: `Định dạng ${lower} không hợp lệ.` };
  }
  if (!isSlotAligned(date)) {
    return {
      date,
      error: `${capitalized} phải đúng mốc 30 phút (ví dụ: 09:00, 09:30) với giây bằng 0.`,
    };
  }
  return { date };
}

const formatInputFromIso = (iso: string): string => {
  const parsed = new Date(iso);
  return Number.isNaN(parsed.getTime()) ? '' : formatVnDateTimeLocal(parsed);
};

const formatDisplayTime = (isoString: string): string => {
  const date = new Date(isoString);
  if (isNaN(date.getTime())) return '—';
  return `${formatVnTime(date)} ${formatVnDate(date)}`;
};

export const AdminClosuresPage: React.FC = () => {
  usePageTitle('Quản lý khung đóng cửa');
  const { showToast } = useToast();
  const [closures, setClosures] = useState<ClosureItem[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta | null>(null);
  const [page, setPage] = useState(1);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Filter states
  const [rooms, setRooms] = useState<RoomListItem[]>([]);
  const [selectedRoomFilter, setSelectedRoomFilter] = useState<string>('');
  const [upcomingOnly, setUpcomingOnly] = useState<boolean>(false);

  // Form modal state
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingClosure, setEditingClosure] = useState<ClosureItem | null>(null);
  const [formScope, setFormScope] = useState<'FACILITY' | 'ROOM'>('FACILITY');
  const [formRoomId, setFormRoomId] = useState<string>('');
  const [formStartTime, setFormStartTime] = useState<string>('');
  const [formEndTime, setFormEndTime] = useState<string>('');
  const [formReason, setFormReason] = useState<string>('');
  const [fieldErrors, setFieldErrors] = useState<ClosureFieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  // Conflict warning modal state
  const [conflictData, setConflictData] = useState<ConflictData | null>(null);
  const [pendingSubmission, setPendingSubmission] = useState<PendingClosureSubmission | null>(null);
  const [isConfirmingConflict, setIsConfirmingConflict] = useState(false);

  // Delete modal state
  const [deleteTarget, setDeleteTarget] = useState<ClosureItem | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const requestRef = useRef<AbortController | null>(null);

  // Load all admin rooms (including ARCHIVED) for filter and modal dropdown
  useEffect(() => {
    const controller = new AbortController();
    const loadRooms = async () => {
      try {
        const first = await adminRoomApi.getAdminRooms({ page: 1, limit: 100 }, controller.signal);
        if (controller.signal.aborted || !first?.success || !first.data?.items) return;
        const collected = [...first.data.items];
        const rawTotalPages = first.data.pagination?.totalPages ?? 1;
        if (rawTotalPages > 10) {
          console.warn(
            `[AdminClosuresPage] Tổng số trang phòng (${rawTotalPages}) vượt giới hạn tải 10 trang (1000 phòng).`,
          );
        }
        const totalPages = Math.min(rawTotalPages, 10);
        for (let nextPage = 2; nextPage <= totalPages; nextPage++) {
          if (controller.signal.aborted) break;
          const nextRes = await adminRoomApi.getAdminRooms(
            { page: nextPage, limit: 100 },
            controller.signal,
          );
          if (nextRes?.success && nextRes.data?.items) {
            collected.push(...nextRes.data.items);
          }
        }
        if (!controller.signal.aborted) {
          setRooms(collected);
        }
      } catch {
        // Non-critical room list failure
      }
    };
    void loadRooms();
    return () => {
      controller.abort();
    };
  }, []);

  const loadClosures = useCallback(async () => {
    requestRef.current?.abort();
    const controller = new AbortController();
    requestRef.current = controller;
    setIsLoading(true);
    setLoadError(null);

    try {
      const res = await adminClosureApi.list(
        {
          page,
          limit: PAGE_SIZE,
          roomId: selectedRoomFilter || undefined,
          upcoming: upcomingOnly || undefined,
        },
        controller.signal,
      );

      if (controller.signal.aborted) return;
      if (res.success && res.data) {
        setClosures(res.data.items);
        setPagination({
          page: res.data.page,
          limit: res.data.limit,
          total: res.data.total,
          totalPages: res.data.totalPages,
        });
      }
    } catch (err: unknown) {
      if (controller.signal.aborted) return;
      const msg =
        (err as { response?: { data?: { message?: string } } }).response?.data?.message ||
        'Không thể tải danh sách khung đóng cửa.';
      setLoadError(msg);
    } finally {
      if (requestRef.current === controller) {
        setIsLoading(false);
      }
    }
  }, [page, selectedRoomFilter, upcomingOnly]);

  useEffect(() => {
    void loadClosures();
    return () => requestRef.current?.abort();
  }, [loadClosures]);

  const openCreateModal = () => {
    setEditingClosure(null);
    setFormScope('FACILITY');
    setFormRoomId('');
    // Default to tomorrow 08:00 - 12:00
    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const dateStr = formatVnDate(tomorrow);
    setFormStartTime(`${dateStr}T08:00`);
    setFormEndTime(`${dateStr}T12:00`);
    setFormReason('');
    setFieldErrors({});
    setFormError(null);
    setConflictData(null);
    setPendingSubmission(null);
    setIsFormOpen(true);
  };

  const openEditModal = (closure: ClosureItem) => {
    setEditingClosure(closure);
    setFormScope(closure.roomId ? 'ROOM' : 'FACILITY');
    setFormRoomId(closure.roomId || '');
    setFormStartTime(formatInputFromIso(closure.startTime));
    setFormEndTime(formatInputFromIso(closure.endTime));
    setFormReason(closure.reason);
    setFieldErrors({});
    setFormError(null);
    setConflictData(null);
    setPendingSubmission(null);
    setIsFormOpen(true);
  };

  const applyServerError = (
    resp: { status?: number; data?: ServerErrorPayload } | undefined,
    fallbackMessage: string,
  ): boolean => {
    const code = resp?.data?.code;
    const details = resp?.data?.details;
    const nextFieldErrors: ClosureFieldErrors = {};

    if ((code === 'VALIDATION_ERROR' || code === 'CLOSURE_ENDED') && Array.isArray(details)) {
      for (const item of details) {
        if (!item.message) continue;
        if (item.field === 'roomId') nextFieldErrors.roomId = item.message;
        else if (item.field === 'startTime') nextFieldErrors.startTime = item.message;
        else if (item.field === 'endTime') nextFieldErrors.endTime = item.message;
        else if (item.field === 'reason') nextFieldErrors.reason = item.message;
      }
    }

    if (code === 'CLOSURE_ENDED' && !nextFieldErrors.endTime) {
      nextFieldErrors.endTime =
        resp?.data?.message || 'Thời gian kết thúc khung đóng cửa phải ở trong tương lai.';
    }

    if (Object.keys(nextFieldErrors).length > 0) {
      setFieldErrors(nextFieldErrors);
      setFormError(null);
      return true;
    }

    setFieldErrors({});
    setFormError(resp?.data?.message || fallbackMessage);
    return false;
  };

  const handleFormSubmit = async (e?: React.FormEvent, acknowledge = false) => {
    if (e) e.preventDefault();
    if (isSaving) return;

    const nextErrors: ClosureFieldErrors = {};
    const targetRoomId = formScope === 'ROOM' ? formRoomId : null;
    const trimmedReason = formReason.trim();

    if (formScope === 'ROOM' && !formRoomId) {
      nextErrors.roomId = 'Vui lòng chọn phòng cần đóng cửa.';
    }
    if (!trimmedReason) {
      nextErrors.reason = 'Lý do đóng cửa không được để trống.';
    }

    const initialStartInput = editingClosure ? formatInputFromIso(editingClosure.startTime) : '';
    const initialEndInput = editingClosure ? formatInputFromIso(editingClosure.endTime) : '';
    const roomChanged = editingClosure ? targetRoomId !== (editingClosure.roomId ?? null) : true;
    const rawStartChanged = editingClosure ? formStartTime !== initialStartInput : true;
    const rawEndChanged = editingClosure ? formEndTime !== initialEndInput : true;
    const scheduleOrScopeChanged =
      !editingClosure || roomChanged || rawStartChanged || rawEndChanged;

    let resolvedStartIso = '';
    let resolvedEndIso = '';

    if (scheduleOrScopeChanged) {
      const startCheck = validateClosureTimeBound('startTime', formStartTime);
      const endCheck = validateClosureTimeBound('endTime', formEndTime);

      if (startCheck.error) nextErrors.startTime = startCheck.error;
      if (endCheck.error) nextErrors.endTime = endCheck.error;

      if (startCheck.date && endCheck.date && !nextErrors.endTime) {
        if (endCheck.date.getTime() <= startCheck.date.getTime()) {
          nextErrors.endTime = CLOSURE_RANGE_ORDER_ERROR;
        } else if (endCheck.date.getTime() <= Date.now()) {
          nextErrors.endTime = 'Thời gian kết thúc khung đóng cửa phải ở trong tương lai.';
        }
      }

      if (startCheck.date) resolvedStartIso = startCheck.date.toISOString();
      if (endCheck.date) resolvedEndIso = endCheck.date.toISOString();
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      setFormError(null);
      return;
    }

    let submission: PendingClosureSubmission;
    if (editingClosure) {
      const updatePayload: UpdateClosurePayload = {};
      if (roomChanged) updatePayload.roomId = targetRoomId;
      if (
        scheduleOrScopeChanged &&
        resolvedStartIso &&
        resolvedStartIso !== new Date(editingClosure.startTime).toISOString()
      ) {
        updatePayload.startTime = resolvedStartIso;
      }
      if (
        scheduleOrScopeChanged &&
        resolvedEndIso &&
        resolvedEndIso !== new Date(editingClosure.endTime).toISOString()
      ) {
        updatePayload.endTime = resolvedEndIso;
      }
      if (trimmedReason !== editingClosure.reason || Object.keys(updatePayload).length === 0) {
        updatePayload.reason = trimmedReason;
      }
      if (scheduleOrScopeChanged) {
        updatePayload.acknowledgeConflictingBookings = acknowledge;
      }
      submission = { mode: 'edit', id: editingClosure.id, payload: updatePayload };
    } else {
      submission = {
        mode: 'create',
        payload: {
          roomId: targetRoomId,
          startTime: resolvedStartIso,
          endTime: resolvedEndIso,
          reason: trimmedReason,
          acknowledgeConflictingBookings: acknowledge,
        },
      };
    }

    setFieldErrors({});
    setFormError(null);
    setIsSaving(true);

    try {
      if (submission.mode === 'edit') {
        await adminClosureApi.update(submission.id, submission.payload);
        showToast('Cập nhật khung đóng cửa thành công', 'success');
      } else {
        await adminClosureApi.create(submission.payload);
        showToast('Tạo khung đóng cửa thành công', 'success');
      }

      setIsFormOpen(false);
      setConflictData(null);
      setPendingSubmission(null);
      await loadClosures();
    } catch (err: unknown) {
      const resp = (err as { response?: { status?: number; data?: ServerErrorPayload } }).response;

      if (resp?.data?.code === 'CLOSURE_HAS_CONFLICTING_BOOKINGS') {
        const conflictDetails =
          resp.data.details && !Array.isArray(resp.data.details) ? resp.data.details : undefined;
        setConflictData({
          count: conflictDetails?.conflictingBookingCount || conflictDetails?.bookings?.length || 0,
          bookings: conflictDetails?.bookings || [],
        });
        setPendingSubmission(submission);
      } else {
        applyServerError(resp, 'Không thể lưu khung đóng cửa. Vui lòng kiểm tra lại.');
      }
    } finally {
      setIsSaving(false);
    }
  };

  const handleConfirmConflict = async () => {
    if (!pendingSubmission || isConfirmingConflict) return;
    setIsConfirmingConflict(true);

    try {
      if (pendingSubmission.mode === 'edit') {
        await adminClosureApi.update(pendingSubmission.id, {
          ...pendingSubmission.payload,
          acknowledgeConflictingBookings: true,
        });
        showToast('Đã cập nhật khung đóng cửa (đã xác nhận các lịch trùng)', 'success');
      } else {
        await adminClosureApi.create({
          ...pendingSubmission.payload,
          acknowledgeConflictingBookings: true,
        });
        showToast('Đã tạo khung đóng cửa (đã xác nhận các lịch trùng)', 'success');
      }

      setConflictData(null);
      setPendingSubmission(null);
      setIsFormOpen(false);
      await loadClosures();
    } catch (err: unknown) {
      const resp = (err as { response?: { status?: number; data?: ServerErrorPayload } }).response;
      const mappedToField = applyServerError(
        resp,
        'Không thể lưu khung đóng cửa sau khi xác nhận.',
      );
      const isTerminalClientError =
        typeof resp?.status === 'number' && resp.status >= 400 && resp.status < 500;
      if (mappedToField || isTerminalClientError) {
        setConflictData(null);
        setPendingSubmission(null);
      }
      if (!mappedToField) {
        showToast(resp?.data?.message || 'Không thể lưu khung đóng cửa sau khi xác nhận.', 'error');
      }
    } finally {
      setIsConfirmingConflict(false);
    }
  };

  const handleDeleteConfirm = async () => {
    if (!deleteTarget || isDeleting) return;
    setIsDeleting(true);

    try {
      await adminClosureApi.delete(deleteTarget.id);
      showToast('Đã xóa khung đóng cửa', 'success');
      setDeleteTarget(null);
      await loadClosures();
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { message?: string } } }).response?.data?.message ||
        'Không thể xóa khung đóng cửa.';
      showToast(msg, 'error');
    } finally {
      setIsDeleting(false);
    }
  };

  const filterRoomId = useId();
  const filterUpcomingId = useId();

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-8">
      <PageHeader
        eyebrow="Vận hành"
        title="Quản lý khung đóng cửa"
        description="Thiết lập lịch nghỉ lễ, bảo trì toàn cơ sở hoặc đóng cửa theo phòng. Hệ thống tự động chặn đặt phòng trong các khung giờ này."
        actions={
          <Button variant="glass" onClick={openCreateModal} data-testid="btn-add-closure">
            <Plus aria-hidden="true" className="size-4" />
            Thêm khung đóng cửa
          </Button>
        }
      />

      {/* Filter bar */}
      <Card className="bento-card p-4 sm:p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="flex flex-1 flex-col gap-4 sm:flex-row sm:items-end">
            <Field id={filterRoomId} label="Lọc theo phòng" className="w-full sm:w-64">
              <NativeSelect
                id={filterRoomId}
                value={selectedRoomFilter}
                onChange={(e) => {
                  setSelectedRoomFilter(e.target.value);
                  setPage(1);
                }}
                data-testid="filter-room-select"
              >
                <option value="">Tất cả phạm vi</option>
                {/* ARCHIVED rooms remain selectable in the filter so admins can audit historical
                    closures; the create/edit modal disables ARCHIVED rooms for new closures. */}
                {rooms.map((r) => (
                  <option key={r.id} value={r.id}>
                    Phòng: {r.name}
                    {r.status === 'ARCHIVED' ? ' (Ngừng kinh doanh)' : ''}
                  </option>
                ))}
              </NativeSelect>
            </Field>

            <div className="flex min-h-10 items-center gap-2.5 sm:pb-1">
              <Checkbox
                id={filterUpcomingId}
                className="size-6"
                checked={upcomingOnly}
                onChange={(e) => {
                  setUpcomingOnly(e.target.checked);
                  setPage(1);
                }}
                data-testid="filter-upcoming-checkbox"
              />
              <label
                htmlFor={filterUpcomingId}
                className="cursor-pointer text-sm font-medium text-foreground select-none"
              >
                Chỉ hiện khung sắp tới / đang diễn ra
              </label>
            </div>
          </div>

          <Button
            variant="outline"
            size="sm"
            onClick={() => void loadClosures()}
            disabled={isLoading}
            data-testid="btn-refresh-closures"
          >
            <RefreshCw aria-hidden="true" className={`size-4 ${isLoading ? 'animate-spin' : ''}`} />
            Làm mới
          </Button>
        </div>
      </Card>

      {/* Closures table */}
      {loadError ? (
        <ErrorState
          title="Không thể tải danh sách khung đóng cửa"
          description={loadError}
          onRetry={() => void loadClosures()}
        />
      ) : isLoading && closures.length === 0 ? (
        <Card className="bento-card p-6">
          <div className="space-y-4">
            <Skeleton className="h-8 w-1/3" />
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
          </div>
        </Card>
      ) : closures.length === 0 ? (
        <EmptyState
          icon={CalendarX}
          title="Chưa có khung đóng cửa nào"
          description="Hiện tại không có lịch nghỉ lễ hoặc khung bảo trì nào được ghi nhận."
          action={
            <Button variant="glass" onClick={openCreateModal} data-testid="btn-empty-add-closure">
              <Plus aria-hidden="true" className="size-4" />
              Thêm khung đóng cửa
            </Button>
          }
        />
      ) : (
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4">
          <div className={st.frame}>
            <Table className={cn('md:min-w-[760px]', st.table)} data-testid="closures-table">
              <TableHeader className={cn('bg-surface-elevated', st.header)}>
                <TableRow className="hover:bg-transparent">
                  <TableHead className={adminHeadClass}>Phạm vi</TableHead>
                  <TableHead className={adminHeadClass}>Bắt đầu</TableHead>
                  <TableHead className={adminHeadClass}>Kết thúc</TableHead>
                  <TableHead className={adminHeadClass}>Lý do</TableHead>
                  <TableHead className={adminHeadClass}>Người tạo</TableHead>
                  <TableHead className={cn(adminHeadClass, 'text-right')}>Thao tác</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className={st.body}>
                {closures.map((closure) => (
                  <TableRow
                    key={closure.id}
                    className={st.row}
                    data-testid={`closure-row-${closure.id}`}
                  >
                    <TableCell
                      data-label="Phạm vi"
                      className={cn('px-4 py-3 font-medium', st.cell, st.full)}
                    >
                      {closure.roomId && closure.room ? (
                        <Badge variant="outline" className="flex w-fit items-center gap-1">
                          <DoorOpen aria-hidden="true" className="size-3" />
                          {closure.room.name}
                        </Badge>
                      ) : (
                        <Badge
                          variant="outline"
                          className="flex w-fit items-center gap-1 border-status-warning-border bg-status-warning-bg text-status-warning"
                        >
                          <Building2 aria-hidden="true" className="size-3" />
                          Toàn cơ sở
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell
                      data-label="Bắt đầu"
                      className={cn(
                        'px-4 py-3 font-mono tabular-nums text-muted-foreground',
                        st.cell,
                      )}
                    >
                      {formatDisplayTime(closure.startTime)}
                    </TableCell>
                    <TableCell
                      data-label="Kết thúc"
                      className={cn(
                        'px-4 py-3 font-mono tabular-nums text-muted-foreground',
                        st.cell,
                      )}
                    >
                      {formatDisplayTime(closure.endTime)}
                    </TableCell>
                    <TableCell
                      data-label="Lý do"
                      className={cn(
                        'max-w-xs truncate px-4 py-3 max-md:max-w-none',
                        st.cell,
                        st.full,
                      )}
                      title={closure.reason}
                    >
                      {closure.reason}
                    </TableCell>
                    <TableCell
                      data-label="Người tạo"
                      className={cn('px-4 py-3 text-muted-foreground', st.cell, st.full)}
                    >
                      {closure.createdBy?.fullName || closure.createdBy?.email || '—'}
                    </TableCell>
                    <TableCell className={cn('px-4 py-3 text-right', st.cell, st.full, st.noLabel)}>
                      <div className="flex items-center justify-end gap-1">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => openEditModal(closure)}
                          title="Chỉnh sửa"
                          data-testid={`btn-edit-closure-${closure.id}`}
                        >
                          <Pencil aria-hidden="true" className="size-4" />
                          <span className="sr-only">Chỉnh sửa</span>
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setDeleteTarget(closure)}
                          className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                          title="Xóa"
                          data-testid={`btn-delete-closure-${closure.id}`}
                        >
                          <Trash2 aria-hidden="true" className="size-4" />
                          <span className="sr-only">Xóa</span>
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          {pagination && pagination.totalPages > 1 && (
            <div className="flex justify-center pt-2">
              <Pagination
                page={page}
                totalPages={pagination.totalPages}
                onPageChange={(newPage) => setPage(newPage)}
              />
            </div>
          )}
        </div>
      )}

      {/* Modal Thêm / Sửa khung đóng cửa */}
      <Dialog open={isFormOpen} onOpenChange={setIsFormOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {editingClosure ? 'Chỉnh sửa khung đóng cửa' : 'Thêm khung đóng cửa mới'}
            </DialogTitle>
            <DialogDescription>
              Thiết lập khung giờ đóng cửa. Hệ thống sẽ chặn các lượt đặt phòng mới trong thời gian
              này.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={(e) => void handleFormSubmit(e)} noValidate className="grid gap-4 py-2">
            <Field id="closure-scope" label="Phạm vi áp dụng">
              <NativeSelect
                id="closure-scope"
                value={formScope}
                onChange={(e) => {
                  const nextScope = e.target.value as 'FACILITY' | 'ROOM';
                  const nextRoomId = nextScope === 'ROOM' ? formRoomId : null;
                  const revertedToInitialScheduleAndScope =
                    editingClosure !== null &&
                    nextRoomId === (editingClosure.roomId ?? null) &&
                    formStartTime === formatInputFromIso(editingClosure.startTime) &&
                    formEndTime === formatInputFromIso(editingClosure.endTime);
                  setFormScope(nextScope);
                  setFieldErrors((prev) => ({
                    ...prev,
                    ...(nextScope === 'FACILITY' ? { roomId: undefined } : {}),
                    ...(revertedToInitialScheduleAndScope
                      ? { startTime: undefined, endTime: undefined }
                      : {}),
                  }));
                  setFormError(null);
                }}
                data-testid="closure-scope-select"
              >
                <option value="FACILITY">Toàn bộ cơ sở (tất cả các phòng)</option>
                <option value="ROOM">Theo từng phòng cụ thể</option>
              </NativeSelect>
            </Field>

            {formScope === 'ROOM' && (
              <Field
                id="closure-room-id"
                label="Chọn phòng"
                error={fieldErrors.roomId}
                errorTestId="closure-room-id-error"
              >
                <NativeSelect
                  id="closure-room-id"
                  value={formRoomId}
                  onChange={(e) => {
                    const nextRoomId = e.target.value;
                    const revertedToInitialScheduleAndScope =
                      editingClosure !== null &&
                      (nextRoomId || null) === (editingClosure.roomId ?? null) &&
                      formStartTime === formatInputFromIso(editingClosure.startTime) &&
                      formEndTime === formatInputFromIso(editingClosure.endTime);
                    setFormRoomId(nextRoomId);
                    setFieldErrors((prev) => ({
                      ...prev,
                      roomId: undefined,
                      ...(revertedToInitialScheduleAndScope
                        ? { startTime: undefined, endTime: undefined }
                        : {}),
                    }));
                    setFormError(null);
                  }}
                  data-testid="closure-room-select"
                >
                  <option value="">-- Chọn phòng --</option>
                  {editingClosure?.room && !rooms.some((r) => r.id === editingClosure.room!.id) && (
                    <option value={editingClosure.room.id}>{editingClosure.room.name}</option>
                  )}
                  {rooms.map((r) => (
                    <option
                      key={r.id}
                      value={r.id}
                      disabled={r.status === 'ARCHIVED' && editingClosure?.roomId !== r.id}
                    >
                      {r.name}
                      {r.status === 'ARCHIVED' ? ' (Ngừng kinh doanh)' : ''}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                id="closure-start-time"
                label="Thời gian bắt đầu"
                error={fieldErrors.startTime}
                errorTestId="closure-start-time-error"
              >
                <Input
                  id="closure-start-time"
                  type="datetime-local"
                  step={CLOSURE_SLOT_ALIGNED_STEP_SECONDS}
                  min={CLOSURE_DATETIME_MIN}
                  className="tabular-nums"
                  value={formStartTime}
                  onChange={(e) => {
                    setFormStartTime(e.target.value);
                    setFieldErrors((prev) => ({
                      ...prev,
                      startTime: undefined,
                      ...(prev.endTime === CLOSURE_RANGE_ORDER_ERROR ? { endTime: undefined } : {}),
                    }));
                    setFormError(null);
                  }}
                  data-testid="closure-start-time"
                />
              </Field>

              <Field
                id="closure-end-time"
                label="Thời gian kết thúc"
                error={fieldErrors.endTime}
                errorTestId="closure-end-time-error"
              >
                <Input
                  id="closure-end-time"
                  type="datetime-local"
                  step={CLOSURE_SLOT_ALIGNED_STEP_SECONDS}
                  min={CLOSURE_DATETIME_MIN}
                  className="tabular-nums"
                  value={formEndTime}
                  onChange={(e) => {
                    setFormEndTime(e.target.value);
                    setFieldErrors((prev) => ({ ...prev, endTime: undefined }));
                    setFormError(null);
                  }}
                  data-testid="closure-end-time"
                />
              </Field>
            </div>

            <Field
              id="closure-reason"
              label="Lý do đóng cửa"
              hint="Ví dụ: Nghỉ Tết Dương lịch, Sửa chữa hệ thống điện..."
              error={fieldErrors.reason}
              errorTestId="closure-reason-error"
            >
              <Textarea
                id="closure-reason"
                rows={3}
                maxLength={500}
                value={formReason}
                onChange={(e) => {
                  setFormReason(e.target.value);
                  setFieldErrors((prev) => ({ ...prev, reason: undefined }));
                  setFormError(null);
                }}
                placeholder="Nhập lý do đóng cửa..."
                data-testid="closure-reason"
              />
            </Field>

            {formError && (
              <div
                className="flex items-center gap-2 rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
                data-testid="closure-form-error"
              >
                <CircleAlert aria-hidden="true" className="size-4 shrink-0" />
                <span>{formError}</span>
              </div>
            )}

            <DialogFooter className="gap-2 sm:gap-0">
              <Button
                type="button"
                variant="outline"
                onClick={() => setIsFormOpen(false)}
                disabled={isSaving}
              >
                Hủy bỏ
              </Button>
              <Button type="submit" disabled={isSaving} data-testid="btn-submit-closure">
                {isSaving && <Loader2 aria-hidden="true" className="size-4 animate-spin" />}
                {editingClosure ? 'Lưu thay đổi' : 'Tạo khung đóng cửa'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Modal Cảnh báo Xung đột với Booking hiện tại */}
      <AlertDialog
        open={!!conflictData}
        onOpenChange={(open) => {
          if (!open) {
            setConflictData(null);
            setPendingSubmission(null);
          }
        }}
      >
        <AlertDialogContent className="max-w-xl">
          <AlertDialogHeader>
            <div className="flex items-center gap-2 text-status-warning">
              <CircleAlert aria-hidden="true" className="size-5" />
              <AlertDialogTitle>Cảnh báo xung đột đặt phòng</AlertDialogTitle>
            </div>
            <AlertDialogDescription className="text-left text-sm text-muted-foreground">
              Khung đóng cửa này trùng với{' '}
              <strong className="text-foreground">{conflictData?.count}</strong> lượt đặt phòng đã
              xác nhận. Việc lưu khung đóng cửa sẽ{' '}
              <strong className="text-destructive">KHÔNG tự động hủy</strong> các booking này. Vui
              lòng liên hệ khách hàng hoặc xử lý dời lịch/hủy thủ công nếu cần.
            </AlertDialogDescription>
          </AlertDialogHeader>

          {conflictData && conflictData.bookings.length > 0 && (
            <div className="max-h-60 overflow-y-auto rounded-md border text-xs">
              <table className="w-full text-left" data-testid="conflicting-bookings-table">
                <thead className="sticky top-0 border-b bg-muted px-3 py-2 font-semibold">
                  <tr>
                    <th scope="col" className="px-3 py-2">
                      Mã booking
                    </th>
                    <th scope="col" className="px-3 py-2">
                      Phòng
                    </th>
                    <th scope="col" className="px-3 py-2">
                      Thời gian
                    </th>
                    <th scope="col" className="px-3 py-2">
                      Khách hàng
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {conflictData.bookings.map((b) => (
                    <tr key={b.bookingCode}>
                      <td className="px-3 py-2 font-mono font-medium">{b.bookingCode}</td>
                      <td className="px-3 py-2">{b.roomName || b.roomId}</td>
                      <td className="px-3 py-2 tabular-nums">
                        {formatDisplayTime(b.startTime)} - {formatVnTime(new Date(b.endTime))}
                      </td>
                      <td className="px-3 py-2 text-muted-foreground">
                        {b.guestName || b.userEmail || 'Khách'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <AlertDialogFooter className="gap-2 sm:gap-0">
            <AlertDialogCancel disabled={isConfirmingConflict}>Hủy bỏ</AlertDialogCancel>
            <Button
              type="button"
              variant="destructive"
              onClick={() => void handleConfirmConflict()}
              disabled={isConfirmingConflict}
              data-testid="btn-confirm-conflict-closure"
            >
              {isConfirmingConflict && (
                <Loader2 aria-hidden="true" className="size-4 animate-spin" />
              )}
              {pendingSubmission?.mode === 'edit'
                ? 'Tôi hiểu và tiếp tục lưu'
                : 'Tôi hiểu và tiếp tục tạo'}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Modal Xác nhận xóa */}
      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Xác nhận xóa khung đóng cửa</AlertDialogTitle>
            <AlertDialogDescription>
              Bạn có chắc chắn muốn xóa khung đóng cửa này?
              {deleteTarget && (
                <span className="mt-2 block rounded bg-muted p-2 font-mono text-xs text-foreground">
                  Phạm vi:{' '}
                  {deleteTarget.room?.name ? `Phòng ${deleteTarget.room.name}` : 'Toàn cơ sở'}
                  <br />
                  Thời gian: {formatDisplayTime(deleteTarget.startTime)} -{' '}
                  {formatDisplayTime(deleteTarget.endTime)}
                  <br />
                  Lý do: {deleteTarget.reason}
                </span>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isDeleting}>Hủy</AlertDialogCancel>
            <Button
              type="button"
              variant="destructive"
              onClick={() => void handleDeleteConfirm()}
              disabled={isDeleting}
              data-testid="btn-confirm-delete-closure"
            >
              {isDeleting && <Loader2 aria-hidden="true" className="size-4 animate-spin" />}
              Xác nhận xóa
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};
