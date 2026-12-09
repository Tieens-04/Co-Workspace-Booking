import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { BookingStatus, PaymentStatus, Prisma, RoomStatus } from '@prisma/client';
import prisma from '../utils/prisma.util.js';
import { AdminDashboardRepository } from '../repositories/admin-dashboard.repository.js';
import { adminDashboardService } from '../services/admin-dashboard.service.js';
import { bookingRepository } from '../repositories/booking.repository.js';
import { adminReportService } from '../services/admin-report.service.js';
import { roomRepository } from '../repositories/room.repository.js';

const roomIds: string[] = [];
const prefix = `cwb42_${randomUUID()}`;
const start = new Date('2026-10-13T17:00:00Z');
const at = (hours: number) => new Date(start.getTime() + hours * 3600000);
const read = () =>
  new AdminDashboardRepository().getKpiData({
    startDate: start,
    endDate: at(24),
    todayStart: start,
    todayEnd: at(24),
  });

async function createRoom(
  status: RoomStatus,
  createdAt: Date,
  events: Array<{ status: RoomStatus; effectiveAt: Date }>,
  nameSuffix?: string,
) {
  const room = await prisma.room.create({
    data: {
      name: nameSuffix ? `${prefix}_${nameSuffix}` : prefix,
      capacity: 4,
      pricePerHour: '100',
      status,
      createdAt,
      statusHistory: { create: events },
    },
  });
  roomIds.push(room.id);
  return room;
}

async function createBooking(roomId: string, from: number, to: number) {
  return prisma.booking.create({
    data: {
      roomId,
      bookingCode: `CS-20261014-${randomUUID()}`,
      startTime: at(from),
      endTime: at(to),
      status: BookingStatus.COMPLETED,
      paymentStatus: PaymentStatus.PAID,
      totalAmount: '100',
    },
  });
}

afterEach(async () => {
  await prisma.booking.deleteMany({ where: { roomId: { in: roomIds } } });
  await prisma.room.deleteMany({ where: { id: { in: roomIds } } });
  roomIds.length = 0;
});
afterAll(async () => {
  await prisma.$disconnect();
});

describe('Dashboard occupancy with real MySQL inventory', () => {
  it('clips both sides to availability and retains revenue for maintenance bookings', async () => {
    const baseline = await read();
    const room = await createRoom(RoomStatus.MAINTENANCE, start, [
      { status: RoomStatus.AVAILABLE, effectiveAt: start },
      { status: RoomStatus.MAINTENANCE, effectiveAt: at(9) },
    ]);
    await createBooking(room.id, 8, 10);
    const result = await read();
    expect(result.totalPeriodRoomMinutes - baseline.totalPeriodRoomMinutes).toBe(540);
    expect(result.bookedMinutes - baseline.bookedMinutes).toBe(60);
    expect(Number(result.actualRevenue) - Number(baseline.actualRevenue)).toBe(100);
    expect(result.periodBookingsCount - baseline.periodBookingsCount).toBe(1);
  });

  it('adds only half a day for a room created at midday', async () => {
    const baseline = await read();
    const room = await createRoom(RoomStatus.AVAILABLE, at(12), [
      { status: RoomStatus.AVAILABLE, effectiveAt: at(12) },
    ]);
    await createBooking(room.id, 13, 15);
    const result = await read();
    expect(result.totalPeriodRoomMinutes - baseline.totalPeriodRoomMinutes).toBe(720);
    expect(result.bookedMinutes - baseline.bookedMinutes).toBe(120);
  });

  it('adds zero occupancy for a fully maintained room with a paid booking', async () => {
    const baseline = await read();
    const room = await createRoom(RoomStatus.MAINTENANCE, start, [
      { status: RoomStatus.MAINTENANCE, effectiveAt: start },
    ]);
    await createBooking(room.id, 8, 10);
    const result = await read();
    expect(result.totalPeriodRoomMinutes).toBe(baseline.totalPeriodRoomMinutes);
    expect(result.bookedMinutes).toBe(baseline.bookedMinutes);
    expect(Number(result.actualRevenue) - Number(baseline.actualRevenue)).toBe(100);
  });

  it('does not rewrite past occupancy on maintenance/reopening or duplicate same-state events', async () => {
    const room = await createRoom(RoomStatus.AVAILABLE, start, [
      { status: RoomStatus.AVAILABLE, effectiveAt: start },
    ]);
    await createBooking(room.id, 8, 10);
    const before = await read();
    await roomRepository.updateWithRelations(room.id, { status: RoomStatus.MAINTENANCE });
    await roomRepository.updateWithRelations(room.id, { status: RoomStatus.MAINTENANCE });
    await roomRepository.updateWithRelations(room.id, { status: RoomStatus.AVAILABLE });
    const after = await read();
    expect(after.bookedMinutes).toBe(before.bookedMinutes);
    expect(after.totalPeriodRoomMinutes).toBe(before.totalPeriodRoomMinutes);
    const history = await prisma.roomStatusHistory.findMany({
      where: { roomId: room.id },
      orderBy: { effectiveAt: 'asc' },
    });
    expect(history.map((event) => event.status)).toEqual([
      RoomStatus.AVAILABLE,
      RoomStatus.MAINTENANCE,
      RoomStatus.AVAILABLE,
    ]);
    expect(history[2].effectiveAt.getTime()).toBeGreaterThan(history[1].effectiveAt.getTime());
  });

  it('writes initial history when creating via the room repository', async () => {
    const room = await roomRepository.createWithRelations({
      name: prefix,
      capacity: 4,
      pricePerHour: '100',
    });
    roomIds.push(room.id);
    const persisted = await prisma.room.findUniqueOrThrow({
      where: { id: room.id },
      include: { statusHistory: true },
    });
    expect(persisted.statusHistory).toHaveLength(1);
    expect(persisted.statusHistory[0].status).toBe(RoomStatus.AVAILABLE);
    expect(persisted.statusHistory[0].effectiveAt).toEqual(persisted.createdAt);
  });

  it('returns zero inventory and occupied minutes before any room exists', async () => {
    const result = await new AdminDashboardRepository().getKpiData({
      startDate: new Date('1000-01-01T00:00:00Z'),
      endDate: new Date('1000-01-02T00:00:00Z'),
      todayStart: start,
      todayEnd: at(24),
    });
    expect(result.bookedMinutes).toBe(0);
    expect(result.totalPeriodRoomMinutes).toBe(0);
  });

  it('excludes room from totalRooms and excludes archived interval from occupancy (AC5)', async () => {
    const repo = new AdminDashboardRepository();
    const baseline = await read();
    const baselineSchedule = await repo.getScheduleData('2026-10-14', 1, 100);

    // Create room archived at hour 6 (available hours 0-6 = 360 mins)
    const room = await createRoom(RoomStatus.ARCHIVED, start, [
      { status: RoomStatus.AVAILABLE, effectiveAt: start },
      { status: RoomStatus.ARCHIVED, effectiveAt: at(6) },
    ]);
    // Booking within the available window (hours 2 to 4 = 120 mins)
    await createBooking(room.id, 2, 4);

    const [result, afterSchedule] = await Promise.all([
      read(),
      repo.getScheduleData('2026-10-14', 1, 100),
    ]);

    // Denominator should only grow by 360 minutes (the 18 hours when ARCHIVED are excluded)
    expect(result.totalPeriodRoomMinutes - baseline.totalPeriodRoomMinutes).toBe(360);
    // Booked minutes should grow by 120 minutes
    expect(result.bookedMinutes - baseline.bookedMinutes).toBe(120);
    // Revenue is still counted
    expect(Number(result.actualRevenue) - Number(baseline.actualRevenue)).toBe(100);
    // Total rooms count in schedule summary excludes ARCHIVED room
    expect(afterSchedule.summary.totalRooms).toBe(baselineSchedule.summary.totalRooms);
  });

  it('formats room pricePerHour with two decimals in getScheduleData', async () => {
    const room = await createRoom(RoomStatus.AVAILABLE, start, [
      { status: RoomStatus.AVAILABLE, effectiveAt: start },
    ]);
    const schedule = await new AdminDashboardRepository().getScheduleData('2026-10-14', 1, 100);
    const created = schedule.rooms.find((r) => r.id === room.id);
    expect(created).toBeDefined();
    expect(created!.pricePerHour).toBe('100.00');
  });

  it('matches /admin/revenue and revenue.csv across refunds, paid NO_SHOW, maintenance, and archived rooms', async () => {
    // Isolate test in a far-future month (2034-06) so existing DB data never interferes.
    const rangeStartStr = '2034-06-01';
    const rangeEndStr = '2034-06-03';
    const d1 = new Date('2034-05-31T17:00:00.000Z'); // 2034-06-01 00:00 VN (Thu)
    const d2 = new Date('2034-06-01T17:00:00.000Z'); // 2034-06-02 00:00 VN (Fri)
    const d3 = new Date('2034-06-02T17:00:00.000Z'); // 2034-06-03 00:00 VN (Sat)

    const activeRoom = await createRoom(
      RoomStatus.MAINTENANCE,
      d1,
      [
        { status: RoomStatus.AVAILABLE, effectiveAt: d1 },
        { status: RoomStatus.MAINTENANCE, effectiveAt: d2 },
      ],
      'active',
    );
    const idleAvailableRoom = await createRoom(
      RoomStatus.AVAILABLE,
      d1,
      [{ status: RoomStatus.AVAILABLE, effectiveAt: d1 }],
      'idle_avail',
    );
    const overnightRoom = await createRoom(
      RoomStatus.AVAILABLE,
      d1,
      [{ status: RoomStatus.AVAILABLE, effectiveAt: d1 }],
      'overnight',
    );
    const archivedWithHistory = await createRoom(
      RoomStatus.ARCHIVED,
      d1,
      [
        { status: RoomStatus.AVAILABLE, effectiveAt: d1 },
        { status: RoomStatus.ARCHIVED, effectiveAt: new Date(d1.getTime() + 6 * 3_600_000) },
      ],
      'archived_hist',
    );
    const archivedNoHistory = await createRoom(
      RoomStatus.ARCHIVED,
      d3,
      [{ status: RoomStatus.ARCHIVED, effectiveAt: d3 }],
      'archived_empty',
    );

    const addBooking = (
      roomId: string,
      startTime: Date,
      endTime: Date,
      status: BookingStatus,
      paymentStatus: PaymentStatus,
      totalAmount: string,
      refundedAmount = '0.00',
    ) =>
      prisma.booking.create({
        data: {
          roomId,
          bookingCode: `CS-20340601-${randomUUID()}`,
          startTime,
          endTime,
          status,
          paymentStatus,
          totalAmount: new Prisma.Decimal(totalAmount),
          refundedAmount: new Prisma.Decimal(refundedAmount),
          attendanceTrackingEnabled: false,
        },
      });

    // Day 1 (2034-06-01):
    // 1. COMPLETED + PARTIALLY_REFUNDED: 300k - 100k = 200k actual, occupies 2h (08:00-10:00 VN)
    await addBooking(
      activeRoom.id,
      new Date('2034-06-01T01:00:00.000Z'),
      new Date('2034-06-01T03:00:00.000Z'),
      BookingStatus.COMPLETED,
      PaymentStatus.PARTIALLY_REFUNDED,
      '300000.00',
      '100000.00',
    );
    // 2. NO_SHOW + PAID: 150k actual, 0 occupancy
    await addBooking(
      activeRoom.id,
      new Date('2034-06-01T04:00:00.000Z'),
      new Date('2034-06-01T05:00:00.000Z'),
      BookingStatus.NO_SHOW,
      PaymentStatus.PAID,
      '150000.00',
    );
    // 3. COMPLETED + REFUNDED (100%): 100k - 100k = 0 actual, occupies 1h (13:00-14:00 VN)
    await addBooking(
      activeRoom.id,
      new Date('2034-06-01T06:00:00.000Z'),
      new Date('2034-06-01T07:00:00.000Z'),
      BookingStatus.COMPLETED,
      PaymentStatus.REFUNDED,
      '100000.00',
      '100000.00',
    );
    // 4. CONFIRMED + UNPAID on archived room during its available window (02:00-04:00 VN)
    await addBooking(
      archivedWithHistory.id,
      new Date('2034-05-31T19:00:00.000Z'),
      new Date('2034-05-31T21:00:00.000Z'),
      BookingStatus.CONFIRMED,
      PaymentStatus.UNPAID,
      '200000.00',
    );
    // 5. Overnight CONFIRMED + PAID spanning VN midnight (23:30 Day 1 .. 00:30 Day 2 VN)
    await addBooking(
      overnightRoom.id,
      new Date('2034-06-01T16:30:00.000Z'),
      new Date('2034-06-01T17:30:00.000Z'),
      BookingStatus.CONFIRMED,
      PaymentStatus.PAID,
      '50000.00',
    );

    // Day 2 (2034-06-02):
    // 6. CANCELLED + UNPAID: 0 actual, 0 unpaid, 0 occupancy
    await addBooking(
      activeRoom.id,
      new Date('2034-06-02T02:00:00.000Z'),
      new Date('2034-06-02T03:00:00.000Z'),
      BookingStatus.CANCELLED,
      PaymentStatus.UNPAID,
      '120000.00',
    );
    // 7. CANCELLED + PAID: 80k actual, 0 occupancy
    await addBooking(
      activeRoom.id,
      new Date('2034-06-02T04:00:00.000Z'),
      new Date('2034-06-02T05:00:00.000Z'),
      BookingStatus.CANCELLED,
      PaymentStatus.PAID,
      '80000.00',
    );

    // Day 3 (2034-06-03):
    // 8. Starts exactly at 00:00 VN (2034-06-02T17:00:00Z): 100k actual, occupies 60m Day 3
    await addBooking(
      overnightRoom.id,
      new Date('2034-06-02T17:00:00.000Z'),
      new Date('2034-06-02T18:00:00.000Z'),
      BookingStatus.COMPLETED,
      PaymentStatus.PAID,
      '100000.00',
    );

    const filter = { period: 'custom' as const, startDate: rangeStartStr, endDate: rangeEndStr };
    const [trends, kpi, revenueReport, csv] = await Promise.all([
      adminDashboardService.getDashboardTrends(filter, d2),
      adminDashboardService.getDashboardKpi(filter, d2),
      bookingRepository.calculateRevenue({ startDate: rangeStartStr, endDate: rangeEndStr }),
      adminReportService.revenueCsv({ startDate: rangeStartStr, endDate: rangeEndStr }),
    ]);

    expect(trends.summary.actualRevenue).toBe('580000.00');
    expect(trends.summary.unpaidRevenue).toBe('200000.00');
    expect(trends.summary.potentialRevenue).toBe('780000.00');
    expect(trends.summary.totalBookings).toBe(8);
    expect(trends.summary.cancelled).toBe(2);
    expect(trends.summary.noShow).toBe(1);
    expect(trends.summary.cancelRate).toBe(25);
    expect(trends.summary.noShowRate).toBe(12.5);

    // Parity with /admin/dashboard/kpi and /admin/revenue
    expect(kpi.actualRevenue).toBe(trends.summary.actualRevenue);
    expect(kpi.potentialRevenue).toBe(trends.summary.potentialRevenue);
    expect(kpi.unpaidRevenue).toBe(trends.summary.unpaidRevenue);
    expect(kpi.periodBookingsCount).toBe(trends.summary.totalBookings);
    expect(revenueReport.actualRevenue).toBe(trends.summary.actualRevenue);
    expect(revenueReport.totalBookings).toBe(trends.summary.totalBookings);

    // Parity with revenue.csv per-day rows and Total row
    const csvLines = csv
      .replace(/^\uFEFF/, '')
      .trim()
      .split('\n');
    const totalLine = csvLines[csvLines.length - 1];
    expect(totalLine).toContain('Tổng,8,');
    expect(totalLine).toContain('580000.00,200000.00,780000.00');

    for (const dayPoint of trends.dailySeries) {
      const csvRow = csvLines.find((line) => line.startsWith(`${dayPoint.date},`));
      expect(csvRow).toBeDefined();
      const cols = csvRow!.split(',');
      expect(Number(cols[1])).toBe(dayPoint.bookings);
      expect(Number(cols[4])).toBe(dayPoint.cancelled);
      expect(cols[5]).toBe(dayPoint.actualRevenue);
    }

    // Daily series: 3 days (Day 1 = 5 bookings & 330m; Day 2 = 2 bookings & 30m overnight; Day 3 = 1 booking & 60m)
    expect(trends.dailySeries).toHaveLength(3);
    expect(trends.dailySeries[0]).toMatchObject({
      date: '2034-06-01',
      actualRevenue: '400000.00',
      bookings: 5,
      noShow: 1,
      cancelled: 0,
      bookedMinutes: 330,
    });
    expect(trends.dailySeries[1]).toMatchObject({
      date: '2034-06-02',
      actualRevenue: '80000.00',
      bookings: 2,
      cancelled: 2,
      bookedMinutes: 30,
    });
    expect(trends.dailySeries[2]).toMatchObject({
      date: '2034-06-03',
      actualRevenue: '100000.00',
      bookings: 1,
      bookedMinutes: 60,
    });

    // Room breakdown includes activeRoom (MAINTENANCE), idleAvailableRoom (0 bookings), overnightRoom, archivedWithHistory; excludes archivedNoHistory
    const breakdownIds = trends.roomBreakdown.map((r) => r.roomId);
    expect(breakdownIds).toContain(activeRoom.id);
    expect(breakdownIds).toContain(idleAvailableRoom.id);
    expect(breakdownIds).toContain(overnightRoom.id);
    expect(breakdownIds).toContain(archivedWithHistory.id);
    expect(breakdownIds).not.toContain(archivedNoHistory.id);

    const idleEntry = trends.roomBreakdown.find((r) => r.roomId === idleAvailableRoom.id);
    expect(idleEntry).toMatchObject({
      status: RoomStatus.AVAILABLE,
      actualRevenue: '0.00',
      bookings: 0,
      bookedMinutes: 0,
      totalRoomMinutes: 4320,
      occupancyRate: 0,
    });

    const activeEntry = trends.roomBreakdown.find((r) => r.roomId === activeRoom.id);
    expect(activeEntry).toMatchObject({
      status: RoomStatus.MAINTENANCE,
      actualRevenue: '430000.00',
      bookings: 5,
      bookedMinutes: 180,
      totalRoomMinutes: 1440,
      occupancyRate: 12.5,
      cancelled: 2,
      noShow: 1,
    });

    // Peak hours: Day 1 (2034-06-01 is Thursday => isoDay 4, index 3) has 08:00..10:00 VN (slots 2..5)
    expect(trends.peakHours.matrix[3][2]).toBe(1);
    expect(trends.peakHours.matrix[3][5]).toBe(1);
    expect(trends.peakHours.matrix[3][6]).toBe(0);
  });
});
