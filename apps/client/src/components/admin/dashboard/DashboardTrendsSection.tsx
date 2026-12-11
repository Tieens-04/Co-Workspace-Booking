import React from 'react';
import { ErrorState } from '@/components/common/EmptyState';
import { Skeleton } from '@/components/ui/skeleton';
import { DashboardTrendsData } from '@/types/admin-dashboard';
import { TrendCharts } from './TrendCharts';
import { RoomBreakdownTable } from './RoomBreakdownTable';
import { PeakHoursHeatmap } from './PeakHoursHeatmap';

interface DashboardTrendsSectionProps {
  trendsData: DashboardTrendsData | null;
  isLoading: boolean;
  error: string | null;
  onRetry: () => void;
}

export const DashboardTrendsSection: React.FC<DashboardTrendsSectionProps> = ({
  trendsData,
  isLoading,
  error,
  onRetry,
}) => {
  if (isLoading) {
    return (
      <section
        aria-label="Đang tải báo cáo xu hướng"
        data-testid="dashboard-trends-skeleton"
        role="status"
        aria-busy="true"
        className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4"
      >
        <div className="grid min-w-0 gap-4 lg:grid-cols-2">
          <Skeleton className="h-[240px] rounded-xl" />
          <Skeleton className="h-[240px] rounded-xl" />
        </div>
        <Skeleton className="h-[200px] rounded-xl" />
      </section>
    );
  }

  if (error) {
    return (
      <ErrorState
        data-testid="dashboard-trends-error-banner"
        title={error}
        onRetry={onRetry}
        retryTestId="dashboard-trends-retry-btn"
      />
    );
  }

  if (!trendsData) return null;

  const { summary, dailySeries, roomBreakdown, peakHours } = trendsData;

  return (
    <section
      aria-label="Báo cáo xu hướng và giờ cao điểm"
      className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4"
      data-testid="dashboard-trends-section"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-normal tracking-tight">
            Báo cáo xu hướng & Hiệu suất phòng
          </h2>
          <p className="font-mono text-xs text-muted-foreground tabular-nums">
            Khoảng {summary.totalBookings} đơn đặt · Tỷ lệ hủy:{' '}
            <strong className="font-semibold text-foreground" data-testid="trends-cancel-rate">
              {summary.cancelRate}%
            </strong>{' '}
            ({summary.cancelled}) · Tỷ lệ không đến:{' '}
            <strong className="font-semibold text-foreground" data-testid="trends-noshow-rate">
              {summary.noShowRate}%
            </strong>{' '}
            ({summary.noShow})
          </p>
        </div>
      </div>

      <TrendCharts dailySeries={dailySeries} />
      <RoomBreakdownTable rooms={roomBreakdown} />
      <PeakHoursHeatmap peakHours={peakHours} />
    </section>
  );
};
