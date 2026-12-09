import { Prisma, Role } from '@prisma/client';
import prisma from '../utils/prisma.util.js';

/** Verified identity from the JWT (`req.user`), never from the request body. */
export interface AuditActor {
  id: string;
  role: Role;
}

export const AUDIT_ACTIONS = [
  'BOOKING_RESCHEDULED',
  'BOOKING_GUEST_CREATED',
  'BOOKING_CREATED_BY_ADMIN',
  'BOOKING_PAYMENT_CONFIRMED',
  'BOOKING_PAYMENT_CONFIRMED_ONLINE',
  'BOOKING_PAYMENT_LATE_WEBHOOK_ON_CANCELLED',
  'BOOKING_PAYMENT_DUPLICATE_CHANNEL',
  'BOOKING_PAYMENT_AMOUNT_MISMATCH',
  'BOOKING_CANCELLED_BY_ADMIN',
  'BOOKING_CHECKED_IN',
  'BOOKING_COMPLETED',
  'BOOKING_MARKED_NO_SHOW',
  'BOOKING_REFUNDED',
  'BOOKING_SERIES_CREATED_BY_ADMIN',
  'BOOKING_SERIES_GUEST_CREATED',
  'BOOKING_SERIES_CANCELLED_BY_ADMIN',
  'BOOKING_SERIES_RESCHEDULED',
  'ROOM_STATUS_CHANGED',
  'USER_LOCKED',
  'USER_UNLOCKED',
  'CLOSURE_CREATED',
  'CLOSURE_UPDATED',
  'CLOSURE_DELETED',
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];
export const AUDIT_ENTITY_TYPES = ['BOOKING', 'BOOKING_SERIES', 'ROOM', 'USER', 'CLOSURE'] as const;
export type AuditEntityType = (typeof AUDIT_ENTITY_TYPES)[number];

export interface AuditEventInput {
  actor: AuditActor;
  action: AuditAction;
  entityType: AuditEntityType;
  entityId: string;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
}

const toJson = (value: Record<string, unknown> | null | undefined) =>
  value ? (JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue) : Prisma.DbNull;

/**
 * Appends an audit event with the caller's transaction client so the event commits or rolls
 * back together with the change it describes. Callers only record real state changes.
 */
export async function recordAuditEvent(
  tx: Prisma.TransactionClient,
  event: AuditEventInput,
): Promise<void> {
  await tx.auditEvent.create({
    data: {
      actorId: event.actor.id,
      actorRole: event.actor.role,
      action: event.action,
      entityType: event.entityType,
      entityId: event.entityId,
      before: toJson(event.before),
      after: toJson(event.after),
    },
  });
}

export interface AuditEventFilter {
  page: number;
  limit: number;
  entityType?: AuditEntityType;
  entityId?: string;
  action?: AuditAction;
}

export async function listAuditEvents(filter: AuditEventFilter) {
  const where: Prisma.AuditEventWhereInput = {
    ...(filter.entityType ? { entityType: filter.entityType } : {}),
    ...(filter.entityId ? { entityId: filter.entityId } : {}),
    ...(filter.action ? { action: filter.action } : {}),
  };
  const [total, items] = await prisma.$transaction([
    prisma.auditEvent.count({ where }),
    prisma.auditEvent.findMany({
      where,
      orderBy: { sequence: 'desc' },
      skip: (filter.page - 1) * filter.limit,
      take: filter.limit,
    }),
  ]);
  return {
    items,
    pagination: {
      page: filter.page,
      limit: filter.limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / filter.limit)),
    },
  };
}

type AuditEventCountClient = {
  auditEvent?: {
    count?: typeof prisma.auditEvent.count;
  };
};

export async function countBookingReschedules(
  bookingId: string | null | undefined,
  db: AuditEventCountClient = prisma,
): Promise<number> {
  if (!bookingId || typeof db.auditEvent?.count !== 'function') {
    return 0;
  }
  return db.auditEvent.count({
    where: {
      entityType: 'BOOKING',
      entityId: bookingId,
      action: 'BOOKING_RESCHEDULED',
    },
  });
}

export async function countBookingSeriesReschedules(
  seriesId: string | null | undefined,
  db: AuditEventCountClient = prisma,
): Promise<number> {
  if (!seriesId || typeof db.auditEvent?.count !== 'function') {
    return 0;
  }
  return db.auditEvent.count({
    where: {
      entityType: 'BOOKING_SERIES',
      entityId: seriesId,
      action: 'BOOKING_SERIES_RESCHEDULED',
    },
  });
}
