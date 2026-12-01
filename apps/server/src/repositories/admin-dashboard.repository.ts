import { BookingStatus, PaymentStatus, Prisma, RoomStatus } from '@prisma/client';
import prisma from '../utils/prisma.util.js';
import {
  RevenueGroup,
  summarizeRevenueGroups,
  toRevenueGroups,
} from '../utils/booking-revenue.util.js';
import { bookingRepository, NoShowScope } from './booking.repository.js';
import {
  buildPeakHoursMatrix,
  calculateDashboardOccupancy,
  calculateTrendsOccupancy,
  toOccupancyRate,
} from '../utils/dashboard-occupancy.util.js';
import {
  getDayBounds,
  generateAvailabilitySlots,
  BookingInterval,
} from '../utils/room-availability.util.js';
import {
  DashboardDailyTrendPointDto,
  DashboardPeakHoursDto,
  DashboardRoomBreakdownItemDto,
  DashboardRoomScheduleDto,
  DashboardScheduleResponseDto,
  DashboardTrendsSummaryDto,
} from '../types/admin-dashboard.type.js';

export interface DashboardTrendsRawResult {
  summary: DashboardTrendsSummaryDto;
  dailySeries: DashboardDailyTrendPointDto[];
  roomBreakdown: DashboardRoomBreakdownItemDto[];
  peakHours: DashboardPeakHoursDto;
}

interface RawAggregateFields {
  status: BookingStatus;
  paymentStatus: PaymentStatus;
  bookingCount: bigint | number;
  totalAmount: Prisma.Decimal | string | number;
  refundedAmount: Prisma.Decimal | string | number;
}

interface RawDailyAggregateRow extends RawAggregateFields {
  day: string;
}

interface RawRoomAggregateRow extends RawAggregateFields {
  roomId: string;
}

const toRatePercent = (count: number, total: number): number =>
  total > 0 ? Number(((count / total) * 100).toFixed(1)) : 0;

const toRevenueGroup = (row: RawAggregateFields): RevenueGroup => ({
  status: row.status,
  paymentStatus: row.paymentStatus,
  count: Number(row.bookingCount),
  totalAmount: new Prisma.Decimal(String(row.totalAmount ?? 0)),
  refundedAmount: new Prisma.Decimal(String(row.refundedAmount ?? 0)),
});

const countStatusFromGroups = (groups: readonly RevenueGroup[], status: BookingStatus): number =>
  groups.filter((g) => g.status === status).reduce((sum, g) => sum + g.count, 0);

export interface DashboardKpiRawResult {
  totalAvailableRooms: number;
  totalRooms: number;
  todayBookingsCount: number;
  periodBookingsCount: number;
  bookedMinutes: number;
  totalPeriodRoomMinutes: number;
  actualRevenue: string;
  potentialRevenue: string;
  unpaidRevenue: string;
  statusBreakdown: {
    confirmed: number;
    completed: number;
    cancelled: number;
    noShow: number;
  };
  paidBookingsCount: number;
  unpaidBookingsCount: number;
}

export interface AdminDashboardRepositoryContract {
  evaluateNoShowBookings(now?: Date, scope?: NoShowScope): Promise<number>;
  getKpiData(bounds: {
    startDate: Date;
    endDate: Date;
    todayStart: Date;
    todayEnd: Date;
  }): Promise<DashboardKpiRawResult>;
  getTrendsData(bounds: {
    startDate: Date;
    endDate: Date;
    dates: string[];
  }): Promise<DashboardTrendsRawResult>;
  getScheduleData(
    dateStr: string,
    page?: number,
    limit?: number,
  ): Promise<DashboardScheduleResponseDto>;
}

export class AdminDashboardRepository implements AdminDashboardRepositoryContract {
  async evaluateNoShowBookings(now: Date = new Date(), scope?: NoShowScope): Promise<number> {
    return bookingRepository.evaluateNoShowBookings(now, undefined, undefined, scope);
  }

  async getKpiData(bounds: {
    startDate: Date;
    endDate: Date;
    todayStart: Date;
    todayEnd: Date;
  }): Promise<DashboardKpiRawResult> {
    const { startDate, endDate, todayStart, todayEnd } = bounds;

    // One repeatable-read snapshot keeps bookings and inventory consistent during room updates.
    return prisma.$transaction(
      async (tx) => {
        // 1. Count rooms (exclude ARCHIVED rooms from active inventory)
        const [totalRooms, totalAvailableRooms] = await Promise.all([
          tx.room.count({ where: { status: { not: RoomStatus.ARCHIVED } } }),
          tx.room.count({ where: { status: RoomStatus.AVAILABLE } }),
        ]);

        // 2. Count today bookings
        const todayBookingsCount = await tx.booking.count({
          where: {
            startTime: {
              gte: todayStart,
              lt: todayEnd,
            },
          },
        });

        // 3. Revenue & counts follow startTime in [startDate, endDate) for parity with /admin/revenue
        // and CSV export; occupancy keeps overlap intervals over AVAILABLE room-time.
        const revenueWhere: Prisma.BookingWhereInput = {
          startTime: { gte: startDate, lt: endDate },
        };
        const groupRows = await tx.booking.groupBy({
          by: ['status', 'paymentStatus'],
          where: revenueWhere,
          _count: { _all: true },
          _sum: { totalAmount: true, refundedAmount: true },
        });
        const groups = toRevenueGroups(groupRows);
        const revenue = summarizeRevenueGroups(groups);

        const statusBreakdown = {
          confirmed: countStatusFromGroups(groups, BookingStatus.CONFIRMED),
          completed: countStatusFromGroups(groups, BookingStatus.COMPLETED),
          cancelled: countStatusFromGroups(groups, BookingStatus.CANCELLED),
          noShow: countStatusFromGroups(groups, BookingStatus.NO_SHOW),
        };
        const periodBookingsCount = groups.reduce((sum, g) => sum + g.count, 0);

        const occupyingBookings = await tx.booking.findMany({
          where: {
            startTime: { lt: endDate },
            endTime: { gt: startDate },
            status: { in: [BookingStatus.CONFIRMED, BookingStatus.COMPLETED] },
          },
          select: { roomId: true, status: true, startTime: true, endTime: true },
        });

        const rooms = await tx.room.findMany({
          where: { createdAt: { lt: endDate } },
          select: {
            id: true,
            createdAt: true,
            statusHistory: {
              where: { effectiveAt: { lt: endDate } },
              select: { status: true, effectiveAt: true },
              orderBy: { effectiveAt: 'asc' },
            },
          },
        });
        const { bookedMinutes, totalPeriodRoomMinutes } = calculateDashboardOccupancy(
          rooms,
          occupyingBookings,
          startDate,
          endDate,
        );

        return {
          totalAvailableRooms,
          totalRooms,
          todayBookingsCount,
          periodBookingsCount,
          bookedMinutes,
          totalPeriodRoomMinutes,
          actualRevenue: revenue.actualRevenue,
          potentialRevenue: revenue.potentialRevenue,
          unpaidRevenue: revenue.unpaidRevenue,
          statusBreakdown,
          paidBookingsCount: revenue.paidBookings,
          unpaidBookingsCount: revenue.unpaidBookings,
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  async getTrendsData(bounds: {
    startDate: Date;
    endDate: Date;
    dates: string[];
  }): Promise<DashboardTrendsRawResult> {
    const { startDate, endDate, dates } = bounds;

    return prisma.$transaction(
      async (tx) => {
        // Explicit +7h offset avoids NULL from CONVERT_TZ when MySQL lacks timezone tables.
        const [dailyRows, roomRows, occupyingBookings, rooms] = await Promise.all([
          tx.$queryRaw<RawDailyAggregateRow[]>`
            SELECT
              DATE_FORMAT(DATE_ADD(start_time, INTERVAL 7 HOUR), '%Y-%m-%d') AS day,
              status,
              payment_status AS paymentStatus,
              COUNT(*) AS bookingCount,
              COALESCE(SUM(total_amount), 0) AS totalAmount,
              COALESCE(SUM(refunded_amount), 0) AS refundedAmount
            FROM bookings
            WHERE start_time >= ${startDate} AND start_time < ${endDate}
            GROUP BY day, status, payment_status
          `,
          tx.$queryRaw<RawRoomAggregateRow[]>`
            SELECT
              room_id AS roomId,
              status,
              payment_status AS paymentStatus,
              COUNT(*) AS bookingCount,
              COALESCE(SUM(total_amount), 0) AS totalAmount,
              COALESCE(SUM(refunded_amount), 0) AS refundedAmount
            FROM bookings
            WHERE start_time >= ${startDate} AND start_time < ${endDate}
            GROUP BY room_id, status, payment_status
          `,
          tx.booking.findMany({
            where: {
              startTime: { lt: endDate },
              endTime: { gt: startDate },
              status: { in: [BookingStatus.CONFIRMED, BookingStatus.COMPLETED] },
            },
            select: { roomId: true, status: true, startTime: true, endTime: true },
          }),
          tx.room.findMany({
            where: {
              OR: [{ createdAt: { lt: endDate } }, { status: { not: RoomStatus.ARCHIVED } }],
            },
            select: {
              id: true,
              name: true,
              status: true,
              createdAt: true,
              statusHistory: {
                where: { effectiveAt: { lt: endDate } },
                select: { status: true, effectiveAt: true },
                orderBy: { effectiveAt: 'asc' },
              },
            },
          }),
        ]);

        const dailyGroups = new Map<string, RevenueGroup[]>();
        const allGroups: RevenueGroup[] = [];
        for (const row of dailyRows) {
          const group = toRevenueGroup(row);
          allGroups.push(group);
          const list = dailyGroups.get(row.day);
          if (list) list.push(group);
          else dailyGroups.set(row.day, [group]);
        }

        const roomGroups = new Map<string, RevenueGroup[]>();
        for (const row of roomRows) {
          const group = toRevenueGroup(row);
          const list = roomGroups.get(row.roomId);
          if (list) list.push(group);
          else roomGroups.set(row.roomId, [group]);
        }

        const totalSummaryRevenue = summarizeRevenueGroups(allGroups);
        const totalBookings = allGroups.reduce((sum, g) => sum + g.count, 0);
        const confirmed = countStatusFromGroups(allGroups, BookingStatus.CONFIRMED);
        const completed = countStatusFromGroups(allGroups, BookingStatus.COMPLETED);
        const cancelled = countStatusFromGroups(allGroups, BookingStatus.CANCELLED);
        const noShow = countStatusFromGroups(allGroups, BookingStatus.NO_SHOW);

        const inventoryRooms = rooms.filter((r) => r.createdAt < endDate);
        const {
          overall: overallOccupancy,
          byDay: dailyOccupancy,
          byRoom: roomOccupancy,
        } = calculateTrendsOccupancy(inventoryRooms, occupyingBookings, startDate, endDate, dates);
        const peakHours = buildPeakHoursMatrix(occupyingBookings, startDate, endDate);

        const dailySeries: DashboardDailyTrendPointDto[] = dates.map((dateStr) => {
          const groups = dailyGroups.get(dateStr) ?? [];
          const rev = summarizeRevenueGroups(groups);
          const occ = dailyOccupancy.get(dateStr) ?? { bookedMinutes: 0, totalRoomMinutes: 0 };
          return {
            date: dateStr,
            actualRevenue: rev.actualRevenue,
            bookings: groups.reduce((sum, g) => sum + g.count, 0),
            occupancyRate: toOccupancyRate(occ.bookedMinutes, occ.totalRoomMinutes),
            bookedMinutes: occ.bookedMinutes,
            totalRoomMinutes: occ.totalRoomMinutes,
            cancelled: countStatusFromGroups(groups, BookingStatus.CANCELLED),
            noShow: countStatusFromGroups(groups, BookingStatus.NO_SHOW),
          };
        });

        const roomBreakdown: DashboardRoomBreakdownItemDto[] = [];
        for (const room of rooms) {
          const groups = roomGroups.get(room.id) ?? [];
          const bookings = groups.reduce((sum, g) => sum + g.count, 0);
          const occ = roomOccupancy.get(room.id) ?? { bookedMinutes: 0, totalRoomMinutes: 0 };
          // Exclude archived rooms that had neither inventory time nor bookings in the period.
          if (room.status === RoomStatus.ARCHIVED && bookings === 0 && occ.totalRoomMinutes === 0) {
            continue;
          }
          const rev = summarizeRevenueGroups(groups);
          roomBreakdown.push({
            roomId: room.id,
            roomName: room.name,
            status: room.status,
            bookings,
            actualRevenue: rev.actualRevenue,
            occupancyRate: toOccupancyRate(occ.bookedMinutes, occ.totalRoomMinutes),
            bookedMinutes: occ.bookedMinutes,
            totalRoomMinutes: occ.totalRoomMinutes,
            cancelled: countStatusFromGroups(groups, BookingStatus.CANCELLED),
            noShow: countStatusFromGroups(groups, BookingStatus.NO_SHOW),
          });
        }

        roomBreakdown.sort((a, b) => {
          const revDiff = new Prisma.Decimal(b.actualRevenue).cmp(
            new Prisma.Decimal(a.actualRevenue),
          );
          if (revDiff !== 0) return revDiff;
          return a.roomName.localeCompare(b.roomName, 'vi');
        });

        return {
          summary: {
            totalBookings,
            actualRevenue: totalSummaryRevenue.actualRevenue,
            potentialRevenue: totalSummaryRevenue.potentialRevenue,
            unpaidRevenue: totalSummaryRevenue.unpaidRevenue,
            occupancyRate: toOccupancyRate(
              overallOccupancy.bookedMinutes,
              overallOccupancy.totalRoomMinutes,
            ),
            totalRoomMinutes: overallOccupancy.totalRoomMinutes,
            bookedMinutes: overallOccupancy.bookedMinutes,
            confirmed,
            completed,
            cancelled,
            noShow,
            cancelRate: toRatePercent(cancelled, totalBookings),
            noShowRate: toRatePercent(noShow, totalBookings),
          },
          dailySeries,
          roomBreakdown,
          peakHours,
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  async getScheduleData(
    dateStr: string,
    page = 1,
    limit = 20,
  ): Promise<DashboardScheduleResponseDto> {
    const { dayStart, dayEnd } = getDayBounds(dateStr);

    // Whole-catalog counts for the KPI card; the room list itself is paginated.
    const statusCounts = await prisma.room.groupBy({
      by: ['status'],
      where: { status: { not: RoomStatus.ARCHIVED } },
      _count: { _all: true },
    });
    const countOf = (status: RoomStatus) =>
      statusCounts.find((row) => row.status === status)?._count._all ?? 0;
    const total = statusCounts.reduce((sum, row) => sum + row._count._all, 0);
    const rooms = await prisma.room.findMany({
      where: { status: { not: RoomStatus.ARCHIVED } },
      skip: (page - 1) * limit,
      take: limit,
      select: {
        id: true,
        name: true,
        capacity: true,
        pricePerHour: true,
        status: true,
        bookings: {
          where: {
            status: { in: [BookingStatus.CONFIRMED, BookingStatus.COMPLETED] },
            startTime: { lt: dayEnd },
            endTime: { gt: dayStart },
          },
          select: {
            id: true,
            bookingCode: true,
            startTime: true,
            endTime: true,
            status: true,
            guestName: true,
            user: {
              select: {
                fullName: true,
              },
            },
          },
          orderBy: {
            startTime: 'asc',
          },
        },
      },
      // id breaks name ties so pages never overlap or skip a room.
      orderBy: [{ status: 'asc' }, { name: 'asc' }, { id: 'asc' }],
    });

    const roomIds = rooms.map((r) => r.id);
    const closures =
      roomIds.length > 0 && prisma.closure?.findMany
        ? await prisma.closure.findMany({
            where: {
              OR: [{ roomId: null }, { roomId: { in: roomIds } }],
              startTime: { lt: dayEnd },
              endTime: { gt: dayStart },
            },
            orderBy: [{ startTime: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
            select: {
              roomId: true,
              startTime: true,
              endTime: true,
              reason: true,
            },
          })
        : [];

    const roomDtos: DashboardRoomScheduleDto[] = rooms.map((room) => {
      const isMaintenance = room.status === RoomStatus.MAINTENANCE;

      const blockingIntervals: BookingInterval[] = room.bookings.map((b) => ({
        startTime: b.startTime,
        endTime: b.endTime,
      }));

      const roomClosures = closures.filter((c) => c.roomId === null || c.roomId === room.id);

      const slots = isMaintenance
        ? []
        : generateAvailabilitySlots(dayStart, dayEnd, blockingIntervals, roomClosures);

      const bookings = room.bookings.map((b) => ({
        id: b.id,
        bookingCode: b.bookingCode,
        startTime: b.startTime,
        endTime: b.endTime,
        status: b.status,
        customerName: b.user?.fullName || b.guestName || 'Khách vãng lai',
      }));

      return {
        id: room.id,
        name: room.name,
        capacity: room.capacity,
        pricePerHour: room.pricePerHour.toString(),
        status: room.status,
        slots,
        bookings,
      };
    });

    return {
      date: dateStr,
      rooms: roomDtos,
      summary: {
        totalRooms: total,
        availableRooms: countOf(RoomStatus.AVAILABLE),
        maintenanceRooms: countOf(RoomStatus.MAINTENANCE),
      },
      pagination: {
        page,
        limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / limit),
      },
    };
  }
}

export const adminDashboardRepository = new AdminDashboardRepository();
