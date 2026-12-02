import crypto from 'node:crypto';
import { Prisma } from '@prisma/client';

const VIETNAM_OFFSET_MS = 7 * 60 * 60 * 1000;
const HEX_SHA512_PATTERN = /^[0-9a-fA-F]{128}$/;
const INT_PATTERN = /^\d+$/;

export type VnpayParams = Record<string, string | number | undefined | null>;

/** Encodes a query key/value per VNPay v2.1.0 canonical rule (spaces encoded as `+`). */
function encodeVnpayComponent(value: string): string {
  return encodeURIComponent(value).replace(/%20/g, '+');
}

export function buildVnpaySignData(params: VnpayParams): string {
  const keys = Object.keys(params)
    .filter((key) => {
      if (!key.startsWith('vnp_')) return false;
      if (key === 'vnp_SecureHash' || key === 'vnp_SecureHashType') return false;
      const value = params[key];
      return value !== undefined && value !== null && String(value) !== '';
    })
    .sort();

  return keys
    .map((key) => `${encodeVnpayComponent(key)}=${encodeVnpayComponent(String(params[key]))}`)
    .join('&');
}

export function signVnpayParams(params: VnpayParams, hashSecret: string): string {
  const signData = buildVnpaySignData(params);
  return crypto.createHmac('sha512', hashSecret).update(signData, 'utf8').digest('hex');
}

export function verifyVnpaySignature(params: VnpayParams, hashSecret: string): boolean {
  const rawHash = params.vnp_SecureHash;
  if (typeof rawHash !== 'string' || !HEX_SHA512_PATTERN.test(rawHash)) {
    return false;
  }

  const expectedHex = signVnpayParams(params, hashSecret);
  const actualBuf = Buffer.from(rawHash.toLowerCase(), 'hex');
  const expectedBuf = Buffer.from(expectedHex.toLowerCase(), 'hex');
  if (actualBuf.length !== expectedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

export function encodeSignedVnpayQuery(params: VnpayParams, hashSecret: string): string {
  const signData = buildVnpaySignData(params);
  const secureHash = signVnpayParams(params, hashSecret);
  return `${signData}&vnp_SecureHash=${secureHash}`;
}

export function buildVnpayPaymentUrl(
  baseUrl: string,
  params: VnpayParams,
  hashSecret: string,
): string {
  const query = encodeSignedVnpayQuery(params, hashSecret);
  const separator = baseUrl.includes('?') ? '&' : '?';
  return `${baseUrl}${separator}${query}`;
}

/** Formats a Date as `YYYYMMDDHHmmss` in Vietnam wall time (GMT+7). */
export function formatVnpayDate(date: Date): string {
  const vn = new Date(date.getTime() + VIETNAM_OFFSET_MS);
  const pad2 = (n: number) => String(n).padStart(2, '0');
  return (
    `${vn.getUTCFullYear()}${pad2(vn.getUTCMonth() + 1)}${pad2(vn.getUTCDate())}` +
    `${pad2(vn.getUTCHours())}${pad2(vn.getUTCMinutes())}${pad2(vn.getUTCSeconds())}`
  );
}

/** Converts VND Decimal (`150000.00`) to VNPay integer minor units (`"15000000"`). */
export function toVnpayAmount(amount: Prisma.Decimal | string | number): string {
  return new Prisma.Decimal(amount).mul(100).toFixed(0);
}

export function isValidVnpayAmountString(raw: unknown): raw is string {
  return typeof raw === 'string' && INT_PATTERN.test(raw);
}

export function toStringRecord(input: Record<string, unknown>): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(input)) {
    if (typeof value === 'string') {
      result[key] = value;
    } else if (Array.isArray(value) && typeof value[0] === 'string') {
      result[key] = value[0];
    }
  }
  return result;
}

export function generateVnpayTxnRef(bookingCode: string, now: Date): string {
  const sanitizedCode = bookingCode.replace(/[^A-Za-z0-9]/g, '').slice(0, 24);
  const suffix = crypto.randomBytes(4).toString('hex').toUpperCase();
  return `${sanitizedCode}${formatVnpayDate(now)}${suffix}`.slice(0, 64);
}

/** Strips signature fields before any safe diagnostic logging. */
export function redactVnpayParams(params: VnpayParams): Record<string, string> {
  const safe: Record<string, string> = {};
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null) continue;
    safe[key] =
      key === 'vnp_SecureHash' || key === 'vnp_SecureHashType' ? '[REDACTED]' : String(value);
  }
  return safe;
}
