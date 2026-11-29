import { test, expect, PASSWORD, HOUR, tomorrowAt, localInput } from './fixtures.js';
import { login, prepareBooking, submitBooking, api, noOverflow } from './ui.js';

test('register, reject wrong password, login and retain session after refresh', async ({
  page,
  scenario,
}) => {
  const email = `${scenario.prefix}-register@example.com`;
  scenario.registeredEmails.push(email);
  await page.goto('/register');
  await page
    .getByRole('textbox', { name: 'Họ và tên', exact: true })
    .fill('Browser Registered Customer');
  await page.getByRole('textbox', { name: 'Email', exact: true }).fill(email);
  await page.getByLabel(/^Mật khẩu/).fill(PASSWORD);
  await page.getByLabel(/^Xác nhận mật khẩu/).fill(PASSWORD);
  await page.getByRole('button', { name: 'Đăng ký', exact: true }).click();
  await expect(page).toHaveURL(/\/register$/);
  await expect(
    page.getByText('Bạn phải đồng ý với Điều khoản sử dụng và Chính sách bảo mật'),
  ).toBeVisible();
  await page.getByRole('checkbox', { name: /Tôi đồng ý với/i }).check();
  await page.getByRole('button', { name: 'Đăng ký', exact: true }).click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole('textbox', { name: 'Email', exact: true })).toHaveValue(email);
  await page.getByLabel(/^Mật khẩu/).fill('WrongPassword49!');
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await expect(page.getByText('Email hoặc mật khẩu không chính xác')).toBeVisible();
  await page.getByLabel(/^Mật khẩu/).fill(PASSWORD);
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
  await page.goto('/bookings');
  await page.reload();
  await expect(page).toHaveURL(/\/bookings$/);
  await noOverflow(page);
});

test('discover and filter rooms, book with server price, open detail and history directly', async ({
  page,
  scenario,
}, testInfo) => {
  await login(page, scenario.customer);
  await page.goto('/rooms');
  if (testInfo.project.name.includes('mobile'))
    await page.getByRole('button', { name: /^Bộ lọc/ }).click();
  await page.getByLabel('Sức chứa tối thiểu (người)').fill('6');
  if (testInfo.project.name.includes('mobile'))
    await page.getByRole('button', { name: 'Xem kết quả' }).click();
  await expect(
    page.getByRole('link', { name: new RegExp(scenario.room.name) }).first(),
  ).toBeVisible();
  await noOverflow(page);
  const start = tomorrowAt();
  await prepareBooking(page, scenario.room, start, new Date(start.getTime() + 2 * HOUR));
  await expect(page.getByTestId('review-estimated-total')).toContainText('200.000');
  const booking = await submitBooking(page);
  expect(booking.bookingCode).toMatch(/^CS-\d{8}-[A-Z0-9]{4}$/);
  expect(Number(booking.totalAmount)).toBe(200000);
  await page.getByTestId('confirmation-view-detail-btn').click();
  await expect(page).toHaveURL(new RegExp(`/bookings/${booking.id}$`));
  await page.reload();
  await expect(page.getByTestId('detail-booking-code')).toHaveText(booking.bookingCode);
  await expect(page.getByTestId('booking-total-value')).toContainText('200.000');
  await noOverflow(page);
  await page.screenshot({ path: testInfo.outputPath('booking-detail.png'), fullPage: true });
  await page.goto('/bookings');
  await expect(page.getByText(booking.bookingCode, { exact: true })).toBeVisible();
});

test('customer cancellation persists and bookings under one hour cannot be cancelled', async ({
  page,
  scenario,
}) => {
  const booking = await scenario.booking();
  const near = Math.ceil((Date.now() + 10 * 60_000) / (HOUR / 2)) * (HOUR / 2);
  const nearBooking = await scenario.booking({
    startTime: new Date(near),
    endTime: new Date(near + HOUR),
  });
  await login(page, scenario.customer);
  await page.goto(`/bookings/${booking.id}`);
  await page.getByTestId('cancel-booking-init-btn').click();
  await page.getByTestId('confirm-cancel-btn').click();
  await expect(page.getByTestId('booking-status-badge')).toContainText('Đã hủy');
  await page.reload();
  await expect(page.getByTestId('booking-status-badge')).toContainText('Đã hủy');
  await page.goto(`/bookings/${nearBooking.id}`);
  await page.getByTestId('cancel-booking-init-btn').click();
  const rejected = page.waitForResponse((r) =>
    r.url().endsWith(`/bookings/${nearBooking.id}/cancel`),
  );
  await page.getByTestId('confirm-cancel-btn').click();
  expect((await rejected).status()).toBe(400);
  await expect(page.getByRole('alert').filter({ hasText: /1 giờ/ }).first()).toBeVisible();
  expect(
    (await scenario.db.booking.findUniqueOrThrow({ where: { id: nearBooking.id } })).status,
  ).toBe('CONFIRMED');
});

test('overlap and containment are unavailable while boundary-touching booking succeeds', async ({
  page,
  scenario,
}) => {
  const start = tomorrowAt();
  const existing = await scenario.booking({
    startTime: start,
    endTime: new Date(start.getTime() + 3 * HOUR),
    totalAmount: '300000.00',
  });
  await login(page, scenario.customer);
  await page.goto(`/rooms/${scenario.room.id}`);
  await page.getByLabel('Thời gian bắt đầu').fill(localInput(start));
  await page.getByLabel('Thời gian kết thúc').fill(localInput(new Date(start.getTime() + HOUR)));
  await expect(page.getByTestId('time-slot-10:00')).toBeDisabled();
  await page.getByTestId('booking-submit-btn').click();
  await expect(page.getByTestId('booking-general-error')).toBeVisible();
  await expect(page.getByTestId('booking-submit-btn')).toBeDisabled();
  for (const [from, to] of [
    [-1, 1],
    [1, 2],
  ]) {
    expect(
      (
        await api(page, '/bookings', 'POST', {
          roomId: scenario.room.id,
          startTime: new Date(start.getTime() + from * HOUR).toISOString(),
          endTime: new Date(start.getTime() + to * HOUR).toISOString(),
        })
      ).status(),
    ).toBe(409);
  }
  await prepareBooking(
    page,
    scenario.room,
    existing.endTime,
    new Date(existing.endTime.getTime() + HOUR),
  );
  await submitBooking(page);
});
test('invalid room id URL displays not-found state without retry button and has accessible h1', async ({
  page,
}) => {
  await page.goto('/rooms/not-a-uuid');
  await expect(page.getByRole('heading', { level: 1, name: 'Không tìm thấy phòng' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Thử lại' })).not.toBeVisible();
  await expect(page.getByText('Lỗi kết nối')).not.toBeVisible();
  await noOverflow(page);
});

test('booking history shows ongoing booking first in upcoming, filters ended/cancelled views, and keeps URL tab on reload', async ({
  page,
  scenario,
}) => {
  const now = Date.now();
  const ongoing = await scenario.booking({
    startTime: new Date(now - 10 * 60_000),
    endTime: new Date(now + 50 * 60_000),
    status: 'CONFIRMED',
    paymentStatus: 'UNPAID',
  });
  const future = await scenario.booking({
    startTime: tomorrowAt(14),
    endTime: tomorrowAt(16),
    status: 'CONFIRMED',
    paymentStatus: 'UNPAID',
  });
  const completed = await scenario.booking({
    startTime: new Date(now - 48 * HOUR),
    endTime: new Date(now - 46 * HOUR),
    status: 'COMPLETED',
    paymentStatus: 'PAID',
    paymentMethod: 'CASH',
  });
  const noShow = await scenario.booking({
    startTime: new Date(now - 24 * HOUR),
    endTime: new Date(now - 22 * HOUR),
    status: 'NO_SHOW',
    paymentStatus: 'UNPAID',
  });
  const refundedCancelled = await scenario.booking({
    startTime: new Date(now - 72 * HOUR),
    endTime: new Date(now - 70 * HOUR),
    status: 'CANCELLED',
    paymentStatus: 'REFUNDED',
    paymentMethod: 'QR',
    refundedAmount: '200000.00',
    cancelledBy: 'ADMIN',
    cancellationReason: 'Bảo trì đột xuất',
  });

  await login(page, scenario.customer);
  await page.goto('/bookings');

  // 1. Tab "Sắp tới": ongoing booking appears first with "Đang diễn ra" badge, followed by future
  await page.getByRole('button', { name: 'Sắp tới', exact: true }).click();
  await expect(page).toHaveURL(/\/bookings\?view=UPCOMING$/);
  const upcomingItems = page.locator('[data-testid^="booking-item-"]');
  await expect(upcomingItems).toHaveCount(2);
  await expect(upcomingItems.nth(0)).toContainText(ongoing.bookingCode);
  await expect(upcomingItems.nth(0).getByTestId('booking-ongoing-badge')).toHaveText(
    'Đang diễn ra',
  );
  await expect(upcomingItems.nth(1)).toContainText(future.bookingCode);
  await expect(upcomingItems.nth(1).getByTestId('booking-ongoing-badge')).toHaveCount(0);
  await noOverflow(page);

  // 2. Tab "Đã kết thúc": includes both COMPLETED and NO_SHOW
  await page.getByRole('button', { name: 'Đã kết thúc', exact: true }).click();
  await expect(page).toHaveURL(/\/bookings\?view=COMPLETED$/);
  await expect(page.getByTestId(`booking-item-${completed.id}`)).toBeVisible();
  await expect(page.getByTestId(`booking-item-${noShow.id}`)).toBeVisible();
  await expect(page.locator('[data-testid^="booking-item-"]')).toHaveCount(2);

  // 3. Tab "Đã hủy": includes cancelled + refund badge, and persists across page reload
  await page.getByRole('button', { name: 'Đã hủy', exact: true }).click();
  await expect(page).toHaveURL(/\/bookings\?view=CANCELLED$/);
  const cancelledRow = page.getByTestId(`booking-item-${refundedCancelled.id}`);
  await expect(cancelledRow).toBeVisible();
  await expect(cancelledRow.getByTestId('booking-refund-badge')).toHaveText('Đã hoàn tiền');

  await page.reload();
  await expect(page).toHaveURL(/\/bookings\?view=CANCELLED$/);
  await expect(page.getByRole('button', { name: 'Đã hủy', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.getByTestId(`booking-item-${refundedCancelled.id}`)).toBeVisible();
  await noOverflow(page);
});
