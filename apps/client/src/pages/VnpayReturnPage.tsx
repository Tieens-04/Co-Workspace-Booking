import React, { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowRight, CheckCircle2, CircleAlert, Clock3, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Notice } from '../components/booking/Notice';
import { DetailList, DetailRow } from '../components/booking/DetailList';
import { StatusBadge } from '../components/common/StatusBadge';
import { usePageTitle } from '../hooks/usePageTitle';
import { bookingApi } from '../services/booking.api';
import type { VerifyVnpayReturnResult } from '../types/booking';
import { getPaymentMethodLabel } from '../utils/status';
import { formatVietnamDateTime } from '../components/booking/formatBookingTime';

const MAX_IPN_POLL_ATTEMPTS = 5;
const IPN_POLL_INTERVAL_MS = 1000;

export const VnpayReturnPage: React.FC = () => {
  usePageTitle('Kết quả thanh toán VNPay');
  const [searchParams] = useSearchParams();

  const returnParams = useMemo(() => {
    const entries: Record<string, string> = {};
    searchParams.forEach((value, key) => {
      entries[key] = value;
    });
    return entries;
  }, [searchParams]);

  const hasRequiredParams = Boolean(returnParams.vnp_TxnRef && returnParams.vnp_SecureHash);
  const [result, setResult] = useState<VerifyVnpayReturnResult | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(
    hasRequiredParams ? null : 'Thiếu thông tin giao dịch phản hồi từ VNPay.',
  );
  const [isLoading, setIsLoading] = useState(hasRequiredParams);
  const [isPolling, setIsPolling] = useState(false);
  const [retryCounter, setRetryCounter] = useState(0);

  useEffect(() => {
    if (!hasRequiredParams) {
      setIsLoading(false);
      return;
    }

    const controller = new AbortController();
    let pollTimer: number | undefined;

    const run = async () => {
      setIsLoading(true);
      setErrorMessage(null);
      try {
        const res = await bookingApi.verifyVnpayReturn(returnParams, controller.signal);
        if (controller.signal.aborted) return;

        let current = res.data;
        setResult(current);
        setIsLoading(false);

        if (current.responseCode === '00' && current.paymentStatus !== 'PAID') {
          setIsPolling(true);
          for (let attempt = 0; attempt < MAX_IPN_POLL_ATTEMPTS; attempt += 1) {
            await new Promise<void>((resolve) => {
              pollTimer = window.setTimeout(resolve, IPN_POLL_INTERVAL_MS);
            });
            if (controller.signal.aborted) return;

            const detail = await bookingApi.getBookingById(current.bookingId, controller.signal);
            if (controller.signal.aborted) return;

            current = {
              ...current,
              bookingStatus: detail.data.status,
              paymentStatus: detail.data.paymentStatus,
              paymentMethod: detail.data.paymentMethod,
              paidAt: detail.data.paidAt ?? current.paidAt,
            };
            setResult(current);
            if (detail.data.paymentStatus === 'PAID') break;
          }
          if (!controller.signal.aborted) setIsPolling(false);
        }
      } catch (err: unknown) {
        if (controller.signal.aborted) return;
        const msg =
          (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
          'Không thể xác thực kết quả thanh toán từ VNPay.';
        setErrorMessage(msg);
        setIsLoading(false);
        setIsPolling(false);
      }
    };

    void run();
    return () => {
      controller.abort();
      if (pollTimer !== undefined) window.clearTimeout(pollTimer);
    };
  }, [hasRequiredParams, returnParams, retryCounter]);

  const isPaid = result?.paymentStatus === 'PAID';
  const isCancelledButPaid = result?.bookingStatus === 'CANCELLED' && isPaid;
  const isUserCancelled = result?.responseCode === '24' && !isPaid;
  const isSuccessPendingIpn = result?.responseCode === '00' && !isPaid;

  return (
    <div className="container-page py-10 md:py-16">
      <div className="mx-auto grid max-w-2xl gap-6">
        <header className="grid gap-2">
          <p className="eyebrow">VNPay</p>
          <h1 className="text-h1 font-normal">Kết quả thanh toán trực tuyến</h1>
        </header>

        {isLoading ? (
          <div className="bento-card grid gap-4 p-6" role="status" aria-busy="true">
            <p className="text-sm text-muted-foreground">Đang xác thực giao dịch từ VNPay...</p>
            <Skeleton className="h-8 w-2/3" />
            <Skeleton className="h-24 w-full" />
          </div>
        ) : errorMessage ? (
          <div className="grid gap-4" data-testid="vnpay-return-error">
            <Notice tone="error" icon={CircleAlert} role="alert">
              <p className="font-semibold">Xác thực thanh toán thất bại</p>
              <p className="mt-1">{errorMessage}</p>
            </Notice>
            <div className="flex flex-wrap gap-3">
              <Button asChild variant="glass">
                <Link to="/bookings" data-testid="vnpay-return-history-link">
                  Về lịch sử đặt phòng
                  <ArrowRight aria-hidden="true" />
                </Link>
              </Button>
            </div>
          </div>
        ) : result ? (
          <section className="bento-card grid gap-6 p-6 sm:p-7" data-testid="vnpay-return-status">
            {isCancelledButPaid ? (
              <Notice tone="warning" icon={CircleAlert} role="status">
                <p className="font-semibold" data-testid="vnpay-return-headline">
                  Đơn đặt phòng đã hủy — khoản thanh toán sẽ được hoàn
                </p>
                <p className="mt-1">
                  Đơn đặt phòng <strong>{result.bookingCode}</strong> đã bị hủy trước khi hệ thống
                  nhận đối soát từ VNPay. Khoản tiền đã ghi nhận và sẽ được hoàn lại — vui lòng liên
                  hệ quầy lễ tân để xử lý.
                </p>
              </Notice>
            ) : isPaid ? (
              <Notice tone="success" icon={CheckCircle2} role="status">
                <p className="font-semibold" data-testid="vnpay-return-headline">
                  Thanh toán VNPay thành công
                </p>
                <p className="mt-1">
                  Đơn đặt phòng <strong>{result.bookingCode}</strong> đã được đối soát và ghi nhận
                  thanh toán thành công.
                </p>
              </Notice>
            ) : isSuccessPendingIpn ? (
              <Notice tone="info" icon={Clock3} role="status">
                <p className="font-semibold" data-testid="vnpay-return-headline">
                  {isPolling
                    ? 'Đang chờ xác nhận đối soát từ VNPay...'
                    : 'Giao dịch đang được hệ thống đối soát'}
                </p>
                <p className="mt-1">
                  Cổng thanh toán đã ghi nhận giao dịch. Hệ thống sẽ tự cập nhật trạng thái “Đã
                  thanh toán” ngay khi nhận được IPN từ VNPay.
                </p>
              </Notice>
            ) : isUserCancelled ? (
              <Notice tone="warning" icon={XCircle} role="status">
                <p className="font-semibold" data-testid="vnpay-return-headline">
                  Bạn đã hủy giao dịch thanh toán VNPay
                </p>
                <p className="mt-1">
                  Đơn đặt phòng <strong>{result.bookingCode}</strong> vẫn được giữ ở trạng thái chưa
                  thanh toán. Bạn có thể thanh toán lại hoặc thanh toán tại quầy.
                </p>
              </Notice>
            ) : (
              <Notice tone="error" icon={CircleAlert} role="alert">
                <p className="font-semibold" data-testid="vnpay-return-headline">
                  Thanh toán VNPay không thành công (mã {result.responseCode})
                </p>
                <p className="mt-1">
                  Đơn đặt phòng <strong>{result.bookingCode}</strong> vẫn được giữ. Bạn có thể thử
                  thanh toán lại từ trang chi tiết đặt phòng.
                </p>
              </Notice>
            )}

            <DetailList>
              <DetailRow label="Mã đặt phòng">
                <strong
                  className="font-mono font-medium tabular-nums"
                  data-testid="vnpay-return-booking-code"
                >
                  {result.bookingCode}
                </strong>
              </DetailRow>
              <DetailRow label="Trạng thái thanh toán">
                <StatusBadge
                  kind="payment"
                  status={result.paymentStatus}
                  data-testid="vnpay-return-payment-badge"
                />
              </DetailRow>
              <DetailRow label="Phương thức">
                <span data-testid="vnpay-return-payment-method">
                  {getPaymentMethodLabel(result.paymentMethod)}
                </span>
              </DetailRow>
              {result.paidAt && (
                <DetailRow label="Thời điểm thanh toán">
                  <span className="tabular-nums">{formatVietnamDateTime(result.paidAt)}</span>
                </DetailRow>
              )}
            </DetailList>

            <div className="flex flex-wrap gap-3">
              <Button asChild variant="glass">
                <Link to={`/bookings/${result.bookingId}`} data-testid="vnpay-return-booking-link">
                  Xem chi tiết đặt phòng
                  <ArrowRight aria-hidden="true" />
                </Link>
              </Button>
              {isSuccessPendingIpn && !isPolling && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setRetryCounter((n) => n + 1)}
                  data-testid="vnpay-return-refresh-btn"
                >
                  Kiểm tra lại trạng thái
                </Button>
              )}
              <Button asChild variant="outline">
                <Link to="/bookings">Lịch sử đặt phòng</Link>
              </Button>
            </div>
          </section>
        ) : null}
      </div>
    </div>
  );
};
