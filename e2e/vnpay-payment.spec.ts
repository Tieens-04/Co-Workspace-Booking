import { test, expect } from './fixtures.js';
import { login, noOverflow } from './ui.js';

test('customer cancels then completes VNPay online payment through sandbox and reconciles via IPN', async ({
  page,
  scenario,
}, testInfo) => {
  const booking = await scenario.booking();
  await login(page, scenario.customer);

  await page.goto(`/bookings/${booking.id}`);
  await expect(page.getByTestId('payment-status-badge')).toContainText('Chưa thanh toán');
  await expect(page.getByTestId('pay-vnpay-btn')).toBeVisible();
  await noOverflow(page);

  // 1. Cancel at VNPay sandbox -> ReturnUrl unlocks booking & keeps UNPAID
  await page.getByTestId('pay-vnpay-btn').click();
  await expect(page).toHaveURL(/\/api\/v1\/dev\/vnpay-sandbox/);
  await expect(page.getByTestId('sandbox-txn-ref')).toBeVisible();
  await page.getByTestId('vnpay-sandbox-cancel').click();

  await expect(page).toHaveURL(/\/payment\/vnpay-return/);
  await expect(page.getByTestId('vnpay-return-headline')).toContainText(
    'Bạn đã hủy giao dịch thanh toán VNPay',
  );
  await noOverflow(page);

  await page.getByTestId('vnpay-return-booking-link').click();
  await expect(page).toHaveURL(new RegExp(`/bookings/${booking.id}$`));
  await expect(page.getByTestId('payment-status-badge')).toContainText('Chưa thanh toán');
  await expect(page.getByTestId('reschedule-booking-init-btn')).toBeEnabled();

  // 2. Retry and confirm payment at VNPay sandbox -> IPN marks PAID + VNPAY
  await page.getByTestId('pay-vnpay-btn').click();
  await expect(page).toHaveURL(/\/api\/v1\/dev\/vnpay-sandbox/);
  await page.getByTestId('vnpay-sandbox-success').click();

  await expect(page).toHaveURL(/\/payment\/vnpay-return/);
  await expect(page.getByTestId('vnpay-return-headline')).toContainText(
    'Thanh toán VNPay thành công',
  );
  await expect(page.getByTestId('vnpay-return-payment-method')).toHaveText('VNPay');
  await noOverflow(page);
  await page.screenshot({ path: testInfo.outputPath('vnpay-return-paid.png'), fullPage: true });

  await page.getByTestId('vnpay-return-booking-link').click();
  await expect(page).toHaveURL(new RegExp(`/bookings/${booking.id}$`));
  await expect(page.getByTestId('payment-status-badge')).toContainText('Đã thanh toán');
  await expect(page.getByTestId('payment-method-value')).toHaveText('VNPay');
  await expect(page.getByTestId('reschedule-booking-init-btn')).toBeDisabled();

  await page.reload();
  await expect(page.getByTestId('payment-status-badge')).toContainText('Đã thanh toán');
  await expect(page.getByTestId('payment-method-value')).toHaveText('VNPay');
});
