import { test, expect, HOUR } from './fixtures.js';
import { login, noOverflow } from './ui.js';

function vnDatePlusDays(days: number): string {
  const target = new Date(Date.now() + 7 * HOUR + days * 24 * HOUR);
  return target.toISOString().slice(0, 10);
}

test('customer creates recurring weekly series with preview, views badge/series card, downloads .ics, reschedules and cancels remaining sessions', async ({
  page,
  scenario,
}) => {
  await login(page, scenario.customer);

  const dayStr = vnDatePlusDays(3);
  await page.goto(`/rooms/${scenario.room.id}`);
  await expect(page.getByRole('heading', { name: scenario.room.name, exact: true })).toBeVisible();

  await page.getByTestId('booking-recurrence-select').selectOption('WEEKLY');
  await page.getByTestId('booking-occurrences-select').selectOption('3');
  await page.getByTestId('booking-start-input').fill(`${dayStr}T09:00`);
  await page.getByTestId('booking-end-input').fill(`${dayStr}T11:00`);

  const previewWait = page.waitForResponse(
    (r) => r.url().endsWith('/api/v1/bookings/series/preview') && r.request().method() === 'POST',
  );
  await page.getByTestId('booking-submit-btn').click();
  const previewRes = await previewWait;
  expect(previewRes.status()).toBe(200);
  await expect(page.getByTestId('series-preview-panel')).toBeVisible();
  await noOverflow(page);

  const createWait = page.waitForResponse(
    (r) => r.url().endsWith('/api/v1/bookings/series') && r.request().method() === 'POST',
  );
  await page.getByTestId('booking-confirm-btn').click();
  const createRes = await createWait;
  expect(createRes.status()).toBe(201);
  const createdSeries = (await createRes.json()).data;
  expect(createdSeries.bookings).toHaveLength(3);

  await expect(page).toHaveURL(new RegExp(`/bookings/${createdSeries.bookings[0].id}$`));
  await expect(page.getByTestId('booking-series-card')).toBeVisible();
  await expect(page.getByTestId('series-cadence-badge')).toContainText('Hằng tuần');
  await noOverflow(page);

  // Verify flat history list shows recurring badge
  await page.goto('/bookings');
  await expect(page.getByTestId('booking-series-badge').first()).toContainText('Định kỳ · Buổi');
  await noOverflow(page);

  // Return to detail page and test .ics download + series reschedule + series cancel
  await page.goto(`/bookings/${createdSeries.bookings[0].id}`);
  await expect(page.getByTestId('booking-series-card')).toBeVisible();

  const icsDownloadPromise = page.waitForEvent('download');
  await page.getByTestId('download-series-ics-btn').click();
  const icsDownload = await icsDownloadPromise;
  expect(icsDownload.suggestedFilename()).toMatch(/^series-.*\.ics$/);

  // Reschedule entire series +1 day at 14:00-16:00 VN
  const nextDayStr = vnDatePlusDays(4);
  await page.getByTestId('reschedule-series-btn').click();
  await expect(page.getByTestId('reschedule-dialog-content')).toBeVisible();
  await expect(page.getByTestId('reschedule-scope-series')).toBeChecked();
  await page.getByTestId('reschedule-date-input').fill(nextDayStr);
  const dialog = page.getByTestId('reschedule-dialog-content');
  await dialog.getByTestId('time-slot-14:00').click();
  await dialog.getByTestId('time-slot-15:30').click();

  const rescheduleWait = page.waitForResponse(
    (r) =>
      r.url().includes(`/api/v1/bookings/series/${createdSeries.id}`) &&
      r.request().method() === 'PATCH',
  );
  await page.getByTestId('reschedule-confirm-btn').click();
  const reschRes = await rescheduleWait;
  expect(reschRes.status()).toBe(200);
  await expect(page.getByTestId('series-action-feedback')).toContainText('Đã đổi lịch 3 buổi');

  // Cancel remaining sessions in series
  await page.getByTestId('cancel-series-btn').click();
  await expect(page.getByTestId('cancel-series-confirm-box')).toBeVisible();
  const cancelWait = page.waitForResponse(
    (r) =>
      r.url().endsWith(`/api/v1/bookings/series/${createdSeries.id}/cancel`) &&
      r.request().method() === 'PATCH',
  );
  await page.getByTestId('confirm-cancel-series-btn').click();
  const cancelRes = await cancelWait;
  expect(cancelRes.status()).toBe(200);
  await expect(page.getByTestId('series-action-feedback')).toContainText('Đã hủy 3 buổi');
  await noOverflow(page);
});

test('customer skips session-1 conflict via SKIP_CONFLICTS and sees requested total in recurring badge', async ({
  page,
  scenario,
}) => {
  const blockedDay = vnDatePlusDays(2);
  await scenario.booking({
    userId: scenario.otherCustomer.id,
    startTime: new Date(`${blockedDay}T09:00:00+07:00`),
    endTime: new Date(`${blockedDay}T11:00:00+07:00`),
  });

  await login(page, scenario.customer);
  await page.goto(`/rooms/${scenario.room.id}`);
  await expect(page.getByRole('heading', { name: scenario.room.name, exact: true })).toBeVisible();

  await page.getByTestId('booking-recurrence-select').selectOption('WEEKLY');
  await page.getByTestId('booking-occurrences-select').selectOption('3');
  await page.getByTestId('booking-start-input').fill(`${blockedDay}T09:00`);
  await page.getByTestId('booking-end-input').fill(`${blockedDay}T11:00`);

  const previewWait = page.waitForResponse(
    (r) => r.url().endsWith('/api/v1/bookings/series/preview') && r.request().method() === 'POST',
  );
  await page.getByTestId('booking-submit-btn').click();
  expect((await previewWait).status()).toBe(200);

  await expect(page.getByTestId('series-preview-panel')).toBeVisible();
  await expect(page.getByTestId('booking-confirm-btn')).toBeDisabled();
  await page.getByTestId('series-skip-conflicts-checkbox').check();
  await expect(page.getByTestId('booking-confirm-btn')).toBeEnabled();

  const createWait = page.waitForResponse(
    (r) => r.url().endsWith('/api/v1/bookings/series') && r.request().method() === 'POST',
  );
  await page.getByTestId('booking-confirm-btn').click();
  const createRes = await createWait;
  expect(createRes.status()).toBe(201);
  const createdSeries = (await createRes.json()).data;
  expect(createdSeries.bookings).toHaveLength(2);

  await expect(page).toHaveURL(new RegExp(`/bookings/${createdSeries.bookings[0].id}$`));
  await expect(page.getByTestId('booking-series-card')).toContainText('Đã tạo 2/3 buổi');

  await page.goto('/bookings');
  await expect(page.getByTestId('booking-series-badge').first()).toContainText(
    /Định kỳ · Buổi [23]\/3/,
  );
  await noOverflow(page);
});
