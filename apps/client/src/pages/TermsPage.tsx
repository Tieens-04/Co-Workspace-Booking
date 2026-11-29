import { Link } from 'react-router-dom';
import { LegalDocumentLayout } from '../components/legal/LegalDocumentLayout';
import { usePageTitle } from '../hooks/usePageTitle';
import { useSiteConfig } from '../hooks/useSiteConfig';

export function TermsPage() {
  usePageTitle('Điều khoản sử dụng');
  const { contact, bookingPolicy } = useSiteConfig();

  return (
    <LegalDocumentLayout
      eyebrow="Pháp lý & Quy định"
      title="Điều khoản sử dụng"
      description="Các điều khoản điều chỉnh việc đăng ký tài khoản, đặt phòng làm việc và sử dụng không gian tại Co-Space Working."
      currentPath="/terms"
      showDraftNotice
    >
      <section className="grid gap-3">
        <h2 className="text-h2">1. Phạm vi dịch vụ</h2>
        <p className="leading-relaxed text-muted-foreground">
          Co-Space Working cung cấp nền tảng tra cứu lịch trống và đặt phòng làm việc, phòng họp
          theo giờ tại địa chỉ {contact.address}. Giờ phục vụ tiêu chuẩn từ {contact.openingTime}{' '}
          đến {contact.closingTime} (múi giờ Việt Nam, GMT+7).
        </p>
      </section>

      <section className="grid gap-3">
        <h2 className="text-h2">2. Tài khoản & xác thực email</h2>
        <ul className="grid list-disc gap-2 pl-5 leading-relaxed text-muted-foreground">
          <li>
            Người dùng cần cung cấp họ tên, địa chỉ email hợp lệ và đồng ý với Điều khoản sử dụng
            cùng Chính sách bảo mật trước khi tạo tài khoản.
          </li>
          <li>
            Tài khoản mới cần hoàn tất xác thực email trước khi thực hiện đặt phòng trực tuyến. Bạn
            chịu trách nhiệm bảo mật mật khẩu và mọi thao tác phát sinh từ tài khoản của mình.
          </li>
          <li>
            Co-Space Working có quyền tạm khóa tài khoản nếu phát hiện hành vi giữ chỗ hàng loạt,
            lạm dụng hệ thống hoặc vi phạm nội quy không gian chung.
          </li>
        </ul>
      </section>

      <section className="grid gap-3">
        <h2 className="text-h2">3. Quy tắc đặt phòng, hủy, đổi lịch & hoàn tiền</h2>
        <p className="leading-relaxed text-muted-foreground">
          Mỗi lượt đặt phòng kéo dài từ {bookingPolicy.minDurationMinutes / 60} đến{' '}
          {bookingPolicy.maxDurationMinutes / 60} giờ theo bước {bookingPolicy.slotDurationMinutes}{' '}
          phút, đặt trước tối thiểu {bookingPolicy.advanceNoticeMinutes} phút và tối đa{' '}
          {bookingPolicy.maxAdvanceDays} ngày. Khách hàng được giữ tối đa{' '}
          {bookingPolicy.maxActiveBookingsPerCustomer} đơn xác nhận sắp tới cùng lúc.
        </p>
        <p className="leading-relaxed text-muted-foreground">
          Chi tiết về thanh toán, hủy/đổi lịch tự phục vụ và quy trình hoàn tiền được quy định đầy
          đủ tại{' '}
          <Link
            to="/booking-policy"
            className="font-medium text-foreground underline underline-offset-4"
          >
            Chính sách đặt phòng & hoàn tiền
          </Link>
          .
        </p>
      </section>

      <section className="grid gap-3">
        <h2 className="text-h2">4. Nội quy sử dụng không gian</h2>
        <ul className="grid list-disc gap-2 pl-5 leading-relaxed text-muted-foreground">
          <li>
            Vui lòng đến quầy lễ tân đúng giờ check-in, xuất trình mã đặt phòng (dạng{' '}
            <code>CS-YYYYMMDD-XXXX</code>) và thanh toán nếu đơn chưa thanh toán.
          </li>
          <li>
            Giữ gìn vệ sinh, trang thiết bị chung và không gây ảnh hưởng tới các phòng lân cận. Mọi
            hư hỏng do sử dụng sai mục đích sẽ được bồi hoàn theo giá trị thực tế.
          </li>
        </ul>
      </section>

      <section className="grid gap-3">
        <h2 className="text-h2">5. Bảo vệ dữ liệu cá nhân & sửa đổi điều khoản</h2>
        <p className="leading-relaxed text-muted-foreground">
          Việc thu thập và xử lý thông tin cá nhân tuân thủ{' '}
          <Link to="/privacy" className="font-medium text-foreground underline underline-offset-4">
            Chính sách bảo mật
          </Link>
          . Khi có cập nhật phiên bản mới (hiện hành: {bookingPolicy.termsVersion}), thông báo sẽ
          được công bố công khai trên website. Mọi thắc mắc vui lòng liên hệ hotline{' '}
          <span className="tabular-nums">{contact.hotline}</span> hoặc email {contact.email}.
        </p>
      </section>
    </LegalDocumentLayout>
  );
}
