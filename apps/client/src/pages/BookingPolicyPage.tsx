import { LegalDocumentLayout } from '../components/legal/LegalDocumentLayout';
import { usePageTitle } from '../hooks/usePageTitle';
import { useSiteConfig } from '../hooks/useSiteConfig';

const formatHoursLabel = (minutes: number): string => {
  const hours = minutes / 60;
  return Number.isInteger(hours) ? `${hours} giờ` : `${minutes} phút`;
};

export function BookingPolicyPage() {
  usePageTitle('Chính sách đặt phòng & hoàn tiền');
  const { contact, bookingPolicy } = useSiteConfig();

  const rules = [
    {
      label: 'Giờ mở cửa',
      value: `${contact.openingTime} – ${contact.closingTime} (GMT+7, trong cùng ngày)`,
    },
    {
      label: 'Bước thời gian (slot)',
      value: `Mỗi ${bookingPolicy.slotDurationMinutes} phút (mốc :00 và :30)`,
    },
    {
      label: 'Thời lượng mỗi lượt',
      value: `Từ ${formatHoursLabel(bookingPolicy.minDurationMinutes)} đến ${formatHoursLabel(bookingPolicy.maxDurationMinutes)}`,
    },
    {
      label: 'Thời gian đặt trước',
      value: `Tối thiểu ${bookingPolicy.advanceNoticeMinutes} phút và tối đa ${bookingPolicy.maxAdvanceDays} ngày`,
    },
    {
      label: 'Giới hạn đơn chờ',
      value: `Tối đa ${bookingPolicy.maxActiveBookingsPerCustomer} đơn xác nhận sắp tới mỗi tài khoản`,
    },
    {
      label: 'Tự hủy / đổi lịch',
      value:
        bookingPolicy.cancellationMinLeadMinutes === bookingPolicy.rescheduleMinLeadMinutes
          ? `Trước giờ bắt đầu ít nhất ${formatHoursLabel(bookingPolicy.cancellationMinLeadMinutes)}`
          : `Hủy trước ${formatHoursLabel(bookingPolicy.cancellationMinLeadMinutes)} · Đổi lịch trước ${formatHoursLabel(bookingPolicy.rescheduleMinLeadMinutes)}`,
    },
  ];

  return (
    <LegalDocumentLayout
      eyebrow="Quy định vận hành"
      title="Chính sách đặt phòng, hủy, đổi lịch & hoàn tiền"
      description="Tổng hợp đầy đủ các mốc thời gian, quy tắc thanh toán và chính sách hoàn tiền đang được áp dụng trực tiếp trên hệ thống."
      currentPath="/booking-policy"
    >
      <section className="grid gap-4">
        <h2 className="text-h2">1. Quy định thời gian đặt phòng</h2>
        <dl className="bento-card grid gap-3 p-5 sm:grid-cols-2">
          {rules.map((rule) => (
            <div
              key={rule.label}
              className="grid gap-1 border-b border-border/70 pb-3 last:border-b-0 last:pb-0"
            >
              <dt className="font-mono text-xs font-normal tracking-wider text-muted-foreground uppercase">
                {rule.label}
              </dt>
              <dd className="font-mono text-sm font-normal text-foreground tabular-nums">
                {rule.value}
              </dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="grid gap-3">
        <h2 className="text-h2">2. Hủy đặt phòng & đổi lịch</h2>
        <ul className="grid list-disc gap-2 pl-5 leading-relaxed text-muted-foreground">
          <li>
            Khách hàng có thể tự hủy đơn khi còn ít nhất{' '}
            {formatHoursLabel(bookingPolicy.cancellationMinLeadMinutes)} trước giờ bắt đầu. Dưới{' '}
            {formatHoursLabel(bookingPolicy.cancellationMinLeadMinutes)}, hệ thống không hỗ trợ tự
            hủy trực tuyến.
          </li>
          <li>
            Khách hàng được phép tự đổi phòng hoặc khung giờ cho đơn chưa thanh toán (
            <code>UNPAID</code>) khi thời điểm bắt đầu cũ còn ít nhất{' '}
            {formatHoursLabel(bookingPolicy.rescheduleMinLeadMinutes)} và khung giờ mới đáp ứng đủ
            quy định thời gian.
          </li>
          <li>
            Đơn đã thanh toán (<code>PAID</code>) không thể tự đổi lịch trên web. Vui lòng liên hệ
            quầy lễ tân qua hotline <span className="tabular-nums">{contact.hotline}</span> hoặc
            email {contact.email} để được hỗ trợ điều chỉnh và đối soát chênh lệch.
          </li>
        </ul>
      </section>

      <section className="grid gap-3">
        <h2 className="text-h2">3. Thanh toán & hoàn tiền</h2>
        <ul className="grid list-disc gap-2 pl-5 leading-relaxed text-muted-foreground">
          <li>
            Đơn đặt phòng mặc định ở trạng thái chưa thanh toán (<code>UNPAID</code>). Bạn có thể
            thanh toán bằng tiền mặt hoặc chuyển khoản QR tại quầy lễ tân ({contact.address}) khi
            check-in hoặc chuyển khoản theo hướng dẫn hiển thị ở trang chi tiết đơn.
          </li>
          <li>
            Nếu bạn hủy đơn đã thanh toán hoặc phòng bị gián đoạn bất khả kháng (bảo trì / đóng cửa
            đột xuất), nhân viên lễ tân sẽ xác nhận hoàn tiền toàn phần (<code>REFUNDED</code>) hoặc
            một phần (<code>PARTIALLY_REFUNDED</code>) trực tiếp tại quầy hoặc qua chuyển khoản.
          </li>
        </ul>
      </section>

      <section className="grid gap-3">
        <h2 className="text-h2">4. Check-in & vắng mặt (No-show)</h2>
        <p className="leading-relaxed text-muted-foreground">
          Vui lòng đến quầy lễ tân đúng khung giờ đã đặt và đọc mã đặt phòng. Các đơn không thực
          hiện check-in đến khi kết thúc khung giờ đặt sẽ được hệ thống ghi nhận trạng thái vắng mặt
          (<code>NO_SHOW</code>).
        </p>
      </section>
    </LegalDocumentLayout>
  );
}
