/** VNPay gateway configuration (CWB-104). */
export interface VnpayConfig {
  tmnCode: string;
  hashSecret: string;
  paymentUrl: string;
  returnUrl: string;
  enableMock: boolean;
}

type VnpayEnv = Partial<
  Record<
    | 'VNPAY_TMN_CODE'
    | 'VNPAY_HASH_SECRET'
    | 'VNPAY_PAYMENT_URL'
    | 'VNPAY_RETURN_URL'
    | 'VNPAY_ENABLE_MOCK',
    string
  >
>;

const REQUIRED_FIELDS = [
  'VNPAY_TMN_CODE',
  'VNPAY_HASH_SECRET',
  'VNPAY_PAYMENT_URL',
  'VNPAY_RETURN_URL',
] as const;

const TMN_CODE_PATTERN = /^[A-Za-z0-9_-]{4,32}$/;
const MIN_HASH_SECRET_LENGTH = 16;

function parseHttpUrl(raw: string, envName: string): string {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error(`${envName} must be a valid HTTP/HTTPS URL.`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`${envName} must use http or https protocol.`);
  }
  return raw;
}

/**
 * VNPay online payment is enabled only when all required variables are provided; none set
 * disables it cleanly. Partial config, weak secrets, invalid URLs, or enabling the mock
 * sandbox in production fail at startup without ever echoing VNPAY_HASH_SECRET.
 */
export function parseVnpayConfig(env: VnpayEnv, nodeEnv = 'development'): VnpayConfig | null {
  const rawMock = env.VNPAY_ENABLE_MOCK?.trim();
  if (rawMock !== undefined && rawMock !== '' && rawMock !== 'true' && rawMock !== 'false') {
    throw new Error('VNPAY_ENABLE_MOCK must be true or false when specified.');
  }
  const enableMock = rawMock === 'true';

  if (enableMock && nodeEnv === 'production') {
    throw new Error('VNPAY_ENABLE_MOCK must not be enabled in production.');
  }

  const values = Object.fromEntries(
    REQUIRED_FIELDS.map((key) => [key, (env[key] ?? '').trim()]),
  ) as Record<(typeof REQUIRED_FIELDS)[number], string>;

  if (!enableMock && REQUIRED_FIELDS.every((key) => values[key] === '')) {
    return null;
  }

  const missing = REQUIRED_FIELDS.filter((key) => values[key] === '');
  if (missing.length > 0) {
    throw new Error(`VNPay is partially configured; missing: ${missing.join(', ')}`);
  }

  if (!TMN_CODE_PATTERN.test(values.VNPAY_TMN_CODE)) {
    throw new Error('VNPAY_TMN_CODE must be 4-32 alphanumeric, underscore, or hyphen characters.');
  }

  if (values.VNPAY_HASH_SECRET.length < MIN_HASH_SECRET_LENGTH) {
    throw new Error(
      `VNPAY_HASH_SECRET must be at least ${MIN_HASH_SECRET_LENGTH} characters long.`,
    );
  }

  return {
    tmnCode: values.VNPAY_TMN_CODE,
    hashSecret: values.VNPAY_HASH_SECRET,
    paymentUrl: parseHttpUrl(values.VNPAY_PAYMENT_URL, 'VNPAY_PAYMENT_URL'),
    returnUrl: parseHttpUrl(values.VNPAY_RETURN_URL, 'VNPAY_RETURN_URL'),
    enableMock,
  };
}
