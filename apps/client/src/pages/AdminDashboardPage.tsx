import React, { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Calendar, DollarSign, Layers, Percent, RotateCw } from 'lucide-react';
import { m } from 'motion/react';
import { staggerChildren } from '@/lib/motion';
import { adminDashboardApi } from '../services/admin-dashboard.api';
import {
  DASHBOARD_PERIODS,
  DashboardKpiData,
  DashboardScheduleData,
  DashboardTrendsData,
  DashboardPeriodType,
} from '../types/admin-dashboard';
import { RoomOverviewGrid } from '../components/RoomOverviewGrid';
import { KpiCard, KpiCardSkeleton, KpiMeter } from '../components/admin/dashboard/KpiCard';
import { DashboardTrendsSection } from '../components/admin/dashboard/DashboardTrendsSection';
import { formatCurrency, formatHoursFromMinutes } from '../utils/format';
import { DAY_MS, getVietnamTodayString, isValidVnCalendarDate } from '../utils/bookingTime';
import { PageHeader } from '@/components/common/PageHeader';
import { ErrorState } from '@/components/common/EmptyState';
import { SegmentedControl } from '@/components/common/SegmentedControl';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Pagination } from '@/components/common/Pagination';
import { usePageTitle } from '../hooks/usePageTitle';

const SCHEDULE_PAGE_SIZE = 20;
const MAX_CUSTOM_DAYS = 92;

const getInclusiveDays = (startStr: string, endStr: string): number => {
  const startMs = Date.parse(`${startStr}T00:00:00Z`);
  const endMs = Date.parse(`${endStr}T00:00:00Z`);
  return Math.floor((endMs - startMs) / DAY_MS) + 1;
};

const getDefaultCustomRange = (todayStr: string): { startDate: string; endDate: string } => {
  const todayMs = Date.parse(`${todayStr}T00:00:00Z`);
  const startMs = todayMs - 29 * DAY_MS;
  const startDate = new Date(startMs).toISOString().slice(0, 10);
  return { startDate, endDate: todayStr };
};

const isDashboardPeriod = (value: string | null): value is DashboardPeriodType =>
  value !== null && (DASHBOARD_PERIODS as readonly string[]).includes(value);

const getErrorMessage = (err: unknown, fallback: string): string => {
  const axiosMessage = (err as { response?: { data?: { message?: string } } })?.response?.data
    ?.message;
  if (axiosMessage) return axiosMessage;
  if (err instanceof Error && err.message) return err.message;
  return fallback;
};

const PERIOD_BOOKING_LABELS: Record<DashboardPeriodType, string> = {
  day: 'ĐẶT PHÒNG TRONG NGÀY',
  week: 'ĐẶT PHÒNG TRONG TUẦN',
  month: 'ĐẶT PHÒNG TRONG THÁNG',
  custom: 'ĐẶT PHÒNG TRONG KỲ',
};

export const AdminDashboardPage: React.FC = () => {
  usePageTitle('Tổng quan quản trị');
  const [searchParams, setSearchParams] = useSearchParams();
  const todayStr = getVietnamTodayString();

  const {
    period,
    selectedDate,
    customStartDate,
    customEndDate,
    schedulePage,
    normalizedParams,
    needsReplace,
  } = useMemo(() => {
    const rawPeriod = searchParams.get('period');
    const rawDate = searchParams.get('date');
    const rawStart = searchParams.get('startDate');
    const rawEnd = searchParams.get('endDate');
    const rawPage = searchParams.get('page');

    const resolvedPeriod: DashboardPeriodType = isDashboardPeriod(rawPeriod) ? rawPeriod : 'day';
    const resolvedDate = rawDate && isValidVnCalendarDate(rawDate) ? rawDate : todayStr;
    const defaults = getDefaultCustomRange(todayStr);
    const resolvedStart =
      rawStart && isValidVnCalendarDate(rawStart) ? rawStart : defaults.startDate;
    const resolvedEnd = rawEnd && isValidVnCalendarDate(rawEnd) ? rawEnd : defaults.endDate;
    const parsedPage = rawPage ? Number(rawPage) : 1;
    const resolvedPage = Number.isInteger(parsedPage) && parsedPage >= 1 ? parsedPage : 1;

    const next = new URLSearchParams();
    if (resolvedPeriod !== 'day') next.set('period', resolvedPeriod);
    if (rawDate || resolvedDate !== todayStr) next.set('date', resolvedDate);
    if (resolvedPeriod === 'custom') {
      next.set('startDate', resolvedStart);
      next.set('endDate', resolvedEnd);
    }
    if (resolvedPage > 1) next.set('page', String(resolvedPage));

    const invalidPeriod = rawPeriod !== null && !isDashboardPeriod(rawPeriod);
    const invalidDate = rawDate !== null && !isValidVnCalendarDate(rawDate);
    const invalidCustom =
      resolvedPeriod === 'custom' &&
      (!rawStart || !isValidVnCalendarDate(rawStart) || !rawEnd || !isValidVnCalendarDate(rawEnd));
    const strayCustom = resolvedPeriod !== 'custom' && (rawStart !== null || rawEnd !== null);
    const invalidPage = rawPage !== null && String(resolvedPage) !== rawPage;

    return {
      period: resolvedPeriod,
      selectedDate: resolvedDate,
      customStartDate: resolvedStart,
      customEndDate: resolvedEnd,
      schedulePage: resolvedPage,
      normalizedParams: next,
      needsReplace: invalidPeriod || invalidDate || invalidCustom || strayCustom || invalidPage,
    };
  }, [searchParams, todayStr]);

  useEffect(() => {
    if (needsReplace) {
      setSearchParams(normalizedParams, { replace: true });
    }
  }, [needsReplace, normalizedParams, setSearchParams]);

  const customRangeError = useMemo(() => {
    if (period !== 'custom') return null;
    if (customStartDate > customEndDate) return 'Ngày bắt đầu không được lớn hơn ngày kết thúc.';
    if (getInclusiveDays(customStartDate, customEndDate) > MAX_CUSTOM_DAYS) {
      return `Khoảng tùy chọn tối đa là ${MAX_CUSTOM_DAYS} ngày.`;
    }
    return null;
  }, [period, customStartDate, customEndDate]);

  const [kpiData, setKpiData] = useState<DashboardKpiData | null>(null);
  const [isKpiLoading, setIsKpiLoading] = useState<boolean>(true);
  const [kpiError, setKpiError] = useState<string | null>(null);

  const [trendsData, setTrendsData] = useState<DashboardTrendsData | null>(null);
  const [isTrendsLoading, setIsTrendsLoading] = useState<boolean>(true);
  const [trendsError, setTrendsError] = useState<string | null>(null);

  const [scheduleData, setScheduleData] = useState<DashboardScheduleData | null>(null);
  const [roomSummary, setRoomSummary] = useState<DashboardScheduleData['summary'] | null>(null);
  const [isScheduleLoading, setIsScheduleLoading] = useState<boolean>(true);
  const [scheduleError, setScheduleError] = useState<string | null>(null);

  const kpiAbortRef = useRef<AbortController | null>(null);
  const trendsAbortRef = useRef<AbortController | null>(null);
  const scheduleAbortRef = useRef<AbortController | null>(null);

  const effectiveDate = period === 'custom' ? undefined : selectedDate;
  const effectiveStart = period === 'custom' ? customStartDate : undefined;
  const effectiveEnd = period === 'custom' ? customEndDate : undefined;

  const rangeQueryParams = useMemo(() => {
    if (period === 'custom') {
      return { period, startDate: effectiveStart, endDate: effectiveEnd };
    }
    return { date: effectiveDate, period };
  }, [period, effectiveDate, effectiveStart, effectiveEnd]);

  const fetchKpi = useCallback(async () => {
    if (customRangeError) {
      setIsKpiLoading(false);
      setKpiError(null);
      return;
    }
    kpiAbortRef.current?.abort();
    const controller = new AbortController();
    kpiAbortRef.current = controller;

    setIsKpiLoading(true);
    setKpiError(null);

    try {
      const kpiRes = await adminDashboardApi.getDashboardKpi(rangeQueryParams, controller.signal);

      if (controller.signal.aborted || kpiAbortRef.current !== controller) return;

      if (kpiRes.success) {
        setKpiData(kpiRes.data);
      } else {
        setKpiError(kpiRes.message || 'Không thể tải dữ liệu dashboard.');
      }
    } catch (err: unknown) {
      if (controller.signal.aborted || kpiAbortRef.current !== controller) return;
      setKpiError(getErrorMessage(err, 'Không thể tải dữ liệu dashboard. Vui lòng thử lại.'));
    } finally {
      if (kpiAbortRef.current === controller) {
        setIsKpiLoading(false);
      }
    }
  }, [rangeQueryParams, customRangeError]);

  const fetchTrends = useCallback(async () => {
    if (customRangeError) {
      setIsTrendsLoading(false);
      setTrendsError(null);
      return;
    }
    trendsAbortRef.current?.abort();
    const controller = new AbortController();
    trendsAbortRef.current = controller;

    setIsTrendsLoading(true);
    setTrendsError(null);

    try {
      const trendsRes = await adminDashboardApi.getDashboardTrends(
        rangeQueryParams,
        controller.signal,
      );

      if (controller.signal.aborted || trendsAbortRef.current !== controller) return;

      if (trendsRes.success) {
        setTrendsData(trendsRes.data);
      } else {
        setTrendsError(trendsRes.message || 'Không thể tải dữ liệu xu hướng.');
      }
    } catch (err: unknown) {
      if (controller.signal.aborted || trendsAbortRef.current !== controller) return;
      setTrendsError(getErrorMessage(err, 'Không thể tải dữ liệu xu hướng. Vui lòng thử lại.'));
    } finally {
      if (trendsAbortRef.current === controller) {
        setIsTrendsLoading(false);
      }
    }
  }, [rangeQueryParams, customRangeError]);

  const fetchSchedule = useCallback(async () => {
    scheduleAbortRef.current?.abort();
    const controller = new AbortController();
    scheduleAbortRef.current = controller;

    setIsScheduleLoading(true);
    setScheduleError(null);

    try {
      const scheduleRes = await adminDashboardApi.getDashboardSchedule(
        { date: selectedDate, page: schedulePage, limit: SCHEDULE_PAGE_SIZE },
        controller.signal,
      );

      if (controller.signal.aborted || scheduleAbortRef.current !== controller) return;

      if (scheduleRes.success) {
        setScheduleData(scheduleRes.data);
        setRoomSummary(scheduleRes.data.summary);
      } else {
        setScheduleError(scheduleRes.message || 'Không thể tải lịch phòng.');
      }
    } catch (err: unknown) {
      if (controller.signal.aborted || scheduleAbortRef.current !== controller) return;
      setScheduleError(getErrorMessage(err, 'Không thể tải lịch phòng. Vui lòng thử lại.'));
    } finally {
      if (scheduleAbortRef.current === controller) {
        setIsScheduleLoading(false);
      }
    }
  }, [selectedDate, schedulePage]);

  useEffect(() => {
    void fetchKpi();
    return () => {
      kpiAbortRef.current?.abort();
    };
  }, [fetchKpi]);

  useEffect(() => {
    void fetchTrends();
    return () => {
      trendsAbortRef.current?.abort();
    };
  }, [fetchTrends]);

  useEffect(() => {
    void fetchSchedule();
    return () => {
      scheduleAbortRef.current?.abort();
    };
  }, [fetchSchedule]);

  const updateUrlParams = useCallback(
    (updates: {
      period?: DashboardPeriodType;
      date?: string;
      startDate?: string;
      endDate?: string;
      page?: number;
    }) => {
      const nextPeriod = updates.period ?? period;
      const nextDate = updates.date ?? selectedDate;
      const nextPage = updates.page ?? schedulePage;
      const next = new URLSearchParams();
      if (nextPeriod !== 'day') next.set('period', nextPeriod);
      if (nextDate !== todayStr || searchParams.has('date')) {
        next.set('date', nextDate);
      }
      if (nextPeriod === 'custom') {
        next.set('startDate', updates.startDate ?? customStartDate);
        next.set('endDate', updates.endDate ?? customEndDate);
      }
      if (nextPage > 1) {
        next.set('page', String(nextPage));
      }
      setSearchParams(next);
    },
    [
      period,
      selectedDate,
      schedulePage,
      todayStr,
      searchParams,
      customStartDate,
      customEndDate,
      setSearchParams,
    ],
  );

  const handleRefreshAll = () => {
    void fetchKpi();
    void fetchTrends();
    void fetchSchedule();
  };

  const handlePeriodChange = (newPeriod: DashboardPeriodType) => {
    if (newPeriod === period) return;
    if (newPeriod === 'custom') {
      const defaults = getDefaultCustomRange(todayStr);
      updateUrlParams({
        period: newPeriod,
        startDate: defaults.startDate,
        endDate: defaults.endDate,
      });
      return;
    }
    updateUrlParams({ period: newPeriod });
  };

  const handleDateChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    if (val && val !== selectedDate) {
      updateUrlParams({ date: val, page: 1 });
    }
  };

  const handleSchedulePageChange = (nextPage: number) => {
    if (nextPage !== schedulePage) {
      updateUrlParams({ page: nextPage });
    }
  };

  const handleStartDateChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    if (val && val !== customStartDate) {
      updateUrlParams({ period: 'custom', startDate: val });
    }
  };

  const handleEndDateChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    if (val && val !== customEndDate) {
      updateUrlParams({ period: 'custom', endDate: val });
    }
  };

  const isAnyLoading = isKpiLoading || isTrendsLoading || isScheduleLoading;
  const hasCombinedError =
    !isKpiLoading && !isScheduleLoading && Boolean(kpiError && scheduleError);

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:gap-8">
      <PageHeader
        eyebrow="Tổng quan"
        title="Bảng Điều Khiển Quản Trị"
        description="Theo dõi tình hình kinh doanh, doanh thu, xu hướng và tỷ lệ sử dụng phòng làm việc"
        className="gap-4 border-border pb-5"
      />

      {/* Filter and Period Selection Bar */}
      <section
        aria-label="Bộ lọc dashboard"
        className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3 rounded-xl border bg-card p-4"
      >
        <div className="flex min-w-0 flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between">
          <div className="grid min-w-0 gap-1.5">
            <span className="text-sm font-medium">Khoảng thời gian:</span>
            <SegmentedControl<DashboardPeriodType>
              ariaLabel="Khoảng thời gian"
              value={period}
              onChange={handlePeriodChange}
              options={[
                { value: 'day', label: 'Ngày', testId: 'filter-period-day-btn' },
                { value: 'week', label: 'Tuần', testId: 'filter-period-week-btn' },
                { value: 'month', label: 'Tháng', testId: 'filter-period-month-btn' },
                { value: 'custom', label: 'Tùy chọn', testId: 'filter-period-custom-btn' },
              ]}
            />
          </div>

          <div className="flex flex-wrap items-end gap-2">
            {period === 'custom' && (
              <>
                <div className="grid gap-1.5">
                  <Label htmlFor="dashboardStartDate" className="text-sm font-medium">
                    Từ ngày:
                  </Label>
                  <Input
                    id="dashboardStartDate"
                    type="date"
                    className="w-auto tabular-nums"
                    value={customStartDate}
                    onChange={handleStartDateChange}
                    data-testid="dashboard-start-date-picker"
                  />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="dashboardEndDate" className="text-sm font-medium">
                    Đến ngày:
                  </Label>
                  <Input
                    id="dashboardEndDate"
                    type="date"
                    className="w-auto tabular-nums"
                    value={customEndDate}
                    onChange={handleEndDateChange}
                    data-testid="dashboard-end-date-picker"
                  />
                </div>
              </>
            )}

            <div className="grid gap-1.5">
              <Label htmlFor="dashboardDate" className="text-sm font-medium">
                {period === 'custom' ? 'Ngày xem lịch phòng:' : 'Ngày xem:'}
              </Label>
              <Input
                id="dashboardDate"
                type="date"
                className="w-auto tabular-nums"
                value={selectedDate}
                onChange={handleDateChange}
                data-testid="dashboard-date-picker"
              />
            </div>

            <Button
              type="button"
              variant="outline"
              onClick={handleRefreshAll}
              data-testid="dashboard-refresh-btn"
            >
              <RotateCw
                aria-hidden="true"
                className={isAnyLoading ? 'motion-safe:animate-spin' : undefined}
              />
              Tải lại
            </Button>
          </div>
        </div>

        {customRangeError && (
          <p
            role="alert"
            className="text-sm font-medium text-destructive"
            data-testid="dashboard-custom-range-error"
          >
            {customRangeError}
          </p>
        )}
      </section>

      {/* Combined error banner when both endpoints fail simultaneously */}
      {hasCombinedError && kpiError && (
        <ErrorState
          data-testid="dashboard-error-banner"
          title={kpiError}
          description={scheduleError && scheduleError !== kpiError ? scheduleError : undefined}
          onRetry={handleRefreshAll}
          retryTestId="dashboard-retry-btn"
        />
      )}

      {!hasCombinedError && (
        <>
          {/* KPI Section */}
          {!customRangeError && isKpiLoading && (
            <div
              data-testid="dashboard-kpi-skeleton"
              role="status"
              aria-busy="true"
              aria-live="polite"
              aria-label="Đang tải dữ liệu dashboard"
              className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
            >
              <p className="sr-only" data-testid="dashboard-loading-state">
                Đang tải dữ liệu dashboard...
              </p>
              {Array.from({ length: 4 }, (_, index) => (
                <KpiCardSkeleton key={`kpi-skeleton-${index}`} />
              ))}
            </div>
          )}

          {!customRangeError && !isKpiLoading && kpiError && (
            <ErrorState
              data-testid="dashboard-error-banner"
              title={kpiError}
              onRetry={() => void fetchKpi()}
              retryTestId="dashboard-retry-btn"
            />
          )}

          {!customRangeError && !isKpiLoading && !kpiError && kpiData && (
            <m.section
              aria-label="Chỉ số tổng quan"
              className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
              variants={staggerChildren(0.05)}
              initial="hidden"
              animate="show"
            >
              <KpiCard
                testId="kpi-card-bookings"
                valueTestId="kpi-today-bookings"
                icon={Calendar}
                label={
                  period === 'day' && selectedDate === todayStr
                    ? 'ĐẶT PHÒNG HÔM NAY'
                    : PERIOD_BOOKING_LABELS[period]
                }
                value={kpiData.periodBookingsCount}
              >
                <p>
                  Đã xác nhận:{' '}
                  <strong className="font-semibold text-foreground">
                    {kpiData.statusBreakdown.confirmed}
                  </strong>{' '}
                  · Hoàn tất:{' '}
                  <strong className="font-semibold text-foreground">
                    {kpiData.statusBreakdown.completed}
                  </strong>
                </p>
                <p>
                  Hủy: {kpiData.statusBreakdown.cancelled} · Không đến:{' '}
                  {kpiData.statusBreakdown.noShow}
                </p>
              </KpiCard>

              <KpiCard
                testId="kpi-card-occupancy"
                valueTestId="kpi-occupancy-rate"
                icon={Percent}
                label="TỶ LỆ LẤP ĐẦY PHÒNG"
                value={`${kpiData.occupancyRate}%`}
                visual={<KpiMeter value={kpiData.occupancyRate} label="Tỷ lệ lấp đầy phòng" />}
              >
                <p data-testid="kpi-occupancy-hours">
                  Đã đặt {formatHoursFromMinutes(kpiData.bookedMinutes)} giờ /{' '}
                  {formatHoursFromMinutes(kpiData.totalRoomMinutes)} giờ khả dụng
                </p>
              </KpiCard>

              <KpiCard
                testId="kpi-card-revenue"
                valueTestId="kpi-actual-revenue"
                icon={DollarSign}
                label="DOANH THU THỰC TẾ (PAID)"
                value={formatCurrency(kpiData.actualRevenue)}
              >
                <p>Tạm tính: {formatCurrency(kpiData.potentialRevenue)}</p>
                <p>Chưa thu: {formatCurrency(kpiData.unpaidRevenue)}</p>
              </KpiCard>

              {!roomSummary && isScheduleLoading ? (
                <KpiCardSkeleton />
              ) : (
                <KpiCard
                  testId="kpi-card-rooms"
                  valueTestId="kpi-total-rooms"
                  icon={Layers}
                  label="TÌNH TRẠNG PHÒNG"
                  value={roomSummary ? `${roomSummary.totalRooms} phòng` : '—'}
                >
                  <p>
                    Khả dụng:{' '}
                    <strong className="font-semibold text-foreground">
                      {roomSummary ? roomSummary.availableRooms : '—'}
                    </strong>
                    {roomSummary ? ' phòng' : null}
                  </p>
                  <p>
                    Bảo trì:{' '}
                    <strong className="font-semibold text-foreground">
                      {roomSummary ? roomSummary.maintenanceRooms : '—'}
                    </strong>
                    {roomSummary ? ' phòng' : null}
                  </p>
                </KpiCard>
              )}
            </m.section>
          )}

          {!customRangeError && (
            <DashboardTrendsSection
              trendsData={trendsData}
              isLoading={isTrendsLoading}
              error={trendsError}
              onRetry={() => void fetchTrends()}
            />
          )}

          {/* Room Time-Grid Overview Section */}
          {isScheduleLoading && (
            <div
              data-testid="dashboard-schedule-skeleton"
              role="status"
              aria-busy="true"
              aria-live="polite"
              aria-label="Đang tải lịch phòng"
              className="grid min-h-[260px] content-start gap-4 rounded-xl border bg-card p-6"
            >
              <p className="sr-only" data-testid="dashboard-schedule-loading-state">
                Đang tải lịch phòng...
              </p>
              <Skeleton className="h-5 w-1/3" />
              <Skeleton className="h-[180px] w-full" />
            </div>
          )}

          {!isScheduleLoading && scheduleError && (
            <ErrorState
              data-testid="dashboard-schedule-error-banner"
              title={scheduleError}
              onRetry={() => void fetchSchedule()}
              retryTestId="dashboard-schedule-retry-btn"
            />
          )}

          {!isScheduleLoading && !scheduleError && scheduleData && (
            <RoomOverviewGrid rooms={scheduleData.rooms} date={scheduleData.date} />
          )}

          {!scheduleError && scheduleData && scheduleData.pagination.totalPages > 1 && (
            <Pagination
              page={schedulePage}
              totalPages={scheduleData.pagination.totalPages}
              onPageChange={handleSchedulePageChange}
              disabled={isScheduleLoading}
              ariaLabel="Phân trang lịch phòng"
              testId="schedule-pagination"
            />
          )}
        </>
      )}
    </div>
  );
};
