import React, { useMemo, useState } from 'react';
import { ArrowDownUp } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DashboardRoomBreakdownItem } from '@/types/admin-dashboard';
import { formatCurrency, formatHoursFromMinutes } from '@/utils/format';

interface RoomBreakdownTableProps {
  rooms: DashboardRoomBreakdownItem[];
}

type SortKey = 'actualRevenue' | 'occupancyRate';
type SortDir = 'desc' | 'asc';

const STATUS_META: Record<
  DashboardRoomBreakdownItem['status'],
  { label: string; variant: 'default' | 'secondary' | 'outline' }
> = {
  AVAILABLE: { label: 'Khả dụng', variant: 'default' },
  MAINTENANCE: { label: 'Bảo trì', variant: 'secondary' },
  ARCHIVED: { label: 'Đã lưu trữ', variant: 'outline' },
};

export const RoomBreakdownTable: React.FC<RoomBreakdownTableProps> = ({ rooms }) => {
  const [sortKey, setSortKey] = useState<SortKey>('actualRevenue');
  const [sortDir, setSortDir] = useState<SortDir>('desc');

  const sortedRooms = useMemo(() => {
    const copy = [...rooms];
    copy.sort((a, b) => {
      const aVal = sortKey === 'actualRevenue' ? Number(a.actualRevenue) : a.occupancyRate;
      const bVal = sortKey === 'actualRevenue' ? Number(b.actualRevenue) : b.occupancyRate;
      const diff = sortDir === 'desc' ? bVal - aVal : aVal - bVal;
      if (diff !== 0) return diff;
      return a.roomName.localeCompare(b.roomName, 'vi');
    });
    return copy;
  }, [rooms, sortKey, sortDir]);

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((prev) => (prev === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortKey(key);
      setSortDir('desc');
    }
  };

  return (
    <article
      className="bento-card grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3 p-5"
      data-testid="room-breakdown-card"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-normal">Phân tích theo phòng</h3>
          <p className="text-xs text-muted-foreground">
            Bao gồm phòng khả dụng, bảo trì và phòng đã lưu trữ có phát sinh trong kỳ.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant={sortKey === 'actualRevenue' ? 'default' : 'outline'}
            onClick={() => handleSort('actualRevenue')}
            data-testid="room-breakdown-sort-revenue"
          >
            <ArrowDownUp className="size-3.5" aria-hidden="true" />
            Doanh thu {sortKey === 'actualRevenue' ? (sortDir === 'desc' ? '↓' : '↑') : ''}
          </Button>
          <Button
            type="button"
            size="sm"
            variant={sortKey === 'occupancyRate' ? 'default' : 'outline'}
            onClick={() => handleSort('occupancyRate')}
            data-testid="room-breakdown-sort-occupancy"
          >
            <ArrowDownUp className="size-3.5" aria-hidden="true" />
            Lấp đầy {sortKey === 'occupancyRate' ? (sortDir === 'desc' ? '↓' : '↑') : ''}
          </Button>
        </div>
      </div>

      {sortedRooms.length === 0 ? (
        <p className="py-4 text-center text-sm text-muted-foreground">
          Chưa có dữ liệu phòng trong kỳ đã chọn.
        </p>
      ) : (
        <>
          <div className="hidden overflow-x-auto md:block">
            <table
              className="w-full border-collapse text-left text-sm"
              data-testid="room-breakdown-table"
            >
              <thead className="border-b font-mono text-[0.6875rem] text-muted-foreground uppercase">
                <tr>
                  <th scope="col" className="py-2.5 pr-4 font-medium">
                    Phòng
                  </th>
                  <th scope="col" className="px-3 py-2.5 font-medium">
                    Trạng thái
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-right font-medium">
                    Doanh thu thực tế
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-right font-medium">
                    Lấp đầy
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-right font-medium">
                    Đơn đặt
                  </th>
                  <th scope="col" className="py-2.5 pl-3 text-right font-medium">
                    Hủy / Không đến
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y font-mono tabular-nums">
                {sortedRooms.map((room) => {
                  const statusMeta = STATUS_META[room.status];
                  return (
                    <tr
                      key={room.roomId}
                      data-testid={`room-breakdown-row-${room.roomId}`}
                      className="list-virtual-row"
                    >
                      <th scope="row" className="py-2.5 pr-4 font-sans font-medium">
                        {room.roomName}
                      </th>
                      <td className="px-3 py-2.5">
                        <Badge variant={statusMeta.variant}>{statusMeta.label}</Badge>
                      </td>
                      <td className="px-3 py-2.5 text-right font-medium">
                        {formatCurrency(room.actualRevenue)}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <span>{room.occupancyRate}%</span>
                        <span className="ml-1.5 text-xs text-muted-foreground">
                          ({formatHoursFromMinutes(room.bookedMinutes)}/
                          {formatHoursFromMinutes(room.totalRoomMinutes)}g)
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-right">{room.bookings}</td>
                      <td className="py-2.5 pl-3 text-right text-muted-foreground">
                        {room.cancelled} / {room.noShow}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <ul
            className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-2.5 md:hidden"
            data-testid="room-breakdown-mobile-list"
          >
            {sortedRooms.map((room) => {
              const statusMeta = STATUS_META[room.status];
              return (
                <li
                  key={`mobile-${room.roomId}`}
                  className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-2 rounded-[16px] border border-border bg-surface-elevated p-3.5 text-sm tabular-nums"
                >
                  <div className="flex min-w-0 items-center justify-between gap-2">
                    <span className="min-w-0 break-words font-semibold">{room.roomName}</span>
                    <Badge variant={statusMeta.variant}>{statusMeta.label}</Badge>
                  </div>
                  <div className="grid min-w-0 grid-cols-2 gap-1.5 text-xs text-muted-foreground">
                    <span>
                      Doanh thu:{' '}
                      <strong className="text-foreground">
                        {formatCurrency(room.actualRevenue)}
                      </strong>
                    </span>
                    <span className="text-right">
                      Lấp đầy: <strong className="text-foreground">{room.occupancyRate}%</strong>
                    </span>
                    <span>Đơn đặt: {room.bookings}</span>
                    <span className="text-right">
                      Hủy / Không đến: {room.cancelled} / {room.noShow}
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </article>
  );
};
