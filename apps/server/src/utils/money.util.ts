import { Prisma } from '@prisma/client';

type DecimalLike = { toFixed: (digits: number) => string };

/** Formats a Prisma Decimal or numeric value to a fixed 2-decimal string. */
export function formatDecimalAmount(value: Prisma.Decimal | DecimalLike | string | number): string {
  if (typeof value === 'string' || typeof value === 'number') {
    return new Prisma.Decimal(value).toFixed(2);
  }
  return value.toFixed(2);
}
