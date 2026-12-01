# Benchmark báo cáo xu hướng Dashboard (CWB-103)

Chạy: `npm run bench:reports --workspace=apps/server -- 20000 10` (`apps/server/scripts/benchmark-reports.ts`).
Script chạy trên database `*_test`, seed 20.000 booking tạm (`BENCH_<runId>`) trải trên 365 ngày cho 20 phòng và xóa toàn bộ sau khi đo.

## Kết quả (01/12/2026, máy phát triển, MySQL 8 local — sau tối ưu 1-pass occupancy)

Dataset: 20.000 booking seed (20.000 trong bảng), 10 lần đo sau 3 lần warm-up. Đây là số đo một tiến trình trên máy local, không thay thế load test đồng thời trên hạ tầng production.

| Truy vấn                                 | Số dòng về Node | p50 ms | p95 ms | Heap tăng MB |
| ---------------------------------------- | --------------: | -----: | -----: | -----------: |
| `getKpiData` (kỳ 7 ngày)                 |               0 |   35.0 |   38.6 |          5.4 |
| `getTrendsData` (kỳ 92 ngày, CWB-103)    |           3.140 |  159.6 |  184.1 |          4.9 |
| `calculateRevenue` (kỳ mặc định 90 ngày) |               0 |   60.5 |   79.4 |          0.6 |

> Chi tiết `getTrendsData` (92 ngày `2026-01-01`..`2026-04-02`): `115` dòng tổng hợp (`dailySeries` + `roomBreakdown`) + `3.025` dòng `occupyingBookings` (`roomId, status, startTime, endTime`) phục vụ tính occupancy theo `RoomStatusHistory` và heatmap `peakHours`.

## EXPLAIN (`FORMAT=TREE`, kỳ 92 ngày `2026-01-01`..`2026-04-02`)

```text
trends daily aggregate:
-> Table scan on <temporary>
    -> Aggregate using temporary table
        -> Filter: ((bookings.start_time >= TIMESTAMP'2025-12-31 17:00:00') and (bookings.start_time < TIMESTAMP'2026-04-02 17:00:00'))  (cost=2070 rows=9142)
            -> Table scan on bookings  (cost=2070 rows=19654)

trends room aggregate:
-> Table scan on <temporary>
    -> Aggregate using temporary table
        -> Filter: ((bookings.start_time >= TIMESTAMP'2025-12-31 17:00:00') and (bookings.start_time < TIMESTAMP'2026-04-02 17:00:00'))  (cost=2070 rows=9142)
            -> Table scan on bookings  (cost=2070 rows=19654)

trends occupyingBookings:
-> Filter: ((bookings.start_time < TIMESTAMP'2026-04-02 17:00:00') and (bookings.end_time > TIMESTAMP'2025-12-31 17:00:00') and (bookings.`status` in ('CONFIRMED','COMPLETED')))  (cost=1939 rows=1912)
    -> Covering index skip scan on bookings using bookings_room_id_start_time_end_time_status_idx over start_time < '2026-04-02 17:00:00.000'  (cost=1939 rows=6550)
```

## Nhận xét

- Sau khi gộp tính occupancy thành 1 lượt (`calculateTrendsOccupancy` trong `dashboard-occupancy.util.ts`), mức tăng heap của `getTrendsData` kỳ 92 ngày giảm từ `50.4 MB` xuống còn `4.9 MB`.
- `getTrendsData` dùng 2 truy vấn `$queryRaw` aggregate trực tiếp theo ngày VN (`DATE_ADD(start_time, INTERVAL 7 HOUR)`) và theo `room_id` (`115` dòng tổng hợp về Node), kết hợp 1 truy vấn `occupyingBookings` sử dụng **covering index skip scan** trên `bookings_room_id_start_time_end_time_status_idx` (`3.025` dòng chỉ gồm 4 cột cần thiết).
- Toàn bộ chi phí truy vấn kỳ 92 ngày giữ ở mức `p95 = 184.1 ms`, `Heap +4.9 MB` mà không cần thêm Prisma migration/index mới.
