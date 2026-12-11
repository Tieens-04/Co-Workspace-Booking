import React, { useEffect, useId, useState } from 'react';
import { BarChart3, Table2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DashboardDailyTrendPoint } from '@/types/admin-dashboard';
import { formatCurrency } from '@/utils/format';

interface TrendChartsProps {
  dailySeries: DashboardDailyTrendPoint[];
}

const CHART_WIDTH = 560;
const CHART_HEIGHT = 210;
const PAD = { top: 18, right: 24, bottom: 32, left: 52 };
const PLOT_W = CHART_WIDTH - PAD.left - PAD.right;
const PLOT_H = CHART_HEIGHT - PAD.top - PAD.bottom;

const formatShortDate = (dateStr: string): string => {
  const [, month, day] = dateStr.split('-');
  return `${day}/${month}`;
};

const formatCompactVnd = (amount: number): string => {
  if (amount >= 1_000_000) {
    return `${(amount / 1_000_000).toFixed(amount % 1_000_000 === 0 ? 0 : 1)}tr`;
  }
  if (amount >= 1_000) {
    return `${Math.round(amount / 1_000)}k`;
  }
  return String(Math.round(amount));
};

export const TrendCharts: React.FC<TrendChartsProps> = ({ dailySeries }) => {
  const [showTable, setShowTable] = useState(false);
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const revTitleId = useId();
  const revDescId = useId();
  const occTitleId = useId();
  const occDescId = useId();

  useEffect(() => {
    setActiveIndex(null);
  }, [dailySeries]);

  const revenues = dailySeries.map((d) => Number(d.actualRevenue) || 0);
  const maxRevenue = Math.max(...revenues, 0);

  const count = dailySeries.length;
  const labelStride = count <= 8 ? 1 : count <= 20 ? 3 : Math.ceil(count / 7);
  const shouldShowXLabel = (idx: number) =>
    idx === count - 1 || (idx % labelStride === 0 && count - 1 - idx >= Math.ceil(labelStride / 2));
  const activePoint =
    activeIndex !== null && dailySeries[activeIndex] ? dailySeries[activeIndex] : null;

  const barStep = count > 0 ? PLOT_W / count : PLOT_W;
  const barWidth = Math.max(2, Math.min(28, barStep * 0.68));
  const pointStep = count > 1 ? PLOT_W / (count - 1) : PLOT_W;

  const lineCoords = dailySeries.map((point, idx) => {
    const x = count <= 1 ? PAD.left + PLOT_W / 2 : PAD.left + (idx / (count - 1)) * PLOT_W;
    const clampedOcc = Math.min(100, Math.max(0, point.occupancyRate));
    const y = PAD.top + PLOT_H - (clampedOcc / 100) * PLOT_H;
    return { x, y, point };
  });

  const polylinePoints = lineCoords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
  const areaPoints =
    lineCoords.length > 0
      ? `${lineCoords[0].x.toFixed(1)},${PAD.top + PLOT_H} ${polylinePoints} ${lineCoords[lineCoords.length - 1].x.toFixed(1)},${PAD.top + PLOT_H}`
      : '';

  return (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <BarChart3 className="size-4 text-primary" aria-hidden="true" />
          <span>
            {activePoint ? (
              <span
                className="font-medium text-foreground tabular-nums"
                data-testid="trends-chart-hover-detail"
              >
                {formatShortDate(activePoint.date)}: {formatCurrency(activePoint.actualRevenue)} ·{' '}
                {activePoint.occupancyRate}% lấp đầy · {activePoint.bookings} đơn
              </span>
            ) : (
              'Di chuột hoặc chạm vào cột/điểm để xem chi tiết từng ngày'
            )}
          </span>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setShowTable((prev) => !prev)}
          aria-expanded={showTable}
          data-testid="trends-table-toggle-btn"
        >
          <Table2 className="size-4" aria-hidden="true" />
          {showTable ? 'Ẩn bảng số liệu' : 'Xem bảng số liệu'}
        </Button>
      </div>

      {dailySeries.length === 0 ? (
        <div className="bento-card p-6 text-center text-sm text-muted-foreground">
          Chưa có dữ liệu xu hướng cho khoảng thời gian đã chọn.
        </div>
      ) : (
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-2">
          <article className="bento-card grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3 p-5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-normal">Doanh thu thực tế theo ngày</h3>
              <span className="font-mono text-xs text-muted-foreground tabular-nums">
                Đỉnh: {formatCurrency(maxRevenue)}
              </span>
            </div>
            <svg
              viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
              role="img"
              aria-labelledby={`${revTitleId} ${revDescId}`}
              className="h-auto w-full"
              data-testid="revenue-bar-chart"
            >
              <title id={revTitleId}>Biểu đồ cột doanh thu thực tế theo ngày</title>
              <desc id={revDescId}>
                Doanh thu thực tế đã thu (đã trừ hoàn tiền) cho {dailySeries.length} ngày trong kỳ.
              </desc>
              {[0, 0.5, 1].map((ratio) => {
                const y = PAD.top + PLOT_H * (1 - ratio);
                return (
                  <g key={`rev-grid-${ratio}`}>
                    <line
                      x1={PAD.left}
                      x2={PAD.left + PLOT_W}
                      y1={y}
                      y2={y}
                      stroke="currentColor"
                      className="text-border"
                      strokeDasharray={ratio === 0 ? undefined : '3 3'}
                    />
                    {(maxRevenue > 0 || ratio === 0) && (
                      <text
                        x={PAD.left - 8}
                        y={y + 4}
                        textAnchor="end"
                        className="fill-muted-foreground text-[10px] tabular-nums"
                      >
                        {formatCompactVnd(maxRevenue * ratio)}
                      </text>
                    )}
                  </g>
                );
              })}

              {dailySeries.map((point, idx) => {
                const amount = revenues[idx];
                const barH = maxRevenue > 0 ? (amount / maxRevenue) * PLOT_H : 0;
                const x = PAD.left + idx * barStep + (barStep - barWidth) / 2;
                const y = PAD.top + PLOT_H - barH;
                const isSelected = activeIndex === idx;
                return (
                  <g key={point.date}>
                    <rect
                      x={x}
                      y={amount > 0 ? Math.min(y, PAD.top + PLOT_H - 2) : PAD.top + PLOT_H - 1}
                      width={barWidth}
                      height={amount > 0 ? Math.max(2, barH) : 1}
                      rx={3}
                      style={{
                        transformBox: 'fill-box',
                        animationDelay: `${Math.min(idx, 12) * 28}ms`,
                      }}
                      className={
                        isSelected
                          ? 'cospace-bar-grow origin-bottom pointer-events-none fill-primary'
                          : amount > 0
                            ? 'cospace-bar-grow origin-bottom pointer-events-none fill-primary/80 transition-opacity'
                            : 'pointer-events-none fill-muted'
                      }
                    />
                    <rect
                      x={PAD.left + idx * barStep}
                      y={PAD.top}
                      width={barStep}
                      height={PLOT_H}
                      fill="transparent"
                      className="cursor-pointer"
                      data-testid={`revenue-bar-hit-${point.date}`}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onMouseLeave={() => setActiveIndex((cur) => (cur === idx ? null : cur))}
                      onClick={() => setActiveIndex(idx)}
                    />
                    {shouldShowXLabel(idx) && (
                      <text
                        x={x + barWidth / 2}
                        y={CHART_HEIGHT - 8}
                        textAnchor="middle"
                        className="fill-muted-foreground text-[10px] tabular-nums"
                      >
                        {formatShortDate(point.date)}
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>
          </article>

          <article className="bento-card grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3 p-5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-normal">Tỷ lệ lấp đầy theo ngày (%)</h3>
              <span className="font-mono text-xs text-muted-foreground tabular-nums">
                Thang 0% – 100%
              </span>
            </div>
            <svg
              viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
              role="img"
              aria-labelledby={`${occTitleId} ${occDescId}`}
              className="h-auto w-full"
              data-testid="occupancy-line-chart"
            >
              <title id={occTitleId}>Biểu đồ đường tỷ lệ lấp đầy theo ngày</title>
              <desc id={occDescId}>Phần trăm lấp đầy phòng khả dụng theo từng ngày trong kỳ.</desc>
              {[0, 50, 100].map((pct) => {
                const y = PAD.top + PLOT_H - (pct / 100) * PLOT_H;
                return (
                  <g key={`occ-grid-${pct}`}>
                    <line
                      x1={PAD.left}
                      x2={PAD.left + PLOT_W}
                      y1={y}
                      y2={y}
                      stroke="currentColor"
                      className="text-border"
                      strokeDasharray={pct === 0 ? undefined : '3 3'}
                    />
                    <text
                      x={PAD.left - 8}
                      y={y + 4}
                      textAnchor="end"
                      className="fill-muted-foreground text-[10px] tabular-nums"
                    >
                      {pct}%
                    </text>
                  </g>
                );
              })}

              {areaPoints && (
                <polygon points={areaPoints} className="fill-primary/10" aria-hidden="true" />
              )}
              {polylinePoints && (
                <polyline
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2.25}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  points={polylinePoints}
                  className="text-primary"
                />
              )}

              {lineCoords.map(({ x, y, point }, idx) => {
                const isSelected = activeIndex === idx;
                const hitX = count <= 1 ? PAD.left : Math.max(PAD.left, x - pointStep / 2);
                const hitRight =
                  count <= 1 ? PAD.left + PLOT_W : Math.min(PAD.left + PLOT_W, x + pointStep / 2);
                return (
                  <g key={`occ-pt-${point.date}`}>
                    <circle
                      cx={x}
                      cy={y}
                      r={isSelected ? 5 : count > 31 ? 2.5 : 3.5}
                      className={
                        isSelected
                          ? 'pointer-events-none fill-primary stroke-background stroke-2'
                          : 'pointer-events-none fill-primary/85 stroke-background stroke-1'
                      }
                    />
                    <rect
                      x={hitX}
                      y={PAD.top}
                      width={Math.max(1, hitRight - hitX)}
                      height={PLOT_H}
                      fill="transparent"
                      className="cursor-pointer"
                      data-testid={`occupancy-point-hit-${point.date}`}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onMouseLeave={() => setActiveIndex((cur) => (cur === idx ? null : cur))}
                      onClick={() => setActiveIndex(idx)}
                    />
                    {shouldShowXLabel(idx) && (
                      <text
                        x={x}
                        y={CHART_HEIGHT - 8}
                        textAnchor="middle"
                        className="fill-muted-foreground text-[10px] tabular-nums"
                      >
                        {formatShortDate(point.date)}
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>
          </article>
        </div>
      )}

      {/* Always in DOM for screen readers; visually expanded when user toggles "Xem bảng số liệu". */}
      <div
        className={showTable ? 'bento-card min-w-0 overflow-x-auto' : 'sr-only'}
        data-testid="trends-daily-table-container"
      >
        <table
          className="w-full border-collapse text-left text-sm"
          data-testid="trends-daily-table"
        >
          <caption
            className={showTable ? 'border-b px-4 py-3 text-left text-sm font-semibold' : ''}
          >
            Số liệu xu hướng doanh thu và tỷ lệ lấp đầy theo ngày
          </caption>
          <thead className="border-b bg-muted/40 text-xs uppercase text-muted-foreground">
            <tr>
              <th scope="col" className="px-4 py-2.5 font-medium">
                Ngày
              </th>
              <th scope="col" className="px-4 py-2.5 text-right font-medium">
                Doanh thu thực tế
              </th>
              <th scope="col" className="px-4 py-2.5 text-right font-medium">
                Đơn đặt
              </th>
              <th scope="col" className="px-4 py-2.5 text-right font-medium">
                Lấp đầy
              </th>
              <th scope="col" className="px-4 py-2.5 text-right font-medium">
                Hủy
              </th>
              <th scope="col" className="px-4 py-2.5 text-right font-medium">
                Không đến
              </th>
            </tr>
          </thead>
          <tbody className="divide-y tabular-nums">
            {dailySeries.map((row) => (
              <tr key={`table-${row.date}`} className="hover:bg-muted/30">
                <th scope="row" className="px-4 py-2 font-medium">
                  {row.date}
                </th>
                <td className="px-4 py-2 text-right">{formatCurrency(row.actualRevenue)}</td>
                <td className="px-4 py-2 text-right">{row.bookings}</td>
                <td className="px-4 py-2 text-right">{row.occupancyRate}%</td>
                <td className="px-4 py-2 text-right">{row.cancelled}</td>
                <td className="px-4 py-2 text-right">{row.noShow}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
