import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { PaymentInstructions } from '../components/booking/PaymentInstructions';
import { DEFAULT_SITE_CONFIG, siteConfigApi } from '../services/site-config.api';
import { bookingApi } from '../services/booking.api';
import { resetSiteConfigCacheForTests } from '../hooks/useSiteConfig';
import type { BookingResult } from '../types/booking';

const instructions = {
  bankName: 'Vietcombank',
  accountNumber: '0123456789',
  accountName: 'CONG TY CO SPACE',
  transferContent: 'CS-20261120-ABCD',
  amount: '250000.00',
};

type Props = Pick<BookingResult, 'status' | 'paymentStatus' | 'paymentInstructions'>;
const unpaid: Props = {
  status: 'CONFIRMED',
  paymentStatus: 'UNPAID',
  paymentInstructions: instructions,
};

describe('PaymentInstructions (CWB-89 & CWB-104)', () => {
  afterEach(() => {
    resetSiteConfigCacheForTests();
    vi.restoreAllMocks();
  });

  it('shows the bank account, server amount and booking code as transfer content', () => {
    render(<PaymentInstructions booking={unpaid} />);

    const block = screen.getByTestId('payment-transfer-instructions');
    expect(block).toHaveAttribute('role', 'note');
    expect(screen.getByTestId('payment-bank-name')).toHaveTextContent('Vietcombank');
    expect(screen.getByTestId('payment-account-number')).toHaveTextContent('0123456789');
    expect(screen.getByTestId('payment-account-name')).toHaveTextContent('CONG TY CO SPACE');
    expect(screen.getByTestId('payment-transfer-amount')).toHaveTextContent(/250\.000/);
    expect(screen.getByTestId('payment-transfer-content')).toHaveTextContent('CS-20261120-ABCD');
    expect(block).toHaveTextContent('sau khi nhân viên xác nhận');
  });

  it('falls back to counter payment when no receiving account is configured', () => {
    render(<PaymentInstructions booking={{ ...unpaid, paymentInstructions: null }} />);

    expect(screen.queryByTestId('payment-transfer-instructions')).not.toBeInTheDocument();
    expect(screen.getByText(/thanh toán tại quầy khi đến nhận phòng/)).toBeInTheDocument();
  });

  it.each([
    ['paid', { paymentStatus: 'PAID' }],
    ['cancelled', { status: 'CANCELLED' }],
    ['completed', { status: 'COMPLETED' }],
  ])('renders nothing for a %s booking', (_label, override) => {
    const { container } = render(<PaymentInstructions booking={{ ...unpaid, ...override }} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('shows VNPay checkout CTA when onlinePayment is enabled and redirects on intent creation', async () => {
    vi.spyOn(siteConfigApi, 'getPublicConfig').mockResolvedValue({
      success: true,
      message: 'OK',
      data: {
        ...DEFAULT_SITE_CONFIG,
        onlinePayment: { enabled: true, provider: 'VNPAY' },
      },
    });
    const intentSpy = vi.spyOn(bookingApi, 'createVnpayPaymentIntent').mockResolvedValue({
      success: true,
      message: 'OK',
      data: {
        paymentUrl: 'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html?vnp_TxnRef=REF1',
        txnRef: 'REF1',
        amount: '250000.00',
        expiresAt: '2026-12-02T10:30:00.000Z',
        reused: false,
      },
    });
    const navigateSpy = vi.fn();
    const user = userEvent.setup();

    render(
      <PaymentInstructions
        booking={{ ...unpaid, id: 'booking-uuid-1' }}
        onNavigateToGateway={navigateSpy}
      />,
    );

    const btn = await screen.findByTestId('pay-vnpay-btn');
    await user.click(btn);

    await waitFor(() => {
      expect(intentSpy).toHaveBeenCalledWith('booking-uuid-1');
      expect(navigateSpy).toHaveBeenCalledWith(
        'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html?vnp_TxnRef=REF1',
      );
    });
    expect(btn).toBeDisabled();
  });
});
