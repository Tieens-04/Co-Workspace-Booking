import { useState } from 'react';
import { Banknote, CircleAlert, CreditCard, Loader2 } from 'lucide-react';
import { BookingResult } from '../../types/booking';
import { useSiteConfig } from '../../hooks/useSiteConfig';
import { bookingApi } from '../../services/booking.api';
import { formatCurrency } from '../../utils/format';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { DetailList, DetailRow } from './DetailList';
import { Notice } from './Notice';

interface PaymentInstructionsProps {
  booking: Pick<BookingResult, 'status' | 'paymentStatus' | 'paymentInstructions'> & {
    id?: string;
  };
  showCounterFallback?: boolean;
  onNavigateToGateway?: (url: string) => void;
}

/**
 * CWB-89 / CWB-104: online VNPay checkout CTA (when enabled) and CWB-89 bank transfer /
 * counter fallback for CONFIRMED + UNPAID bookings. Server IPN or staff marks PAID, never the UI.
 */
export function PaymentInstructions({
  booking,
  showCounterFallback = true,
  onNavigateToGateway = (url) => window.location.assign(url),
}: PaymentInstructionsProps) {
  const siteConfig = useSiteConfig();
  const [isStartingVnpay, setIsStartingVnpay] = useState(false);
  const [vnpayError, setVnpayError] = useState<string | null>(null);

  if (booking.status !== 'CONFIRMED' || booking.paymentStatus !== 'UNPAID') return null;

  const instructions = booking.paymentInstructions;
  const canPayOnline = Boolean(siteConfig.onlinePayment.enabled && booking.id);

  const handlePayWithVnpay = async () => {
    if (!booking.id || isStartingVnpay) return;
    setIsStartingVnpay(true);
    setVnpayError(null);
    try {
      const res = await bookingApi.createVnpayPaymentIntent(booking.id);
      if (res.data?.paymentUrl) {
        onNavigateToGateway(res.data.paymentUrl);
        return;
      }
      setVnpayError('Không nhận được liên kết thanh toán từ VNPay.');
      setIsStartingVnpay(false);
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
        'Không thể khởi tạo phiên thanh toán VNPay. Vui lòng thử lại.';
      setVnpayError(msg);
      setIsStartingVnpay(false);
    }
  };

  return (
    <div className="grid gap-4">
      {canPayOnline && (
        <Notice
          tone="info"
          icon={CreditCard}
          role="region"
          aria-label="Thanh toán trực tuyến VNPay"
          data-testid="vnpay-checkout-section"
        >
          <div className="grid gap-3">
            <div>
              <p className="font-semibold">Thanh toán trực tuyến qua VNPay</p>
              <p className="mt-1 text-muted-foreground">
                Thanh toán 100% giá trị đơn đặt phòng qua cổng VNPay. Trạng thái sẽ tự động chuyển
                sang “Đã thanh toán” ngay khi hệ thống đối soát thành công.
              </p>
            </div>
            {vnpayError && (
              <Alert variant="destructive" data-testid="vnpay-init-error">
                <CircleAlert aria-hidden="true" />
                <AlertDescription>{vnpayError}</AlertDescription>
              </Alert>
            )}
            <div className="flex flex-wrap items-center gap-3">
              <Button
                type="button"
                onClick={handlePayWithVnpay}
                disabled={isStartingVnpay}
                aria-busy={isStartingVnpay || undefined}
                data-testid="pay-vnpay-btn"
              >
                {isStartingVnpay ? (
                  <Loader2 aria-hidden="true" className="animate-spin" />
                ) : (
                  <CreditCard aria-hidden="true" />
                )}
                {isStartingVnpay ? 'Đang chuyển tới VNPay...' : 'Thanh toán trực tuyến qua VNPay'}
              </Button>
            </div>
          </div>
        </Notice>
      )}

      {instructions ? (
        <Notice tone="info" icon={Banknote} role="note" data-testid="payment-transfer-instructions">
          <p className="font-semibold">Chuyển khoản trước hoặc thanh toán tại quầy</p>
          <p className="mt-1 text-muted-foreground">
            Ghi đúng nội dung chuyển khoản để quầy lễ tân đối soát. Trạng thái chuyển thành “Đã
            thanh toán” sau khi nhân viên xác nhận giao dịch.
          </p>
          <DetailList className="mt-3">
            <DetailRow label="Ngân hàng">
              <span data-testid="payment-bank-name">{instructions.bankName}</span>
            </DetailRow>
            <DetailRow label="Số tài khoản">
              <span className="tabular-nums" data-testid="payment-account-number">
                {instructions.accountNumber}
              </span>
            </DetailRow>
            <DetailRow label="Chủ tài khoản">
              <span data-testid="payment-account-name">{instructions.accountName}</span>
            </DetailRow>
            <DetailRow label="Số tiền">
              <span className="tabular-nums" data-testid="payment-transfer-amount">
                {formatCurrency(instructions.amount)}
              </span>
            </DetailRow>
            <DetailRow label="Nội dung chuyển khoản">
              <strong className="tabular-nums" data-testid="payment-transfer-content">
                {instructions.transferContent}
              </strong>
            </DetailRow>
          </DetailList>
        </Notice>
      ) : (
        showCounterFallback && (
          <p className="flex items-start gap-2 text-sm text-muted-foreground">
            <Banknote aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            Xuất trình mã đặt phòng và thanh toán tại quầy khi đến nhận phòng.
          </p>
        )
      )}
    </div>
  );
}
