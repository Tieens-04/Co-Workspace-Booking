import crypto from 'node:crypto';
import { Router } from 'express';
import { ENV } from '../config/env.config.js';
import { vnpayService } from '../services/vnpay.service.js';
import { escapeHtml } from '../services/notification.service.js';
import {
  encodeSignedVnpayQuery,
  formatVnpayDate,
  signVnpayParams,
  toStringRecord,
  verifyVnpaySignature,
  type VnpayParams,
} from '../utils/vnpay.util.js';

const router = Router();

const ALLOWED_OUTCOMES = new Set(['00', '24', '51']);

function getMockConfig() {
  if (!ENV.VNPAY || !ENV.VNPAY.enableMock || ENV.NODE_ENV === 'production') {
    return null;
  }
  return ENV.VNPAY;
}

router.get('/', (req, res) => {
  const config = getMockConfig();
  if (!config) {
    return res.status(404).send('VNPay sandbox disabled');
  }

  const params = toStringRecord(req.query as Record<string, unknown>);
  if (!verifyVnpaySignature(params, config.hashSecret) || params.vnp_TmnCode !== config.tmnCode) {
    return res.status(400).send('Invalid VNPay request signature');
  }

  const returnOrigin = new URL(config.returnUrl).origin;
  res.setHeader(
    'Content-Security-Policy',
    `default-src 'self'; style-src 'self' 'unsafe-inline'; form-action 'self' ${returnOrigin}`,
  );

  const txnRef = params.vnp_TxnRef ?? '';
  const rawAmount = Number(params.vnp_Amount ?? '0');
  const amountVnd = Number.isFinite(rawAmount) ? Math.round(rawAmount / 100) : 0;
  const formattedAmount = new Intl.NumberFormat('vi-VN').format(amountVnd);
  const orderInfo = params.vnp_OrderInfo ?? '';

  const hiddenInputs = Object.entries(params)
    .filter(([key]) => key.startsWith('vnp_'))
    .map(
      ([key, value]) =>
        `<input type="hidden" name="${escapeHtml(key)}" value="${escapeHtml(value)}" />`,
    )
    .join('\n');

  const html = `<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>VNPay Sandbox Gateway</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; background: #f5f7fa; color: #1a202c; margin: 0; padding: 24px; }
    .card { max-width: 460px; margin: 32px auto; background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 24px; box-shadow: 0 4px 16px rgba(0,0,0,0.06); }
    h1 { font-size: 20px; margin: 0 0 8px; color: #005baa; }
    .meta { background: #f8fafc; border-radius: 8px; padding: 12px 16px; margin: 16px 0; font-size: 14px; line-height: 1.6; }
    .actions { display: flex; flex-direction: column; gap: 10px; margin-top: 20px; }
    button { border: 0; border-radius: 8px; padding: 12px 16px; font-size: 15px; font-weight: 600; cursor: pointer; }
    .btn-success { background: #16a34a; color: #fff; }
    .btn-cancel { background: #e2e8f0; color: #1a202c; }
    .btn-fail { background: #dc2626; color: #fff; }
  </style>
</head>
<body>
  <main class="card">
    <h1>VNPay Sandbox (Non-Prod)</h1>
    <p>Cổng mô phỏng thanh toán nội bộ cho phát triển và kiểm thử E2E.</p>
    <div class="meta">
      <div><strong>Mã giao dịch:</strong> <span data-testid="sandbox-txn-ref">${escapeHtml(txnRef)}</span></div>
      <div><strong>Nội dung:</strong> ${escapeHtml(orderInfo)}</div>
      <div><strong>Số tiền:</strong> <span data-testid="sandbox-amount">${escapeHtml(formattedAmount)} VND</span></div>
    </div>
    <form method="POST" action="/api/v1/dev/vnpay-sandbox/complete">
      ${hiddenInputs}
      <div class="actions">
        <button type="submit" name="outcome" value="00" class="btn-success" data-testid="vnpay-sandbox-success">
          Xác nhận thanh toán thành công (00)
        </button>
        <button type="submit" name="outcome" value="24" class="btn-cancel" data-testid="vnpay-sandbox-cancel">
          Hủy giao dịch (24)
        </button>
        <button type="submit" name="outcome" value="51" class="btn-fail" data-testid="vnpay-sandbox-fail">
          Thất bại - Không đủ số dư (51)
        </button>
      </div>
    </form>
  </main>
</body>
</html>`;

  return res.status(200).type('html').send(html);
});

router.post('/complete', async (req, res, next) => {
  try {
    const config = getMockConfig();
    if (!config) {
      return res.status(404).send('VNPay sandbox disabled');
    }

    const body = toStringRecord(req.body as Record<string, unknown>);
    const outcome = ALLOWED_OUTCOMES.has(body.outcome) ? body.outcome : '99';

    if (!verifyVnpaySignature(body, config.hashSecret) || body.vnp_TmnCode !== config.tmnCode) {
      return res.status(400).send('Invalid VNPay request signature');
    }

    const now = new Date();
    const callbackParams: VnpayParams = {
      vnp_TmnCode: config.tmnCode,
      vnp_TxnRef: body.vnp_TxnRef,
      vnp_Amount: body.vnp_Amount,
      vnp_OrderInfo: body.vnp_OrderInfo,
      vnp_ResponseCode: outcome,
      vnp_TransactionStatus: outcome,
      vnp_TransactionNo: `MOCK${crypto.randomInt(10000000, 99999999)}`,
      vnp_BankCode: 'NCB',
      vnp_PayDate: formatVnpayDate(now),
    };

    // Exercise the real IPN reconciliation path before redirecting the browser back to ReturnUrl.
    const signedCallback: VnpayParams = {
      ...callbackParams,
      vnp_SecureHash: signVnpayParams(callbackParams, config.hashSecret),
    };
    await vnpayService.handleIpn(signedCallback, now);

    const signedQuery = encodeSignedVnpayQuery(callbackParams, config.hashSecret);
    const separator = config.returnUrl.includes('?') ? '&' : '?';
    return res.redirect(302, `${config.returnUrl}${separator}${signedQuery}`);
  } catch (err) {
    return next(err);
  }
});

export default router;
