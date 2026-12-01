import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { Role, BookingStatus, RoomStatus } from '@prisma/client';
import app from '../app.js';
import { generateToken } from '../utils/jwt.util.js';
import { adminDashboardService } from '../services/admin-dashboard.service.js';
import {
  buildPeakHoursMatrix,
  calculateDashboardOccupancy,
  calculateTrendsOccupancy,
} from '../utils/dashboard-occupancy.util.js';
import {
  countInclusiveDays,
  getMonthBounds,
  listVietnamDates,
  resolveDashboardRange,
} from '../utils/dashboard-date.util.js';

// Prevent real DB access during unit tests
vi.mock('../utils/prisma.util.js', () => ({ default: {}, prisma: {} }));

const customerToken = generateToken({ sub: 'customer-uuid-1', role: Role.CUSTOMER });
const adminToken = generateToken({ sub: 'admin-uuid-1', role: Role.ADMIN });

describe('Admin Dashboard KPI & Schedule API Unit Tests', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  describe('Authentication and RBAC', () => {
    it('returns 401 UNAUTHORIZED when no token is provided for /dashboard/kpi', async () => {
      const res = await request(app).get('/api/v1/admin/dashboard/kpi');
      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
      expect(res.body.code).toBe('UNAUTHORIZED');
    });

    it('returns 403 FORBIDDEN when CUSTOMER accesses /dashboard/kpi', async () => {
      const res = await request(app)
        .get('/api/v1/admin/dashboard/kpi')
        .set('Authorization', `Bearer ${customerToken}`);
      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
      expect(res.body.code).toBe('FORBIDDEN');
    });

    it('returns 401 UNAUTHORIZED when no token is provided for /dashboard/schedule', async () => {
      const res = await request(app).get('/api/v1/admin/dashboard/schedule');
      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
      expect(res.body.code).toBe('UNAUTHORIZED');
    });

    it('returns 403 FORBIDDEN when CUSTOMER accesses /dashboard/schedule', async () => {
      const res = await request(app)
        .get('/api/v1/admin/dashboard/schedule')
        .set('Authorization', `Bearer ${customerToken}`);
      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
      expect(res.body.code).toBe('FORBIDDEN');
    });
  });

  describe('Query Validation', () => {
    it('returns 400 when date parameter has invalid format', async () => {
      const res = await request(app)
        .get('/api/v1/admin/dashboard/kpi?date=invalid-date')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.code).toBe('VALIDATION_ERROR');
    });

    it('returns 400 when period parameter is invalid', async () => {
      const res = await request(app)
        .get('/api/v1/admin/dashboard/kpi?period=year')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.code).toBe('VALIDATION_ERROR');
    });

    it('returns 400 when schedule date parameter is invalid', async () => {
      const res = await request(app)
        .get('/api/v1/admin/dashboard/schedule?date=2026/10/14')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.code).toBe('VALIDATION_ERROR');
    });
  });

  describe('KPI Endpoint Logic (GET /api/v1/admin/dashboard/kpi)', () => {
    it('returns correct day KPI metrics with actual revenue strictly counting PAID bookings', async () => {
      const mockKpiData = {
        period: {
          type: 'day' as const,
          date: '2026-10-14',
          startDate: '2026-10-13T17:00:00.000Z',
          endDate: '2026-10-14T17:00:00.000Z',
        },
        todayBookingsCount: 5,
        periodBookingsCount: 5,
        occupancyRate: 25.0,
        totalRoomMinutes: 2880,
        bookedMinutes: 720,
        actualRevenue: '500000.00',
        potentialRevenue: '800000.00',
        unpaidRevenue: '300000.00',
        statusBreakdown: {
          confirmed: 3,
          completed: 1,
          cancelled: 1,
          noShow: 0,
        },
        paidBookingsCount: 3,
        unpaidBookingsCount: 1,
      };

      vi.spyOn(adminDashboardService, 'getDashboardKpi').mockResolvedValue(mockKpiData);

      const res = await request(app)
        .get('/api/v1/admin/dashboard/kpi?date=2026-10-14&period=day')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.actualRevenue).toBe('500000.00');
      expect(res.body.data.occupancyRate).toBe(25.0);
      expect(res.body.data.todayBookingsCount).toBe(5);
      expect(res.body.data.period.type).toBe('day');
    });

    it('returns week KPI metrics correctly when period=week is requested', async () => {
      const mockWeekKpiData = {
        period: {
          type: 'week' as const,
          date: '2026-10-14',
          startDate: '2026-10-11T17:00:00.000Z',
          endDate: '2026-10-18T17:00:00.000Z',
        },
        todayBookingsCount: 5,
        periodBookingsCount: 22,
        occupancyRate: 35.5,
        totalRoomMinutes: 20160,
        bookedMinutes: 7156,
        actualRevenue: '2500000.00',
        potentialRevenue: '3200000.00',
        unpaidRevenue: '700000.00',
        statusBreakdown: {
          confirmed: 12,
          completed: 8,
          cancelled: 2,
          noShow: 0,
        },
        paidBookingsCount: 18,
        unpaidBookingsCount: 2,
      };

      vi.spyOn(adminDashboardService, 'getDashboardKpi').mockResolvedValue(mockWeekKpiData);

      const res = await request(app)
        .get('/api/v1/admin/dashboard/kpi?date=2026-10-14&period=week')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.period.type).toBe('week');
      expect(res.body.data.periodBookingsCount).toBe(22);
      expect(res.body.data.actualRevenue).toBe('2500000.00');
    });
  });

  describe('Room Time-Grid Schedule Endpoint (GET /api/v1/admin/dashboard/schedule)', () => {
    it('returns rooms overview with slots and bookings for the requested date', async () => {
      const mockScheduleData = {
        date: '2026-10-14',
        rooms: [
          {
            id: 'room-1',
            name: 'Deluxe Creative Room',
            capacity: 6,
            pricePerHour: '200000.00',
            status: RoomStatus.AVAILABLE,
            slots: [
              {
                startTime: '2026-10-14T02:00:00.000Z',
                endTime: '2026-10-14T02:30:00.000Z',
                status: 'AVAILABLE' as const,
              },
              {
                startTime: '2026-10-14T02:30:00.000Z',
                endTime: '2026-10-14T03:00:00.000Z',
                status: 'BOOKED' as const,
              },
            ],
            bookings: [
              {
                id: 'booking-1',
                bookingCode: 'CS-20261014-ABCD',
                startTime: new Date('2026-10-14T02:30:00.000Z'),
                endTime: new Date('2026-10-14T04:30:00.000Z'),
                status: BookingStatus.CONFIRMED,
                customerName: 'Nguyen Van A',
              },
            ],
          },
          {
            id: 'room-2',
            name: 'Conference Hall',
            capacity: 20,
            pricePerHour: '500000.00',
            status: RoomStatus.MAINTENANCE,
            slots: [],
            bookings: [],
          },
        ],
        summary: { totalRooms: 2, availableRooms: 1, maintenanceRooms: 1 },
        pagination: { page: 1, limit: 20, total: 2, totalPages: 1 },
      };

      const spy = vi
        .spyOn(adminDashboardService, 'getDashboardSchedule')
        .mockResolvedValue(mockScheduleData);

      const res = await request(app)
        .get('/api/v1/admin/dashboard/schedule?date=2026-10-14')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.date).toBe('2026-10-14');
      expect(res.body.data.rooms).toHaveLength(2);
      expect(res.body.data.rooms[0].name).toBe('Deluxe Creative Room');
      expect(res.body.data.rooms[1].status).toBe('MAINTENANCE');
      expect(res.body.data.pagination).toEqual({ page: 1, limit: 20, total: 2, totalPages: 1 });
      // CWB-57: page/limit default to 1/20 when omitted.
      expect(spy).toHaveBeenCalledWith({ date: '2026-10-14', page: 1, limit: 20 });
    });

    it.each(['limit=51', 'limit=0', 'page=0', 'page=abc'])(
      'rejects out-of-range schedule pagination (%s) with 400',
      async (query) => {
        const res = await request(app)
          .get(`/api/v1/admin/dashboard/schedule?${query}`)
          .set('Authorization', `Bearer ${adminToken}`);
        expect(res.status).toBe(400);
        expect(res.body.code).toBe('VALIDATION_ERROR');
      },
    );
  });

  describe('Occupancy Calculation with ARCHIVED Status (AC5)', () => {
    it('excludes room time from denominator during ARCHIVED periods', () => {
      const periodStart = new Date('2026-10-14T00:00:00.000Z');
      const periodEnd = new Date('2026-10-14T10:00:00.000Z'); // 10 hours = 600 minutes
      const roomCreated = new Date('2026-10-01T00:00:00.000Z');

      const room = {
        id: 'room-1',
        createdAt: roomCreated,
        statusHistory: [
          { status: RoomStatus.AVAILABLE, effectiveAt: roomCreated },
          { status: RoomStatus.ARCHIVED, effectiveAt: new Date('2026-10-14T04:00:00.000Z') }, // archived at 04:00
          { status: RoomStatus.AVAILABLE, effectiveAt: new Date('2026-10-14T08:00:00.000Z') }, // unarchived at 08:00
        ],
      };

      // Available intervals within [00:00, 10:00):
      // [00:00, 04:00) = 4 hours = 240 mins
      // [08:00, 10:00) = 2 hours = 120 mins
      // Total available: 360 mins (the 4 hours of ARCHIVED are excluded)
      const booking = {
        roomId: 'room-1',
        status: BookingStatus.CONFIRMED,
        startTime: new Date('2026-10-14T01:00:00.000Z'),
        endTime: new Date('2026-10-14T03:00:00.000Z'), // 2 hours = 120 mins
      };

      const result = calculateDashboardOccupancy([room], [booking], periodStart, periodEnd);

      expect(result.totalPeriodRoomMinutes).toBe(360);
      expect(result.bookedMinutes).toBe(120);
    });
  });

  describe('Trends Endpoint, Validation & Helpers (CWB-103)', () => {
    it('returns 401/403 for /dashboard/trends without admin token', async () => {
      const unauth = await request(app).get('/api/v1/admin/dashboard/trends');
      expect(unauth.status).toBe(401);

      const forbidden = await request(app)
        .get('/api/v1/admin/dashboard/trends')
        .set('Authorization', `Bearer ${customerToken}`);
      expect(forbidden.status).toBe(403);
    });

    it.each([
      'period=custom&startDate=2026-10-01',
      'period=custom&endDate=2026-10-10',
      'period=custom&startDate=2026-10-15&endDate=2026-10-10',
      'period=custom&startDate=2026-01-01&endDate=2026-04-03',
      'period=custom&startDate=2026-02-29&endDate=2026-03-01',
      'period=custom&startDate=2026-04-01&endDate=2026-04-31',
      'period=month&startDate=2026-10-01',
      'period=month&foo=bar',
    ])('rejects invalid range (%s) with 400 on both /trends and /kpi', async (query) => {
      const [trendsRes, kpiRes] = await Promise.all([
        request(app)
          .get(`/api/v1/admin/dashboard/trends?${query}`)
          .set('Authorization', `Bearer ${adminToken}`),
        request(app)
          .get(`/api/v1/admin/dashboard/kpi?${query}`)
          .set('Authorization', `Bearer ${adminToken}`),
      ]);

      expect(trendsRes.status).toBe(400);
      expect(trendsRes.body.code).toBe('VALIDATION_ERROR');
      expect(kpiRes.status).toBe(400);
      expect(kpiRes.body.code).toBe('VALIDATION_ERROR');
    });

    it('accepts inclusive 92-day custom range and month period on /trends and /kpi', async () => {
      const mockTrendPayload = {
        period: {
          type: 'custom' as const,
          date: '2026-04-02',
          startDate: '2025-12-31T17:00:00.000Z',
          endDate: '2026-04-02T17:00:00.000Z',
          rangeStartDate: '2026-01-01',
          rangeEndDate: '2026-04-02',
        },
        summary: {
          totalBookings: 0,
          actualRevenue: '0.00',
          potentialRevenue: '0.00',
          unpaidRevenue: '0.00',
          occupancyRate: 0,
          totalRoomMinutes: 0,
          bookedMinutes: 0,
          confirmed: 0,
          completed: 0,
          cancelled: 0,
          noShow: 0,
          cancelRate: 0,
          noShowRate: 0,
        },
        dailySeries: [],
        roomBreakdown: [],
        peakHours: { days: [1, 2, 3, 4, 5, 6, 7], slots: [], matrix: [], maxCount: 0 },
      };
      const mockKpiPayload = {
        period: mockTrendPayload.period,
        todayBookingsCount: 0,
        periodBookingsCount: 0,
        occupancyRate: 0,
        totalRoomMinutes: 0,
        bookedMinutes: 0,
        actualRevenue: '0.00',
        potentialRevenue: '0.00',
        unpaidRevenue: '0.00',
        statusBreakdown: { confirmed: 0, completed: 0, cancelled: 0, noShow: 0 },
        paidBookingsCount: 0,
        unpaidBookingsCount: 0,
      };
      const trendsSpy = vi
        .spyOn(adminDashboardService, 'getDashboardTrends')
        .mockResolvedValue(mockTrendPayload);
      const kpiSpy = vi
        .spyOn(adminDashboardService, 'getDashboardKpi')
        .mockResolvedValue(mockKpiPayload);

      const [tCustom, tMonth, kMonth, kCustom] = await Promise.all([
        request(app)
          .get(
            '/api/v1/admin/dashboard/trends?period=custom&startDate=2026-01-01&endDate=2026-04-02',
          )
          .set('Authorization', `Bearer ${adminToken}`),
        request(app)
          .get('/api/v1/admin/dashboard/trends?period=month&date=2026-10-14')
          .set('Authorization', `Bearer ${adminToken}`),
        request(app)
          .get('/api/v1/admin/dashboard/kpi?period=month&date=2026-10-14')
          .set('Authorization', `Bearer ${adminToken}`),
        request(app)
          .get('/api/v1/admin/dashboard/kpi?period=custom&startDate=2026-01-01&endDate=2026-04-02')
          .set('Authorization', `Bearer ${adminToken}`),
      ]);

      expect(tCustom.status).toBe(200);
      expect(tMonth.status).toBe(200);
      expect(kMonth.status).toBe(200);
      expect(kCustom.status).toBe(200);
      expect(trendsSpy).toHaveBeenCalledWith({
        period: 'custom',
        startDate: '2026-01-01',
        endDate: '2026-04-02',
      });
      expect(trendsSpy).toHaveBeenCalledWith({ period: 'month', date: '2026-10-14' });
      expect(kpiSpy).toHaveBeenCalledWith({ period: 'month', date: '2026-10-14' });
      expect(kpiSpy).toHaveBeenCalledWith({
        period: 'custom',
        startDate: '2026-01-01',
        endDate: '2026-04-02',
      });
    });

    it('computes month bounds, inclusive day counts, and date lists in Vietnam timezone', () => {
      const febLeap = getMonthBounds('2024-02-15');
      expect(febLeap.startDateStr).toBe('2024-02-01');
      expect(febLeap.endDateStr).toBe('2024-02-29');
      expect(febLeap.monthStart.toISOString()).toBe('2024-01-31T17:00:00.000Z');
      expect(febLeap.monthEnd.toISOString()).toBe('2024-02-29T17:00:00.000Z');
      expect(countInclusiveDays('2026-01-01', '2026-04-02')).toBe(92);
      expect(listVietnamDates('2026-02-27', '2026-03-01')).toEqual([
        '2026-02-27',
        '2026-02-28',
        '2026-03-01',
      ]);

      const resolved = resolveDashboardRange(
        { period: 'month', date: '2026-10-14' },
        new Date('2026-10-14T02:00:00.000Z'),
      );
      expect(resolved.startDateStr).toBe('2026-10-01');
      expect(resolved.endDateStr).toBe('2026-10-31');
    });

    it('computes daily/room occupancy in single pass and 7x30 peak hours matrix with Sunday and out-of-hours bounds', () => {
      const start = new Date('2026-10-11T17:00:00.000Z'); // 2026-10-12 00:00 VN (Monday)
      const end = new Date('2026-10-18T17:00:00.000Z'); // 2026-10-19 00:00 VN (7 days Mon..Sun)
      const room = {
        id: 'room-a',
        createdAt: start,
        statusHistory: [{ status: RoomStatus.AVAILABLE, effectiveAt: start }],
      };
      const bookings = [
        {
          roomId: 'room-a',
          status: BookingStatus.CONFIRMED,
          // Mon 08:00 - 09:00 VN (slots 08:00 and 08:30 -> indices 2, 3)
          startTime: new Date('2026-10-12T01:00:00.000Z'),
          endTime: new Date('2026-10-12T02:00:00.000Z'),
        },
        {
          roomId: 'room-a',
          status: BookingStatus.COMPLETED,
          // Mon 09:00 - 10:00 VN (boundary touching: slots 09:00 and 09:30 -> indices 4, 5)
          startTime: new Date('2026-10-12T02:00:00.000Z'),
          endTime: new Date('2026-10-12T03:00:00.000Z'),
        },
        {
          roomId: 'room-a',
          status: BookingStatus.CONFIRMED,
          // Sun (2026-10-18) 06:00 - 07:30 VN (06:00, 06:30 excluded; 07:00 -> index 0 on isoDay=7)
          startTime: new Date('2026-10-17T23:00:00.000Z'),
          endTime: new Date('2026-10-18T00:30:00.000Z'),
        },
        {
          roomId: 'room-a',
          status: BookingStatus.COMPLETED,
          // Sun (2026-10-18) 21:30 - 23:00 VN (21:30 -> index 29 on isoDay=7; 22:00+ excluded)
          startTime: new Date('2026-10-18T14:30:00.000Z'),
          endTime: new Date('2026-10-18T16:00:00.000Z'),
        },
        {
          roomId: 'room-a',
          status: BookingStatus.CANCELLED,
          startTime: new Date('2026-10-12T01:00:00.000Z'),
          endTime: new Date('2026-10-12T02:00:00.000Z'),
        },
      ];

      const trendsOcc = calculateTrendsOccupancy([room], bookings, start, end, [
        '2026-10-12',
        '2026-10-13',
        '2026-10-14',
        '2026-10-15',
        '2026-10-16',
        '2026-10-17',
        '2026-10-18',
      ]);
      expect(trendsOcc.overall).toEqual({ bookedMinutes: 300, totalRoomMinutes: 7 * 1440 });
      expect(trendsOcc.byDay.get('2026-10-12')).toEqual({
        bookedMinutes: 120,
        totalRoomMinutes: 1440,
      });
      expect(trendsOcc.byDay.get('2026-10-13')).toEqual({
        bookedMinutes: 0,
        totalRoomMinutes: 1440,
      });
      expect(trendsOcc.byDay.get('2026-10-18')).toEqual({
        bookedMinutes: 180,
        totalRoomMinutes: 1440,
      });
      expect(trendsOcc.byRoom.get('room-a')).toEqual({
        bookedMinutes: 300,
        totalRoomMinutes: 7 * 1440,
      });

      const peak = buildPeakHoursMatrix(bookings, start, end);
      expect(peak.slots).toHaveLength(30);
      expect(peak.slots[0]).toBe('07:00');
      expect(peak.slots[29]).toBe('21:30');
      expect(peak.matrix[0][2]).toBe(1);
      expect(peak.matrix[0][3]).toBe(1);
      expect(peak.matrix[0][4]).toBe(1);
      expect(peak.matrix[0][5]).toBe(1);
      expect(peak.matrix[0][6]).toBe(0);
      expect(peak.matrix[6][0]).toBe(1);
      expect(peak.matrix[6][1]).toBe(0);
      expect(peak.matrix[6][29]).toBe(1);
      expect(peak.maxCount).toBe(1);
    });
  });
});
