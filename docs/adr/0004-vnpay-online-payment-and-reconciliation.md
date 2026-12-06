# VNPay Online Payment & Idempotent IPN Reconciliation

To eliminate manual bank statement reconciliation for online transfers while preserving counter cash/QR workflows, the active booking limit (`CWB-78`), and atomic double-booking protection, we integrate **VNPay Hosted Checkout (v2.1.0)** backed by a server-side `PaymentIntent` ledger and idempotent `IPN` reconciliation (`CWB-104`).

## Status

Accepted (2026-12-02)

## Context

- All bookings previously started in `CONFIRMED` + `UNPAID`, and `CWB-89` only rendered static bank transfer instructions requiring receptionists to manually verify statements and click "Xác nhận thanh toán" (`PATCH /api/v1/admin/bookings/:id/payment`).
- Customers could not see immediate online payment confirmation, while receptionists risked matching errors on wrong transfer content.
- We must avoid introducing third-party payment SDK lock-in or breaking existing invariants:
  - Counter `CASH` and static `QR` flows remain mandatory.
  - Double-booking prevention (`SELECT ... FOR UPDATE`), `Prisma.Decimal` pricing, and `CWB-78` active booking limits must remain intact.
  - `BookingStatus` and `PaymentStatus` must remain decoupled (`CWB-40` / `CWB-83`).

## Considered Options & Decisions

1. **Gateway & Protocol**: **VNPay Hosted Checkout v2.1.0** using Node built-in `node:crypto` (`HMAC-SHA512` with `crypto.timingSafeEqual`). Zero external SDK dependencies are added, and creating a payment URL requires no outbound HTTP call.
2. **Payment Amount Model**: **100% of server-calculated `totalAmount`** (`Room.pricePerHour` via `Prisma.Decimal`; `vnp_Amount = totalAmount * 100` integer string). Partial deposits are deferred (YAGNI).
3. **Slot Hold & TTL Model**: Creating a booking continues to create `CONFIRMED` + `UNPAID` without an auto-cancellation cron job (preserving counter cash payments and `CWB-78` caps). `PaymentIntent` carries a **15-minute TTL** (`expiresAt`), reusing an existing `PENDING` intent when `> 2 minutes` remain and `amount` matches, or cancelling stale `PENDING` intents before issuing a fresh `txnRef`.
4. **`ReturnUrl` vs `IPN` Authority**:
   - **Only `GET /api/v1/payments/vnpay/ipn`** (after timing-safe `HMAC-SHA512`, `vnp_TmnCode`, `vnp_ResponseCode === '00'`, `vnp_TransactionStatus === '00'`, and `vnp_Amount` verification) may transition `Booking.paymentStatus` to `PAID` with `PaymentMethod.VNPAY`, record `AuditEvent`, and enqueue `PAYMENT_RECEIPT` email.
   - `POST /api/v1/payments/vnpay/return` (authenticated `CUSTOMER` owner) requires valid `vnp_SecureHash`, `vnp_TmnCode`, and `vnp_Amount`, closes `PENDING` intents (`CANCELLED` on `24`, `FAILED` on other non-`00` codes) so reschedule/retry is unblocked, and returns current booking state while the UI polls briefly for IPN completion.
   - Manual admin confirmation (`PATCH /api/v1/admin/bookings/:id/payment`) remains restricted to `CASH | QR`.
5. **Lock Ordering & Reschedule Protection**:
   - All transactions lock **`bookings` BEFORE `payment_intents`** (`user -> booking -> room -> payment_intent` in customer reschedule; `booking -> room -> payment_intent` in admin reschedule; `booking -> payment_intent` in intent creation, return verification, confirm/cancel, and IPN).
   - Both customer reschedule (`PATCH /api/v1/bookings/:id`) and admin reschedule (`PATCH /api/v1/admin/bookings/:id`) reject schedule changes with `409 PAYMENT_IN_PROGRESS` while an unexpired `PENDING` `PaymentIntent` exists, preventing price/schedule drift mid-checkout.
   - Customer cancel, admin cancel, and manual `CASH`/`QR` confirmation atomically close open `PENDING` `PaymentIntent` rows to `CANCELLED` in the same booking lock transaction.
6. **Edge Reconciliation & Refunds**:
   - **Amount drift on IPN (`intent.amount != booking.totalAmount`)**: If a stale/cancelled `PaymentIntent` settles after `Booking.totalAmount` changed, IPN marks the intent `SUCCEEDED` (capturing `providerTxnNo`, `bankCode`, `paidAt`), records `AuditEvent` (`BOOKING_PAYMENT_AMOUNT_MISMATCH` with `intentAmount`, `bookingTotal`, and `txnRef`), returns `RspCode: '00'`, and **does not** mark the booking `PAID` or enqueue a receipt. **Operations Runbook**: Inspect `BOOKING_PAYMENT_AMOUNT_MISMATCH` in `/admin/audit`; either collect the remaining balance at the counter and manually confirm `CASH`/`QR` or refund the settled VNPay transfer manually via gateway/counter.
   - **Late IPN on `CANCELLED` booking**: Keeps `Booking.status = CANCELLED` (never reclaims the room slot), transitions `paymentStatus = PAID`, `paymentMethod = VNPAY`, `paidAt = now`, records `AuditEvent` (`BOOKING_PAYMENT_LATE_WEBHOOK_ON_CANCELLED`), and queues `PAYMENT_RECEIPT` so accounting matches bank settlement and staff can refund via `CWB-83`.
   - **Duplicate channel IPN on already `PAID` / `REFUNDED` booking**: Preserves the existing booking `paymentStatus`/`paymentMethod` and records `AuditEvent` (`BOOKING_PAYMENT_DUPLICATE_CHANNEL`).
   - **Refunds**: Continues using `CWB-83` manual refund ledger (`POST /api/v1/admin/bookings/:id/refund`), extended to accept `method = VNPAY` alongside `CASH | QR` (no automated gateway refund API call).
7. **Non-Production Mock Gateway**: `/api/v1/dev/vnpay-sandbox` is mounted only when `VNPAY_ENABLE_MOCK=true` and `NODE_ENV !== 'production'` (startup fails fast if enabled in production) to run full HMAC-SHA512 + IPN + ReturnUrl E2E tests locally without public tunnels.

## Consequences

- `PaymentMethod` adds `VNPAY`; `payment_intents` stores auditable gateway session states and response metadata.
- Actual revenue (`GET /api/v1/admin/revenue` and dashboard KPI/trends) automatically includes `PAID` VNPay bookings minus refunds with zero formula divergence.
- Operations require setting `VNPAY_TMN_CODE`, `VNPAY_HASH_SECRET`, `VNPAY_PAYMENT_URL`, and `VNPAY_RETURN_URL` (and keeping `VNPAY_ENABLE_MOCK=false` in production) plus exposing `GET /api/v1/payments/vnpay/ipn` to VNPay's IPN caller.
