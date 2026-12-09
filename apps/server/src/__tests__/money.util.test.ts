import { describe, expect, it, vi } from 'vitest';
import { Prisma } from '@prisma/client';
import { formatDecimalAmount } from '../utils/money.util.js';

describe('formatDecimalAmount (CWB-127)', () => {
  it('formats Prisma.Decimal instances to 2 decimal places', () => {
    expect(formatDecimalAmount(new Prisma.Decimal('200000'))).toBe('200000.00');
    expect(formatDecimalAmount(new Prisma.Decimal('150.5'))).toBe('150.50');
    expect(formatDecimalAmount(new Prisma.Decimal(0))).toBe('0.00');
  });

  it('delegates DecimalLike objects directly to toFixed(2)', () => {
    const toFixed = vi.fn((digits: number) => (123.4).toFixed(digits));

    expect(formatDecimalAmount({ toFixed })).toBe('123.40');
    expect(toFixed).toHaveBeenCalledTimes(1);
    expect(toFixed).toHaveBeenCalledWith(2);
  });

  it('formats numeric strings via Prisma.Decimal without float precision drift', () => {
    expect(formatDecimalAmount('100')).toBe('100.00');
    expect(formatDecimalAmount('150.5')).toBe('150.50');
    expect(formatDecimalAmount('0')).toBe('0.00');
    expect(formatDecimalAmount('9999999999999999.10')).toBe('9999999999999999.10');
  });

  it('formats number inputs to 2 decimal places', () => {
    expect(formatDecimalAmount(0)).toBe('0.00');
    expect(formatDecimalAmount(100)).toBe('100.00');
    expect(formatDecimalAmount(100.005)).toBe('100.01');
  });
});
