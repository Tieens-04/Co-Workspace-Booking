import { Prisma, RoomStatus } from '@prisma/client';
import prisma from '../utils/prisma.util.js';
import { escapeMysqlLike } from '../utils/mysql-like.util.js';
import { FindRoomsFilter, RoomSortOption } from '../types/room.type.js';
import { AppError } from '../utils/error.util.js';
import { BLOCKING_BOOKING_STATUSES } from '../types/booking.type.js';
import { AuditActor, recordAuditEvent } from './audit.repository.js';
import { enqueueBookingUnavailableEmails } from './email-outbox.repository.js';
import { MAX_ROOM_IMAGE_FILES } from '../utils/image-signature.util.js';

const amenitySelect = {
  id: true,
  name: true,
  icon: true,
  description: true,
} satisfies Prisma.AmenitySelect;

const imageSelect = {
  id: true,
  imageUrl: true,
  isPrimary: true,
  createdAt: true,
} satisfies Prisma.RoomImageSelect;

const imageOrderBy = [
  { isPrimary: 'desc' },
  { createdAt: 'asc' },
  { id: 'asc' },
] satisfies Prisma.RoomImageOrderByWithRelationInput[];

export const roomListSelect = {
  id: true,
  name: true,
  capacity: true,
  pricePerHour: true,
  status: true,
  images: {
    select: imageSelect,
    orderBy: imageOrderBy,
    take: 1,
  },
  amenities: {
    select: {
      amenity: { select: amenitySelect },
    },
  },
} satisfies Prisma.RoomSelect;

export const roomDetailSelect = {
  id: true,
  name: true,
  description: true,
  capacity: true,
  pricePerHour: true,
  status: true,
  images: {
    select: imageSelect,
    orderBy: imageOrderBy,
  },
  amenities: {
    select: {
      amenity: { select: amenitySelect },
    },
  },
} satisfies Prisma.RoomSelect;

export type RoomListRecord = Prisma.RoomGetPayload<{
  select: typeof roomListSelect;
}>;

export type RoomDetailRecord = Prisma.RoomGetPayload<{
  select: typeof roomDetailSelect;
}>;

export type SelectedRoomImage = RoomDetailRecord['images'][number];
export type SelectedRoomAmenity = RoomDetailRecord['amenities'][number];

export interface CreateRoomImageInput {
  imageUrl: string;
  isPrimary: boolean;
}

export interface CreateRoomRepoInput {
  name: string;
  description?: string | null;
  capacity: number;
  pricePerHour: string;
  amenityIds?: string[];
  images?: CreateRoomImageInput[];
}

export interface UpdateRoomRepoInput {
  name?: string;
  description?: string | null;
  capacity?: number;
  pricePerHour?: string;
  amenityIds?: string[];
  images?: CreateRoomImageInput[];
  status?: RoomStatus;
  acknowledgeFutureBookings?: boolean;
  /** Admin performing the update; a real status change is audited in the same transaction. */
  auditActor?: AuditActor;
}

export interface LockedRoomRecord {
  id: string;
  name: string;
  status: RoomStatus;
  pricePerHour: Prisma.Decimal;
}

export async function lockRoomRow(
  tx: Prisma.TransactionClient,
  roomId: string,
): Promise<LockedRoomRecord> {
  const rows = await tx.$queryRaw<
    Array<{
      id: string;
      name: string;
      status: RoomStatus;
      price_per_hour: Prisma.Decimal | string | number;
    }>
  >(Prisma.sql`SELECT id, name, status, price_per_hour FROM rooms WHERE id = ${roomId} FOR UPDATE`);

  if (!rows || rows.length === 0) {
    throw new AppError('ROOM_NOT_FOUND', 'Không tìm thấy phòng', 404);
  }

  const row = rows[0];
  return {
    id: row.id,
    name: row.name,
    status: row.status,
    pricePerHour: new Prisma.Decimal(row.price_per_hour),
  };
}

export interface AppendRoomImageItem {
  imageUrl: string;
  publicId: string;
}

export interface UpdateRoomRepoResult {
  record: RoomDetailRecord;
  removedPublicIds: string[];
}

export interface RoomAvailabilityRecord {
  id: string;
  status: RoomStatus;
  bookings: Array<{
    startTime: Date;
    endTime: Date;
  }>;
  closures?: Array<{
    startTime: Date;
    endTime: Date;
    reason: string;
  }>;
}

export interface RoomRepositoryContract {
  findManyAndCount(filter: FindRoomsFilter): Promise<[number, RoomListRecord[]]>;
  findById(id: string): Promise<RoomDetailRecord | null>;
  createWithRelations(data: CreateRoomRepoInput): Promise<RoomDetailRecord>;
  updateWithRelations(id: string, data: UpdateRoomRepoInput): Promise<UpdateRoomRepoResult>;
  appendImages(id: string, images: AppendRoomImageItem[]): Promise<RoomDetailRecord>;
  findAvailabilityById(
    id: string,
    dayStart: Date,
    dayEnd: Date,
  ): Promise<RoomAvailabilityRecord | null>;
}

export function isRoomNameConflictError(err: unknown): boolean {
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
    const target = err.meta?.target;
    if (typeof target === 'string') {
      const lower = target.toLowerCase();
      return lower.includes('rooms_name_key') || lower === 'name' || lower.endsWith('.name');
    }
    if (Array.isArray(target)) {
      return target.some(
        (t) =>
          typeof t === 'string' &&
          (t.toLowerCase() === 'name' ||
            t.toLowerCase().includes('rooms_name_key') ||
            t.toLowerCase().endsWith('.name')),
      );
    }
  }
  return false;
}

const SORT_ORDER_MAP: Record<RoomSortOption, Prisma.RoomOrderByWithRelationInput[]> = {
  price_asc: [{ pricePerHour: 'asc' }, { id: 'asc' }],
  price_desc: [{ pricePerHour: 'desc' }, { id: 'asc' }],
  capacity_asc: [{ capacity: 'asc' }, { id: 'asc' }],
  capacity_desc: [{ capacity: 'desc' }, { id: 'asc' }],
  newest: [{ createdAt: 'desc' }, { id: 'asc' }],
};

export class RoomRepository implements RoomRepositoryContract {
  buildWhere(filter: FindRoomsFilter): Prisma.RoomWhereInput {
    const where: Prisma.RoomWhereInput = {};

    if (filter.q) {
      where.name = {
        contains: escapeMysqlLike(filter.q),
      };
    }

    if (filter.capacity !== undefined) {
      where.capacity = { gte: filter.capacity };
    }

    if (filter.minPrice !== undefined || filter.maxPrice !== undefined) {
      where.pricePerHour = {
        ...(filter.minPrice !== undefined ? { gte: filter.minPrice } : {}),
        ...(filter.maxPrice !== undefined ? { lte: filter.maxPrice } : {}),
      };
    }

    if (filter.amenityIds && filter.amenityIds.length > 0) {
      where.AND = filter.amenityIds.map((amenityId) => ({
        amenities: {
          some: {
            amenityId,
          },
        },
      }));
    }

    if (filter.startDate && filter.endDate) {
      if (filter.status !== undefined && filter.status !== RoomStatus.AVAILABLE) {
        // Non-AVAILABLE rooms can never satisfy a slot availability search
        where.id = { in: [] };
      } else {
        where.status = RoomStatus.AVAILABLE;
      }
    } else if (filter.status !== undefined) {
      where.status = filter.status;
    } else if (!filter.includeArchived) {
      where.status = { not: RoomStatus.ARCHIVED };
    }

    if (filter.startDate && filter.endDate) {
      where.bookings = {
        none: {
          status: { in: [...BLOCKING_BOOKING_STATUSES] },
          startTime: { lt: filter.endDate },
          endTime: { gt: filter.startDate },
        },
      };
      where.closures = {
        none: {
          startTime: { lt: filter.endDate },
          endTime: { gt: filter.startDate },
        },
      };
    }

    return where;
  }

  async findManyAndCount(filter: FindRoomsFilter): Promise<[number, RoomListRecord[]]> {
    if (filter.startDate && filter.endDate) {
      const facilityWideClosure = prisma.closure?.findFirst
        ? await prisma.closure.findFirst({
            where: {
              roomId: null,
              startTime: { lt: filter.endDate },
              endTime: { gt: filter.startDate },
            },
            select: { id: true },
          })
        : null;
      if (facilityWideClosure) {
        return [0, []];
      }
    }

    const where = this.buildWhere(filter);
    const skip = (filter.page - 1) * filter.limit;
    const take = filter.limit;

    const orderBy = (filter.sort && SORT_ORDER_MAP[filter.sort]) || SORT_ORDER_MAP.newest;

    return Promise.all([
      prisma.room.count({ where }),
      prisma.room.findMany({
        where,
        skip,
        take,
        orderBy,
        select: roomListSelect,
      }),
    ]);
  }

  async findById(id: string): Promise<RoomDetailRecord | null> {
    return prisma.room.findUnique({
      where: { id },
      select: roomDetailSelect,
    });
  }

  async findAvailabilityById(
    id: string,
    dayStart: Date,
    dayEnd: Date,
  ): Promise<RoomAvailabilityRecord | null> {
    const [room, closures] = await Promise.all([
      prisma.room.findUnique({
        where: { id },
        select: {
          id: true,
          status: true,
          bookings: {
            where: {
              status: { in: [...BLOCKING_BOOKING_STATUSES] },
              startTime: { lt: dayEnd },
              endTime: { gt: dayStart },
            },
            select: {
              startTime: true,
              endTime: true,
            },
          },
        },
      }),
      prisma.closure?.findMany
        ? prisma.closure.findMany({
            where: {
              OR: [{ roomId: null }, { roomId: id }],
              startTime: { lt: dayEnd },
              endTime: { gt: dayStart },
            },
            orderBy: [{ startTime: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
            select: {
              startTime: true,
              endTime: true,
              reason: true,
            },
          })
        : Promise.resolve([]),
    ]);

    if (!room) return null;

    return {
      id: room.id,
      status: room.status,
      bookings: room.bookings,
      closures,
    };
  }

  async createWithRelations(data: CreateRoomRepoInput): Promise<RoomDetailRecord> {
    return prisma.$transaction(async (tx) => {
      const trimmedName = data.name.trim();

      if (data.amenityIds && data.amenityIds.length > 0) {
        const existingAmenities = await tx.amenity.findMany({
          where: { id: { in: data.amenityIds } },
          select: { id: true },
        });
        const foundIds = new Set(existingAmenities.map((a) => a.id));
        const missingIds = data.amenityIds.filter((id) => !foundIds.has(id));
        if (missingIds.length > 0) {
          throw new AppError('INVALID_AMENITY_IDS', 'Một hoặc nhiều tiện ích không tồn tại', 400, {
            missingIds,
          });
        }
      }

      const createdAt = new Date();
      let created: RoomDetailRecord;
      try {
        created = await tx.room.create({
          data: {
            name: trimmedName,
            description: data.description ?? null,
            capacity: data.capacity,
            pricePerHour: new Prisma.Decimal(data.pricePerHour),
            status: RoomStatus.AVAILABLE,
            createdAt,
            statusHistory: {
              create: { status: RoomStatus.AVAILABLE, effectiveAt: createdAt },
            },
            amenities:
              data.amenityIds && data.amenityIds.length > 0
                ? {
                    create: data.amenityIds.map((amenityId) => ({ amenityId })),
                  }
                : undefined,
            images:
              data.images && data.images.length > 0
                ? {
                    create: data.images.map((img) => ({
                      imageUrl: img.imageUrl,
                      isPrimary: img.isPrimary,
                      publicId: null,
                    })),
                  }
                : undefined,
          },
          select: roomDetailSelect,
        });
      } catch (err) {
        if (isRoomNameConflictError(err)) {
          throw new AppError('ROOM_NAME_CONFLICT', 'Tên phòng đã tồn tại', 409, [
            { field: 'name', message: 'Tên phòng đã tồn tại' },
          ]);
        }
        throw err;
      }

      return created;
    });
  }

  async updateWithRelations(id: string, data: UpdateRoomRepoInput): Promise<UpdateRoomRepoResult> {
    return prisma.$transaction(async (tx) => {
      // Lock room row in MySQL with FOR UPDATE to serialize with appendImages and other concurrent room updates
      const lockedRoom = await lockRoomRow(tx, id);
      const capturedNow = new Date();

      // Include ongoing and upcoming blocking bookings when switching to maintenance or archived.
      const isTransitionToMaintenance =
        data.status === RoomStatus.MAINTENANCE && lockedRoom.status !== RoomStatus.MAINTENANCE;
      const isTransitionToArchived =
        data.status === RoomStatus.ARCHIVED && lockedRoom.status !== RoomStatus.ARCHIVED;

      let affectedUserBookingIds: string[] = [];
      if (isTransitionToMaintenance || isTransitionToArchived) {
        const affectedBookings = await tx.booking.findMany({
          where: {
            roomId: id,
            status: { in: [...BLOCKING_BOOKING_STATUSES] },
            endTime: { gt: capturedNow },
          },
          orderBy: { startTime: 'asc' },
          select: {
            id: true,
            userId: true,
            bookingCode: true,
            startTime: true,
            endTime: true,
          },
        });

        if (affectedBookings.length > 0 && !data.acknowledgeFutureBookings) {
          throw new AppError(
            'ROOM_HAS_FUTURE_BOOKINGS',
            'Phòng có booking đang diễn ra hoặc sắp tới; các booking phải được xử lý thủ công',
            409,
            {
              // Preserve the existing API field name for compatibility.
              futureBookingCount: affectedBookings.length,
              bookings: affectedBookings.map((b) => ({
                bookingCode: b.bookingCode,
                startTime: b.startTime.toISOString(),
                endTime: b.endTime.toISOString(),
              })),
            },
          );
        }

        affectedUserBookingIds = affectedBookings
          .filter((b): b is typeof b & { id: string; userId: string } => {
            return typeof b.id === 'string' && typeof b.userId === 'string';
          })
          .map((b) => b.id);
      }

      if (data.amenityIds && data.amenityIds.length > 0) {
        const existingAmenities = await tx.amenity.findMany({
          where: { id: { in: data.amenityIds } },
          select: { id: true },
        });
        const foundIds = new Set(existingAmenities.map((a) => a.id));
        const missingIds = data.amenityIds.filter((aid) => !foundIds.has(aid));
        if (missingIds.length > 0) {
          throw new AppError('INVALID_AMENITY_IDS', 'Một hoặc nhiều tiện ích không tồn tại', 400, {
            missingIds,
          });
        }
      }

      const scalarUpdate: Prisma.RoomUpdateInput = {};
      if (data.name !== undefined) {
        scalarUpdate.name = data.name.trim();
      }
      if (data.description !== undefined) scalarUpdate.description = data.description;
      if (data.capacity !== undefined) scalarUpdate.capacity = data.capacity;
      if (data.pricePerHour !== undefined) {
        scalarUpdate.pricePerHour = new Prisma.Decimal(data.pricePerHour);
      }
      let statusEffectiveAt: Date | null = null;
      if (data.status !== undefined) {
        scalarUpdate.status = data.status;
        if (data.status !== lockedRoom.status) {
          const latestHistory = await tx.roomStatusHistory.findFirst({
            where: { roomId: id },
            orderBy: { effectiveAt: 'desc' },
            select: { effectiveAt: true },
          });
          // Preserve transition order even when serialized updates share one millisecond.
          const effectiveAt = new Date(
            Math.max(capturedNow.getTime(), (latestHistory?.effectiveAt.getTime() ?? -1) + 1),
          );
          statusEffectiveAt = effectiveAt;
          scalarUpdate.statusHistory = { create: { status: data.status, effectiveAt } };
        }
      }

      if (Object.keys(scalarUpdate).length > 0) {
        try {
          await tx.room.update({
            where: { id },
            data: scalarUpdate,
          });
        } catch (err) {
          if (isRoomNameConflictError(err)) {
            throw new AppError('ROOM_NAME_CONFLICT', 'Tên phòng đã tồn tại', 409, [
              { field: 'name', message: 'Tên phòng đã tồn tại' },
            ]);
          }
          throw err;
        }
      }

      if (data.auditActor && data.status !== undefined && data.status !== lockedRoom.status) {
        await recordAuditEvent(tx, {
          actor: data.auditActor,
          action: 'ROOM_STATUS_CHANGED',
          entityType: 'ROOM',
          entityId: id,
          before: { status: lockedRoom.status },
          after: {
            status: data.status,
            acknowledgeFutureBookings: data.acknowledgeFutureBookings === true,
          },
        });
      }

      if (
        (isTransitionToMaintenance || isTransitionToArchived) &&
        data.acknowledgeFutureBookings &&
        statusEffectiveAt &&
        data.status
      ) {
        await enqueueBookingUnavailableEmails(
          tx,
          affectedUserBookingIds,
          `room_status:${data.status}:${statusEffectiveAt.toISOString()}`,
        );
      }

      if (data.amenityIds !== undefined) {
        await tx.roomAmenity.deleteMany({
          where: { roomId: id },
        });
        if (data.amenityIds.length > 0) {
          await tx.roomAmenity.createMany({
            data: data.amenityIds.map((amenityId) => ({
              roomId: id,
              amenityId,
            })),
          });
        }
      }

      let removedPublicIds: string[] = [];
      if (data.images !== undefined) {
        const existingImages = await tx.roomImage.findMany({
          where: { roomId: id },
          select: { id: true, imageUrl: true, publicId: true, isPrimary: true },
        });

        const newImages = data.images;
        const newUrlSet = new Set(newImages.map((img) => img.imageUrl));

        // 1. Delete images that are no longer in newImages
        const toDelete = existingImages.filter((img) => !newUrlSet.has(img.imageUrl));
        removedPublicIds = toDelete
          .map((img) => img.publicId)
          .filter((pid): pid is string => Boolean(pid));

        if (toDelete.length > 0) {
          await tx.roomImage.deleteMany({
            where: { id: { in: toDelete.map((img) => img.id) } },
          });
        }

        // 2. For retained images, update isPrimary if it changed
        for (const existingImg of existingImages) {
          if (newUrlSet.has(existingImg.imageUrl)) {
            const target = newImages.find((img) => img.imageUrl === existingImg.imageUrl)!;
            if (existingImg.isPrimary !== target.isPrimary) {
              await tx.roomImage.update({
                where: { id: existingImg.id },
                data: { isPrimary: target.isPrimary },
              });
            }
          }
        }

        // 3. For newly added images (URL not in existingImages), insert with publicId: null
        const existingUrlSet = new Set(existingImages.map((img) => img.imageUrl));
        const toInsert = newImages.filter((img) => !existingUrlSet.has(img.imageUrl));
        if (toInsert.length > 0) {
          await tx.roomImage.createMany({
            data: toInsert.map((img) => ({
              roomId: id,
              imageUrl: img.imageUrl,
              isPrimary: img.isPrimary,
              publicId: null,
            })),
          });
        }
      }

      const updated = await tx.room.findUnique({
        where: { id },
        select: roomDetailSelect,
      });

      return {
        record: updated!,
        removedPublicIds,
      };
    });
  }

  async appendImages(id: string, images: AppendRoomImageItem[]): Promise<RoomDetailRecord> {
    if (!images || images.length === 0) {
      const existing = await this.findById(id);
      if (!existing) {
        throw new AppError('ROOM_NOT_FOUND', 'Không tìm thấy phòng', 404);
      }
      return existing;
    }

    return prisma.$transaction(async (tx) => {
      // Lock room row in MySQL with FOR UPDATE
      await lockRoomRow(tx, id);

      const existingImages = await tx.roomImage.findMany({
        where: { roomId: id },
        select: { isPrimary: true },
      });
      if (existingImages.length + images.length > MAX_ROOM_IMAGE_FILES) {
        throw new AppError(
          'VALIDATION_ERROR',
          `Mỗi phòng chỉ được có tối đa ${MAX_ROOM_IMAGE_FILES} ảnh`,
          400,
        );
      }
      const hasPrimary = existingImages.some((img) => img.isPrimary);

      // Create new images batch
      await tx.roomImage.createMany({
        data: images.map((img, index) => ({
          roomId: id,
          imageUrl: img.imageUrl,
          publicId: img.publicId,
          isPrimary: !hasPrimary && index === 0,
        })),
      });

      const updated = await tx.room.findUnique({
        where: { id },
        select: roomDetailSelect,
      });

      return updated!;
    });
  }
}

export const roomRepository = new RoomRepository();
