import React, { useEffect, useState, useRef, useCallback } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { usePageTitle } from '../hooks/usePageTitle';
import { useToast } from '../hooks/useToast';
import { bookingApi } from '../services/booking.api';
import { BookingResult, BookingSeriesDetail, SeriesSkippedBooking } from '../types/booking';
import { isAbortError, readBlobErrorMessage, saveBlob } from '../utils/blob';
import { findFirstEligibleSeriesRescheduleAnchor } from '../utils/bookingSeries';
import { formatCurrency } from '../utils/format';
import { getCancellationActorLabel, getPaymentMethodLabel } from '../utils/status';
import { ArrowLeft, LoaderCircle, RotateCw, SearchX } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { EmptyState, ErrorState } from '../components/common/EmptyState';
import { Notice } from '../components/booking/Notice';
import { RescheduleBookingDialog } from '../components/booking/RescheduleBookingDialog';
import { CopyCodeButton } from '../components/booking/CopyCodeButton';
import { DetailList, DetailRow } from '../components/booking/DetailList';
import { BookingTimeRange } from '../components/booking/BookingTimeRange';
import { formatVietnamDateTime } from '../components/booking/formatBookingTime';
import { StatusBadge } from '../components/common/StatusBadge';
import { PaymentInstructions } from '../components/booking/PaymentInstructions';
import { AddToCalendarMenu } from '../components/booking/AddToCalendarMenu';
import { BookingSeriesCard } from '../components/booking/BookingSeriesCard';
import { TerminalCursor } from '@/components/motion/ScrollReveal';

const UUID_REGEX = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

interface BookingDetailState {
  sessionUserId: string | undefined;
  bookingId: string | undefined;
  booking: BookingResult | null;
  isLoading: boolean;
  isNotFound: boolean;
  errorMessage: string | null;
  isCancelling: boolean;
  showCancelConfirm: boolean;
  cancelFeedback: {
    type: 'success' | 'error';
    message: string;
    code?: string;
  } | null;
}

export const BookingDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const { principal } = useAuth();
  const { showToast } = useToast();

  const [isRescheduleOpen, setIsRescheduleOpen] = useState(false);
  const [rescheduleInitialScope, setRescheduleInitialScope] = useState<'single' | 'series'>(
    'single',
  );
  const [seriesDetail, setSeriesDetail] = useState<BookingSeriesDetail | null>(null);
  const [isSeriesDownloading, setIsSeriesDownloading] = useState(false);
  const [showCancelSeriesConfirm, setShowCancelSeriesConfirm] = useState(false);
  const [isCancellingSeries, setIsCancellingSeries] = useState(false);
  const [seriesActionFeedback, setSeriesActionFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
    skippedBookings?: SeriesSkippedBooking[];
  } | null>(null);
  const seriesAbortRef = useRef<AbortController | null>(null);
  const seriesIcsAbortRef = useRef<AbortController | null>(null);
  const seriesCancelAbortRef = useRef<AbortController | null>(null);
  const isCancellingSeriesRef = useRef<boolean>(false);
  const [state, setState] = useState<BookingDetailState>(() => ({
    sessionUserId: principal?.id,
    bookingId: id,
    booking: null,
    isLoading: true,
    isNotFound: false,
    errorMessage: null,
    isCancelling: false,
    showCancelConfirm: false,
    cancelFeedback: null,
  }));

  // Synchronously reset state if session or target ID changes during render before painting DOM
  if (state.sessionUserId !== principal?.id || state.bookingId !== id) {
    setState({
      sessionUserId: principal?.id,
      bookingId: id,
      booking: null,
      isLoading: true,
      isNotFound: false,
      errorMessage: null,
      isCancelling: false,
      showCancelConfirm: false,
      cancelFeedback: null,
    });
  }

  const isCurrentSession = state.sessionUserId === principal?.id;
  const isCurrentId = isCurrentSession && state.bookingId === id;

  const effectiveBooking = isCurrentId ? state.booking : null;
  const effectiveIsLoading = !isCurrentId || state.isLoading;
  const effectiveIsNotFound = isCurrentId && state.isNotFound;
  const effectiveErrorMessage = isCurrentId ? state.errorMessage : null;

  usePageTitle(
    !effectiveIsLoading && !effectiveIsNotFound && !effectiveErrorMessage && effectiveBooking
      ? `Chi tiết đặt phòng ${effectiveBooking.bookingCode}`
      : 'Chi tiết đặt phòng',
  );

  // Stale request guards
  const requestIdRef = useRef<number>(0);
  const abortControllerRef = useRef<AbortController | null>(null);
  const cancelAbortControllerRef = useRef<AbortController | null>(null);
  const activeSessionUserRef = useRef<string | undefined>(principal?.id);
  activeSessionUserRef.current = principal?.id;
  const activeBookingIdRef = useRef<string | undefined>(id);
  activeBookingIdRef.current = id;

  const fetchDetail = useCallback(() => {
    const currentRequestId = ++requestIdRef.current;
    const requestingUser = principal?.id;
    const targetId = id;

    if (!targetId || !UUID_REGEX.test(targetId)) {
      setState({
        sessionUserId: requestingUser,
        bookingId: targetId,
        booking: null,
        isLoading: false,
        isNotFound: true,
        errorMessage: null,
        isCancelling: false,
        showCancelConfirm: false,
        cancelFeedback: null,
      });
      return;
    }

    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setState((prev) => ({
      ...prev,
      sessionUserId: requestingUser,
      bookingId: targetId,
      isLoading: true,
      isNotFound: false,
      errorMessage: null,
      cancelFeedback: null,
    }));

    bookingApi
      .getBookingById(targetId, controller.signal)
      .then((res) => {
        if (
          controller.signal.aborted ||
          requestIdRef.current !== currentRequestId ||
          activeSessionUserRef.current !== requestingUser
        ) {
          return;
        }

        setState((prev) => ({
          ...prev,
          sessionUserId: requestingUser,
          bookingId: targetId,
          booking: res.data,
          isLoading: false,
          isNotFound: false,
          errorMessage: null,
          isCancelling: false,
          showCancelConfirm: false,
          cancelFeedback: null,
        }));
      })
      .catch((err) => {
        if (
          controller.signal.aborted ||
          err.name === 'CanceledError' ||
          err.code === 'ERR_CANCELED' ||
          requestIdRef.current !== currentRequestId ||
          activeSessionUserRef.current !== requestingUser
        ) {
          return;
        }

        const statusCode = err.response?.status;
        const errorCode = err.response?.data?.code;

        setState((prev) => ({
          ...prev,
          sessionUserId: requestingUser,
          bookingId: targetId,
          booking: null,
          isLoading: false,
          isNotFound: statusCode === 404 || errorCode === 'BOOKING_NOT_FOUND',
          errorMessage:
            statusCode === 404 || errorCode === 'BOOKING_NOT_FOUND'
              ? null
              : err.response?.data?.message || err.message || 'Không thể tải chi tiết đặt phòng',
          isCancelling: false,
          showCancelConfirm: false,
          cancelFeedback: null,
        }));
      });
  }, [id, principal?.id]);

  const effectiveSeriesId = effectiveBooking?.seriesId ?? null;

  const fetchSeriesDetail = useCallback(() => {
    if (!effectiveSeriesId || typeof bookingApi.getBookingSeriesById !== 'function') {
      setSeriesDetail(null);
      return;
    }
    seriesAbortRef.current?.abort();
    const controller = new AbortController();
    seriesAbortRef.current = controller;
    const requestingUser = principal?.id;
    const targetBookingId = id;

    bookingApi
      .getBookingSeriesById(effectiveSeriesId, controller.signal)
      .then((res) => {
        if (
          controller.signal.aborted ||
          seriesAbortRef.current !== controller ||
          activeSessionUserRef.current !== requestingUser ||
          activeBookingIdRef.current !== targetBookingId
        ) {
          return;
        }
        if (res.success) {
          setSeriesDetail(res.data);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted && seriesAbortRef.current === controller) {
          setSeriesDetail(null);
        }
      });
  }, [effectiveSeriesId, principal?.id, id]);

  const handleCancelBooking = useCallback(async () => {
    if (!id || !effectiveBooking || effectiveBooking.status !== 'CONFIRMED' || state.isCancelling) {
      return;
    }

    const requestingUser = principal?.id;
    const targetId = id;

    if (cancelAbortControllerRef.current) {
      cancelAbortControllerRef.current.abort();
    }
    const controller = new AbortController();
    cancelAbortControllerRef.current = controller;

    setState((prev) => ({
      ...prev,
      isCancelling: true,
      cancelFeedback: null,
    }));

    try {
      const res = await bookingApi.cancelBooking(targetId, controller.signal);

      if (
        controller.signal.aborted ||
        activeSessionUserRef.current !== requestingUser ||
        id !== targetId
      ) {
        return;
      }

      showToast(res.message || 'Hủy đặt phòng thành công', 'success');
      setState((prev) => ({
        ...prev,
        booking: res.data,
        isCancelling: false,
        showCancelConfirm: false,
        cancelFeedback: {
          type: 'success',
          message: res.message || 'Hủy đặt phòng thành công',
        },
      }));
      if (effectiveSeriesId) {
        fetchSeriesDetail();
      }
    } catch (err: any) {
      if (
        controller.signal.aborted ||
        err.name === 'CanceledError' ||
        err.code === 'ERR_CANCELED' ||
        activeSessionUserRef.current !== requestingUser ||
        id !== targetId
      ) {
        return;
      }

      const statusCode = err.response?.status;
      const errorCode = err.response?.data?.code;
      const errorMsg = err.response?.data?.message || err.message || 'Không thể hủy đặt phòng';

      if (statusCode === 404 || errorCode === 'BOOKING_NOT_FOUND') {
        showToast(errorMsg, 'error');
        setState((prev) => ({
          ...prev,
          booking: null,
          isLoading: false,
          isNotFound: true,
          isCancelling: false,
          showCancelConfirm: false,
          cancelFeedback: null,
        }));
        return;
      }

      showToast(errorMsg, 'error');
      setState((prev) => ({
        ...prev,
        isCancelling: false,
        cancelFeedback: {
          type: 'error',
          message: errorMsg,
          code: errorCode,
        },
      }));
    }
  }, [
    id,
    effectiveBooking,
    effectiveSeriesId,
    fetchSeriesDetail,
    state.isCancelling,
    principal?.id,
    showToast,
  ]);

  useEffect(() => {
    fetchDetail();
    return () => {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
      if (cancelAbortControllerRef.current) {
        cancelAbortControllerRef.current.abort();
      }
      seriesAbortRef.current?.abort();
      seriesIcsAbortRef.current?.abort();
      seriesCancelAbortRef.current?.abort();
    };
  }, [fetchDetail]);

  useEffect(() => {
    setSeriesDetail(null);
    setSeriesActionFeedback(null);
    if (effectiveSeriesId) {
      fetchSeriesDetail();
    }
  }, [effectiveSeriesId, fetchSeriesDetail]);

  const handleDownloadSeriesIcs = useCallback(async () => {
    if (!effectiveSeriesId || isSeriesDownloading) return;
    seriesIcsAbortRef.current?.abort();
    const controller = new AbortController();
    seriesIcsAbortRef.current = controller;
    setIsSeriesDownloading(true);
    try {
      const blob = await bookingApi.downloadBookingSeriesIcs(effectiveSeriesId, controller.signal);
      if (controller.signal.aborted) return;
      saveBlob(blob, `series-${effectiveSeriesId.slice(0, 8)}.ics`);
    } catch (err) {
      if (controller.signal.aborted || isAbortError(err)) return;
      showToast(
        await readBlobErrorMessage(err, 'Không thể tải lịch chuỗi (.ics). Vui lòng thử lại.'),
        'error',
      );
    } finally {
      if (seriesIcsAbortRef.current === controller) {
        seriesIcsAbortRef.current = null;
        setIsSeriesDownloading(false);
      }
    }
  }, [effectiveSeriesId, isSeriesDownloading, showToast]);

  const handleCancelSeries = useCallback(async () => {
    if (!effectiveSeriesId || isCancellingSeriesRef.current || isCancellingSeries) return;
    isCancellingSeriesRef.current = true;
    const controller = new AbortController();
    seriesCancelAbortRef.current = controller;
    const requestingUser = principal?.id;
    const targetId = id;

    setIsCancellingSeries(true);
    setSeriesActionFeedback(null);
    try {
      const res = await bookingApi.cancelBookingSeries(effectiveSeriesId, controller.signal);
      if (
        controller.signal.aborted ||
        activeSessionUserRef.current !== requestingUser ||
        activeBookingIdRef.current !== targetId
      ) {
        return;
      }
      setSeriesDetail(res.data.series);
      const updatedCurrent = res.data.series.bookings.find((b) => b.id === targetId);
      if (updatedCurrent) {
        setState((prev) => ({ ...prev, booking: updatedCurrent }));
      }
      setShowCancelSeriesConfirm(false);
      const msg = `Đã hủy ${res.data.cancelledBookings.length} buổi còn lại trong chuỗi.`;
      showToast(msg, 'success');
      setSeriesActionFeedback({
        type: 'success',
        message: msg,
        skippedBookings: res.data.skippedBookings,
      });
    } catch (err: any) {
      if (controller.signal.aborted || isAbortError(err)) return;
      const errorMsg =
        err?.response?.data?.message ||
        err?.message ||
        'Không thể hủy các buổi còn lại trong chuỗi.';
      showToast(errorMsg, 'error');
      setSeriesActionFeedback({
        type: 'error',
        message: errorMsg,
      });
    } finally {
      isCancellingSeriesRef.current = false;
      if (seriesCancelAbortRef.current === controller) {
        seriesCancelAbortRef.current = null;
        setIsCancellingSeries(false);
      }
    }
  }, [effectiveSeriesId, isCancellingSeries, principal?.id, id, showToast]);

  const cancellationActorLabel =
    effectiveBooking?.status === 'CANCELLED'
      ? getCancellationActorLabel(effectiveBooking.cancelledBy, effectiveBooking.cancellationReason)
      : null;

  const isCancelDialogOpen = Boolean(
    state.showCancelConfirm && effectiveBooking && effectiveBooking.status === 'CONFIRMED',
  );

  // Display-only hint derived from the ≥ 1 h self-cancel rule; the server decides.
  const startMs = effectiveBooking ? new Date(effectiveBooking.startTime).getTime() : NaN;
  const isWithin1Hour = Number.isFinite(startMs) && Date.now() >= startMs - 60 * 60 * 1000;
  const cancelDeadline = Number.isFinite(startMs)
    ? formatVietnamDateTime(new Date(startMs - 60 * 60 * 1000).toISOString())
    : null;
  const seriesRescheduleAnchor =
    rescheduleInitialScope === 'series' && seriesDetail
      ? findFirstEligibleSeriesRescheduleAnchor(seriesDetail.bookings, 'customer')
      : null;

  const handleCancelDialogOpenChange = (open: boolean) => {
    // Keep the dialog open while the cancel request is in flight.
    if (!open && state.isCancelling) return;
    setState((prev) => ({ ...prev, showCancelConfirm: open }));
  };

  const renderCancelFeedback = () => {
    if (!state.cancelFeedback) return null;
    const isError = state.cancelFeedback.type === 'error';
    return (
      <Notice
        tone={isError ? 'error' : 'success'}
        role={isError ? 'alert' : 'status'}
        data-testid={`cancel-${state.cancelFeedback.type}-banner`}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span>{state.cancelFeedback.message}</span>
          {state.cancelFeedback.code === 'BOOKING_STATE_CONFLICT' && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={fetchDetail}
              data-testid="cancel-conflict-refresh-btn"
            >
              <RotateCw aria-hidden="true" />
              Tải lại dữ liệu
            </Button>
          )}
        </div>
      </Notice>
    );
  };

  return (
    <div className="container-page py-10 md:py-14">
      <div className="mx-auto grid max-w-3xl gap-8">
        <Link
          to="/bookings"
          className="inline-flex min-h-11 items-center gap-1.5 justify-self-start rounded-sm text-sm text-muted-foreground underline-offset-4 transition-colors duration-150 hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <ArrowLeft aria-hidden="true" className="size-4" /> Quay lại lịch sử đặt phòng
        </Link>

        {/* Loading State */}
        {effectiveIsLoading && (
          <div
            className="grid gap-4"
            role="status"
            aria-busy="true"
            aria-label="Đang tải chi tiết đặt phòng"
          >
            <Skeleton className="h-3 w-28" />
            <Skeleton className="h-10 w-2/3" />
            <Skeleton className="mt-4 h-7 w-1/2" />
            <Skeleton className="h-4 w-3/5" />
            <Skeleton className="mt-4 h-32 w-full rounded-xl" />
          </div>
        )}

        {/* Not Found / IDOR State */}
        {!effectiveIsLoading && effectiveIsNotFound && (
          <EmptyState
            role="alert"
            data-testid="booking-not-found-state"
            icon={SearchX}
            title="Không tìm thấy thông tin đặt phòng"
            titleAs="h1"
            description="Đơn đặt phòng này không tồn tại hoặc bạn không có quyền truy cập vào thông tin này."
            action={
              <div className="flex flex-wrap gap-2">
                <Button asChild size="sm">
                  <Link to="/bookings">
                    <ArrowLeft aria-hidden="true" />
                    Về lịch sử đặt phòng
                  </Link>
                </Button>
                <Button asChild variant="outline" size="sm">
                  <Link to="/rooms">Danh sách phòng</Link>
                </Button>
              </div>
            }
          />
        )}

        {/* Error / Network Failure State */}
        {!effectiveIsLoading && !effectiveIsNotFound && effectiveErrorMessage && (
          <ErrorState
            title="Lỗi kết nối máy chủ"
            titleAs="h1"
            description={effectiveErrorMessage}
            onRetry={fetchDetail}
          />
        )}

        {/* Success State */}
        {!effectiveIsLoading &&
          !effectiveIsNotFound &&
          !effectiveErrorMessage &&
          effectiveBooking && (
            <article className="grid gap-8 animate-rise" data-testid="booking-detail-card">
              <header className="grid gap-5">
                <div className="terminal-card flex flex-wrap items-end justify-between gap-4 p-6 sm:p-7">
                  <div className="grid min-w-0 gap-2">
                    <p className="font-mono text-[0.71875rem] tracking-[0.04em] text-glass-bloom uppercase">
                      MÃ ĐẶT PHÒNG · CHI TIẾT
                    </p>
                    <div className="flex items-center gap-2.5">
                      <h1 className="font-mono text-[clamp(1.5rem,1.1rem+1.6vw,2.25rem)] leading-[1.15] font-normal tracking-[0.04em] break-all text-white tabular-nums">
                        <span className="sr-only">Chi tiết đặt phòng </span>
                        <strong className="font-normal" data-testid="detail-booking-code">
                          {effectiveBooking.bookingCode}
                        </strong>
                      </h1>
                      <TerminalCursor className="bg-glass-bloom" />
                    </div>
                  </div>
                  <CopyCodeButton code={effectiveBooking.bookingCode} tone="terminal" />
                </div>

                <div className="bento-card grid gap-6 p-6 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
                  <div className="grid min-w-0 gap-2">
                    <p className="eyebrow">Phòng làm việc</p>
                    <h2
                      className="text-h2 font-normal wrap-anywhere"
                      data-testid="booking-room-value"
                    >
                      {effectiveBooking.room.name}
                    </h2>
                    <p className="text-[0.9375rem]" data-testid="booking-time-value">
                      <BookingTimeRange
                        startTime={effectiveBooking.startTime}
                        endTime={effectiveBooking.endTime}
                        showWeekday
                      />{' '}
                      <span className="text-xs text-muted-foreground">(Giờ Việt Nam)</span>
                    </p>
                  </div>
                  <div className="grid gap-2 sm:justify-items-end">
                    <p className="eyebrow">Tổng tiền</p>
                    <strong
                      className="font-mono text-h2 leading-none font-normal tabular-nums"
                      data-testid="booking-total-value"
                    >
                      {formatCurrency(effectiveBooking.totalAmount)}
                    </strong>
                    <StatusBadge
                      kind="booking"
                      status={effectiveBooking.status}
                      className="mt-1"
                      data-testid="booking-status-badge"
                    />
                  </div>
                </div>
              </header>

              {!isCancelDialogOpen && renderCancelFeedback()}

              {effectiveBooking.status === 'CONFIRMED' && effectiveBooking.roomUnavailable && (
                <Notice tone="warning" role="status" data-testid="room-unavailable-banner">
                  <div className="grid gap-1">
                    <p className="font-semibold">
                      {effectiveBooking.roomUnavailableCause === 'CLOSURE'
                        ? 'Khung giờ bạn đặt bị ảnh hưởng bởi lịch đóng cửa.'
                        : effectiveBooking.roomUnavailableCause === 'ROOM_ARCHIVED'
                          ? 'Phòng bạn đặt đã ngừng kinh doanh.'
                          : 'Phòng bạn đặt hiện đang ở trạng thái bảo trì.'}
                    </p>
                    {effectiveBooking.roomUnavailableReason && (
                      <p className="text-sm wrap-anywhere">
                        Lý do: <strong>{effectiveBooking.roomUnavailableReason}</strong>
                      </p>
                    )}
                    <p className="text-sm">
                      Đơn đặt phòng của bạn <strong>vẫn được giữ</strong> (không bị tự động hủy).{' '}
                      {effectiveBooking.paymentStatus === 'UNPAID' && !isWithin1Hour
                        ? 'Bạn có thể nhấn "Đổi lịch đặt phòng" bên dưới để chuyển sang phòng hoặc khung giờ khác còn trống, hoặc tự hủy nếu cần.'
                        : 'Đơn đã thanh toán hoặc sát giờ bắt đầu nên không thể tự đổi trực tuyến; vui lòng liên hệ quầy lễ tân để được hỗ trợ chuyển phòng tương đương hoặc hoàn tiền.'}
                    </p>
                  </div>
                </Notice>
              )}

              {effectiveBooking.status === 'CANCELLED' && (
                <Notice tone="error" data-testid="cancellation-info-banner" role="status">
                  <span>
                    <strong>{cancellationActorLabel ?? 'Đơn đặt phòng này đã bị hủy'}</strong>
                    {effectiveBooking.cancelledAt ? (
                      <>
                        {' '}
                        lúc{' '}
                        <span className="tabular-nums">
                          {formatVietnamDateTime(effectiveBooking.cancelledAt)}
                        </span>
                      </>
                    ) : null}
                    {effectiveBooking.cancellationReason ? (
                      <>
                        {' '}
                        – Lý do:{' '}
                        <span className="wrap-anywhere">{effectiveBooking.cancellationReason}</span>
                      </>
                    ) : null}
                  </span>
                </Notice>
              )}

              <section aria-labelledby="payment-heading" className="grid gap-4">
                <h2 id="payment-heading" className="text-h3 font-normal">
                  Thanh toán và ghi chú
                </h2>
                <DetailList>
                  <DetailRow label="Trạng thái thanh toán">
                    <StatusBadge
                      kind="payment"
                      status={effectiveBooking.paymentStatus}
                      data-testid="payment-status-badge"
                    />
                  </DetailRow>
                  <DetailRow label="Phương thức thanh toán">
                    <span data-testid="payment-method-value">
                      {getPaymentMethodLabel(effectiveBooking.paymentMethod)}
                    </span>
                  </DetailRow>
                  {effectiveBooking.paymentStatus === 'PAID' && effectiveBooking.paidAt && (
                    <DetailRow label="Thời điểm thanh toán">
                      <span className="tabular-nums" data-testid="payment-paid-at-value">
                        {formatVietnamDateTime(effectiveBooking.paidAt)}
                      </span>
                    </DetailRow>
                  )}
                  {effectiveBooking.refundedAmount &&
                    Number(effectiveBooking.refundedAmount) > 0 && (
                      <DetailRow label="Số tiền đã hoàn">
                        <span
                          className="font-semibold text-status-warning tabular-nums"
                          data-testid="refunded-amount-value"
                        >
                          {formatCurrency(effectiveBooking.refundedAmount)}
                        </span>
                      </DetailRow>
                    )}
                  <DetailRow label="Ghi chú" valueClassName="font-normal">
                    <span className="whitespace-pre-line" data-testid="booking-note-value">
                      {effectiveBooking.note && effectiveBooking.note.trim() !== ''
                        ? effectiveBooking.note
                        : 'Không có'}
                    </span>
                  </DetailRow>
                </DetailList>
                <PaymentInstructions booking={effectiveBooking} />
              </section>

              {effectiveBooking.status === 'CONFIRMED' && (
                <section
                  className="bento-card grid gap-4 p-5 sm:p-6"
                  aria-labelledby="cancellation-heading"
                  data-testid="cancellation-section"
                >
                  <h2 id="cancellation-heading" className="text-h3 font-normal">
                    Quản lý đặt phòng
                  </h2>
                  <Notice tone="info">
                    <strong className="font-semibold">Chính sách hủy đặt phòng:</strong> Quý khách
                    chỉ có thể tự hủy đơn đặt phòng trước thời gian bắt đầu ít nhất 1 giờ. Sau khi
                    hủy thành công, khung giờ sẽ được giải phóng.
                  </Notice>
                  {cancelDeadline && (
                    <p className="text-sm text-muted-foreground">
                      Hạn tự hủy:{' '}
                      <strong className="font-semibold text-foreground tabular-nums">
                        {cancelDeadline}
                      </strong>{' '}
                      (giờ Việt Nam). Sau thời điểm này, đơn không thể tự hủy trên hệ thống.
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-3">
                    <AddToCalendarMenu booking={effectiveBooking} />

                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        setRescheduleInitialScope('single');
                        setIsRescheduleOpen(true);
                      }}
                      disabled={isWithin1Hour || effectiveBooking.paymentStatus === 'PAID'}
                      data-testid="reschedule-booking-init-btn"
                    >
                      Đổi lịch đặt phòng
                    </Button>

                    <Button
                      type="button"
                      variant="outline"
                      className="border-destructive/50 text-destructive hover:border-destructive"
                      onClick={() =>
                        setState((prev) => ({
                          ...prev,
                          showCancelConfirm: true,
                          cancelFeedback: null,
                        }))
                      }
                      data-testid="cancel-booking-init-btn"
                    >
                      Hủy đặt phòng
                    </Button>
                  </div>

                  {effectiveBooking.paymentStatus === 'PAID' && (
                    <p className="text-xs text-muted-foreground" data-testid="reschedule-paid-note">
                      * Đơn đặt phòng đã thanh toán không thể tự đổi lịch trực tuyến. Vui lòng liên
                      hệ quầy lễ tân để được hỗ trợ.
                    </p>
                  )}

                  <AlertDialog
                    open={isCancelDialogOpen}
                    onOpenChange={handleCancelDialogOpenChange}
                  >
                    <AlertDialogContent data-testid="cancellation-confirm-box">
                      <AlertDialogHeader>
                        <AlertDialogTitle>
                          Bạn có chắc chắn muốn hủy đơn đặt phòng này không?
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                          Thao tác hủy không thể hoàn tác. Khung giờ này sẽ được giải phóng cho
                          người dùng khác.
                        </AlertDialogDescription>
                      </AlertDialogHeader>

                      <p className="text-sm wrap-anywhere text-muted-foreground">
                        Đơn{' '}
                        <strong className="font-semibold text-foreground tabular-nums">
                          {effectiveBooking.bookingCode}
                        </strong>{' '}
                        · {effectiveBooking.room.name}
                      </p>

                      {effectiveBooking.paymentStatus === 'PAID' && (
                        <Notice tone="warning" data-testid="paid-cancel-warning">
                          <strong>Lưu ý hoàn tiền:</strong> Đơn đặt phòng này đã được thanh toán.
                          Sau khi hủy, tiền sẽ được hoàn trả theo chính sách hoàn tiền của Co-Space.
                          Vui lòng liên hệ ban quản lý để được hỗ trợ nhận lại tiền hoàn.
                        </Notice>
                      )}

                      {isCancelDialogOpen && renderCancelFeedback()}

                      <AlertDialogFooter>
                        <AlertDialogCancel
                          variant="ghost"
                          disabled={state.isCancelling}
                          data-testid="abort-cancel-btn"
                        >
                          Đóng
                        </AlertDialogCancel>
                        <AlertDialogAction
                          variant="destructive"
                          disabled={state.isCancelling}
                          aria-busy={state.isCancelling || undefined}
                          onClick={(e) => {
                            // Stay open until the request settles; errors render inside the dialog.
                            e.preventDefault();
                            handleCancelBooking();
                          }}
                          data-testid="confirm-cancel-btn"
                        >
                          {state.isCancelling && (
                            <LoaderCircle aria-hidden="true" className="animate-spin" />
                          )}
                          {state.isCancelling ? 'Đang hủy...' : 'Xác nhận hủy'}
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </section>
              )}

              <RescheduleBookingDialog
                isOpen={isRescheduleOpen}
                onOpenChange={setIsRescheduleOpen}
                booking={seriesRescheduleAnchor ?? effectiveBooking}
                seriesId={effectiveSeriesId}
                initialScope={rescheduleInitialScope}
                allowSingleScope={
                  rescheduleInitialScope !== 'series' ||
                  seriesRescheduleAnchor === null ||
                  seriesRescheduleAnchor.id === effectiveBooking.id
                }
                onSuccess={(updatedBooking) => {
                  if (updatedBooking.id === effectiveBooking.id) {
                    setState((prev) => ({
                      ...prev,
                      booking: updatedBooking,
                    }));
                  }
                  if (effectiveSeriesId) fetchSeriesDetail();
                  showToast('Đổi lịch đặt phòng thành công', 'success');
                }}
                onSeriesSuccess={(result) => {
                  setSeriesDetail(result.series);
                  const updatedCurrent = result.series.bookings.find(
                    (b) => b.id === effectiveBooking.id,
                  );
                  if (updatedCurrent) {
                    setState((prev) => ({ ...prev, booking: updatedCurrent }));
                  }
                  const msg = `Đã đổi lịch ${result.rescheduledBookings.length} buổi trong chuỗi.`;
                  showToast(msg, 'success');
                  setSeriesActionFeedback({
                    type: 'success',
                    message: msg,
                    skippedBookings: result.skippedBookings,
                  });
                }}
              />

              {seriesActionFeedback && (
                <Notice
                  tone={seriesActionFeedback.type}
                  role={seriesActionFeedback.type === 'error' ? 'alert' : 'status'}
                  data-testid="series-action-feedback"
                >
                  <div className="grid gap-1">
                    <p>{seriesActionFeedback.message}</p>
                    {seriesActionFeedback.skippedBookings &&
                      seriesActionFeedback.skippedBookings.length > 0 && (
                        <ul className="list-disc pl-4 text-xs" data-testid="series-skipped-list">
                          {seriesActionFeedback.skippedBookings.map((item) => (
                            <li key={item.bookingId}>
                              Buổi {item.seriesIndex ?? '?'} ({item.bookingCode}): {item.reason}
                            </li>
                          ))}
                        </ul>
                      )}
                  </div>
                </Notice>
              )}

              {seriesDetail && (
                <>
                  <BookingSeriesCard
                    mode="customer"
                    series={seriesDetail}
                    currentBookingId={effectiveBooking.id}
                    isDownloadingIcs={isSeriesDownloading}
                    isCancelling={isCancellingSeries}
                    onDownloadIcs={handleDownloadSeriesIcs}
                    onRescheduleSeries={() => {
                      setRescheduleInitialScope('series');
                      setIsRescheduleOpen(true);
                    }}
                    onCancelSeries={() => setShowCancelSeriesConfirm(true)}
                  />

                  <AlertDialog
                    open={showCancelSeriesConfirm}
                    onOpenChange={(open) => {
                      if (!open && isCancellingSeries) return;
                      setShowCancelSeriesConfirm(open);
                    }}
                  >
                    <AlertDialogContent data-testid="cancel-series-confirm-box">
                      <AlertDialogHeader>
                        <AlertDialogTitle>Hủy các buổi còn lại trong chuỗi?</AlertDialogTitle>
                        <AlertDialogDescription>
                          Hệ thống sẽ hủy mọi buổi đang xác nhận còn cách giờ bắt đầu ít nhất 1 giờ.
                          Các buổi đã qua hoặc còn dưới 1 giờ sẽ được giữ nguyên.
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel
                          variant="ghost"
                          disabled={isCancellingSeries}
                          data-testid="abort-cancel-series-btn"
                        >
                          Đóng
                        </AlertDialogCancel>
                        <AlertDialogAction
                          variant="destructive"
                          disabled={isCancellingSeries}
                          onClick={(e) => {
                            e.preventDefault();
                            void handleCancelSeries();
                          }}
                          data-testid="confirm-cancel-series-btn"
                        >
                          {isCancellingSeries && (
                            <LoaderCircle aria-hidden="true" className="animate-spin" />
                          )}
                          {isCancellingSeries ? 'Đang hủy...' : 'Xác nhận hủy chuỗi'}
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </>
              )}

              <nav className="flex flex-wrap gap-2 border-t pt-6" aria-label="Điều hướng đặt phòng">
                <Button asChild variant="outline">
                  <Link to="/bookings" data-testid="detail-back-history-btn">
                    <ArrowLeft aria-hidden="true" />
                    Về lịch sử đặt phòng
                  </Link>
                </Button>
                {effectiveBooking.room?.id && (
                  <Button asChild variant="outline">
                    <Link
                      to={`/rooms/${effectiveBooking.room.id}`}
                      data-testid="detail-view-room-btn"
                    >
                      Xem phòng làm việc
                    </Link>
                  </Button>
                )}
                <Button asChild className="sm:ml-auto">
                  <Link to="/rooms" data-testid="detail-back-home-btn">
                    Về danh sách phòng
                  </Link>
                </Button>
              </nav>
            </article>
          )}
      </div>
    </div>
  );
};
