import { describe, expect, it } from 'vitest';
import { parseVnpayConfig } from '../config/vnpay.config.js';

const validEnv = {
  VNPAY_TMN_CODE: 'COSPACE01',
  VNPAY_HASH_SECRET: '0123456789abcdef0123456789abcdef',
  VNPAY_PAYMENT_URL: 'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html',
  VNPAY_RETURN_URL: 'http://localhost:5173/payment/vnpay-return',
};

describe('VNPay gateway configuration (CWB-104)', () => {
  it('is disabled when no variable is set', () => {
    expect(parseVnpayConfig({})).toBeNull();
    expect(
      parseVnpayConfig({
        VNPAY_TMN_CODE: ' ',
        VNPAY_HASH_SECRET: '',
        VNPAY_PAYMENT_URL: '',
        VNPAY_RETURN_URL: '',
        VNPAY_ENABLE_MOCK: 'false',
      }),
    ).toBeNull();
  });

  it('parses valid config and trims fields', () => {
    expect(
      parseVnpayConfig({
        VNPAY_TMN_CODE: ' COSPACE01 ',
        VNPAY_HASH_SECRET: ' 0123456789abcdef0123456789abcdef ',
        VNPAY_PAYMENT_URL: ' https://sandbox.vnpayment.vn/paymentv2/vpcpay.html ',
        VNPAY_RETURN_URL: ' http://localhost:5173/payment/vnpay-return ',
        VNPAY_ENABLE_MOCK: 'true',
      }),
    ).toEqual({
      tmnCode: 'COSPACE01',
      hashSecret: '0123456789abcdef0123456789abcdef',
      paymentUrl: 'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html',
      returnUrl: 'http://localhost:5173/payment/vnpay-return',
      enableMock: true,
    });
  });

  it('rejects partial configuration and never echoes hash secret', () => {
    expect(() =>
      parseVnpayConfig({
        VNPAY_TMN_CODE: 'COSPACE01',
        VNPAY_HASH_SECRET: 'super_secret_do_not_leak_in_errors',
      }),
    ).toThrow(/VNPAY_PAYMENT_URL/);

    try {
      parseVnpayConfig({
        ...validEnv,
        VNPAY_RETURN_URL: 'not-a-url',
        VNPAY_HASH_SECRET: 'my_top_secret_key_should_not_appear',
      });
    } catch (err) {
      expect((err as Error).message).toContain('VNPAY_RETURN_URL');
      expect((err as Error).message).not.toContain('my_top_secret_key_should_not_appear');
    }
  });

  it('rejects weak hash secret, invalid tmnCode, and non-boolean mock flag', () => {
    expect(() => parseVnpayConfig({ ...validEnv, VNPAY_HASH_SECRET: 'short' })).toThrow(
      /VNPAY_HASH_SECRET/,
    );
    expect(() => parseVnpayConfig({ ...validEnv, VNPAY_TMN_CODE: 'bad code!' })).toThrow(
      /VNPAY_TMN_CODE/,
    );
    expect(() => parseVnpayConfig({ ...validEnv, VNPAY_ENABLE_MOCK: 'yes' })).toThrow(
      /VNPAY_ENABLE_MOCK/,
    );
  });

  it('forbids enabling mock sandbox in production', () => {
    expect(() =>
      parseVnpayConfig({ ...validEnv, VNPAY_ENABLE_MOCK: 'true' }, 'production'),
    ).toThrow(/production/);
  });
});
