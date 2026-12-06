import { describe, expect, it } from 'vitest';
import { Prisma } from '@prisma/client';
import {
  buildVnpayPaymentUrl,
  buildVnpaySignData,
  formatVnpayDate,
  redactVnpayParams,
  signVnpayParams,
  toStringRecord,
  toVnpayAmount,
  verifyVnpaySignature,
} from '../utils/vnpay.util.js';

const SECRET = '0123456789abcdef0123456789abcdef';

describe('VNPay crypto and formatting utilities (CWB-104)', () => {
  it('sorts vnp_ keys, skips empty/hash fields, and encodes spaces as +', () => {
    const signData = buildVnpaySignData({
      vnp_Version: '2.1.0',
      vnp_OrderInfo: 'Thanh toan don A',
      vnp_Amount: '15000000',
      vnp_Empty: '',
      vnp_SecureHash: 'should_be_ignored',
      vnp_SecureHashType: 'SHA512',
      outcome: '00',
    });

    expect(signData).toBe('vnp_Amount=15000000&vnp_OrderInfo=Thanh+toan+don+A&vnp_Version=2.1.0');
  });

  it('signs and verifies HMAC-SHA512 in timing-safe manner', () => {
    const params = {
      vnp_TmnCode: 'COSPACE01',
      vnp_TxnRef: 'CS20261202ABCD',
      vnp_Amount: '30000000',
      vnp_ResponseCode: '00',
    };
    const signature = signVnpayParams(params, SECRET);
    expect(signature).toMatch(/^[0-9a-f]{128}$/);

    expect(verifyVnpaySignature({ ...params, vnp_SecureHash: signature }, SECRET)).toBe(true);
    expect(
      verifyVnpaySignature({ ...params, vnp_Amount: '100', vnp_SecureHash: signature }, SECRET),
    ).toBe(false);
    expect(verifyVnpaySignature({ ...params, vnp_SecureHash: 'not-hex' }, SECRET)).toBe(false);
    expect(verifyVnpaySignature({ ...params }, SECRET)).toBe(false);
  });

  it('builds a signed payment URL that passes signature verification', () => {
    const url = buildVnpayPaymentUrl(
      'http://127.0.0.1:5001/api/v1/dev/vnpay-sandbox',
      {
        vnp_TmnCode: 'COSPACE01',
        vnp_TxnRef: 'REF123',
        vnp_Amount: '20000000',
        vnp_OrderInfo: 'Pay room 1',
      },
      SECRET,
    );
    const parsed = new URL(url);
    const params = Object.fromEntries(parsed.searchParams.entries());
    expect(verifyVnpaySignature(params, SECRET)).toBe(true);
  });

  it('formats VNPay dates in GMT+7 and converts Decimal amounts without float drift', () => {
    const utcDate = new Date('2026-12-02T03:05:09.000Z');
    expect(formatVnpayDate(utcDate)).toBe('20261202100509');
    expect(toVnpayAmount(new Prisma.Decimal('150000.00'))).toBe('15000000');
    expect(toVnpayAmount('999999.00')).toBe('99999900');
  });

  it('redacts signature fields in diagnostic copies', () => {
    expect(
      redactVnpayParams({
        vnp_TxnRef: 'REF123',
        vnp_SecureHash: 'abc',
        vnp_SecureHashType: 'SHA512',
      }),
    ).toEqual({
      vnp_TxnRef: 'REF123',
      vnp_SecureHash: '[REDACTED]',
      vnp_SecureHashType: '[REDACTED]',
    });
  });

  it('normalizes raw query/body values into a flat string record', () => {
    expect(
      toStringRecord({
        vnp_TxnRef: 'REF123',
        vnp_BankCode: ['NCB', 'VNPAYQR'],
        ignoredNumber: 42,
        ignoredEmptyArray: [],
      }),
    ).toEqual({
      vnp_TxnRef: 'REF123',
      vnp_BankCode: 'NCB',
    });
  });
});
