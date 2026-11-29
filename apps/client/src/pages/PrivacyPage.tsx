import { Link } from 'react-router-dom';
import { LegalDocumentLayout } from '../components/legal/LegalDocumentLayout';
import { usePageTitle } from '../hooks/usePageTitle';
import { useSiteConfig } from '../hooks/useSiteConfig';

export function PrivacyPage() {
  usePageTitle('Chính sách bảo mật');
  const { contact } = useSiteConfig();

  return (
    <LegalDocumentLayout
      eyebrow="Nghị định 13/2023/NĐ-CP"
      title="Chính sách bảo mật & xử lý dữ liệu cá nhân"
      description="Thông tin minh bạch về cách Co-Space Working thu thập, sử dụng, lưu trữ và bảo vệ dữ liệu cá nhân của khách hàng."
      currentPath="/privacy"
      showDraftNotice
    >
      <section className="grid gap-3">
        <h2 className="text-h2">1. Dữ liệu cá nhân được thu thập</h2>
        <ul className="grid list-disc gap-2 pl-5 leading-relaxed text-muted-foreground">
          <li>
            Thông tin định danh và liên hệ khi đăng ký: họ và tên, địa chỉ email, số điện thoại (tùy
            chọn), thời điểm và phiên bản chính sách đã đồng ý.
          </li>
          <li>
            Dữ liệu giao dịch đặt phòng: mã đặt phòng, phòng đã chọn, thời gian sử dụng, ghi chú đặt
            phòng, trạng thái thanh toán/hoàn tiền và lịch sử xác nhận qua email.
          </li>
          <li>
            Hệ thống lưu mật khẩu dưới dạng hàm băm một chiều (bcrypt) và không lưu mật khẩu dạng
            văn bản thuần.
          </li>
        </ul>
      </section>

      <section className="grid gap-3">
        <h2 className="text-h2">2. Mục đích xử lý & sự đồng ý của chủ thể dữ liệu</h2>
        <p className="leading-relaxed text-muted-foreground">
          Dữ liệu được xử lý trên cơ sở sự đồng ý tự nguyện của bạn khi đánh dấu xác nhận tại bước
          đăng ký tài khoản, nhằm phục vụ xác thực email, quản lý lịch đặt phòng, gửi email xác
          nhận/nhắc lịch/biên nhận và hỗ trợ tại quầy lễ tân.
        </p>
      </section>

      <section className="grid gap-3">
        <h2 className="text-h2">3. Thời hạn lưu trữ & hạ tầng xử lý</h2>
        <ul className="grid list-disc gap-2 pl-5 leading-relaxed text-muted-foreground">
          <li>
            Thông tin tài khoản được lưu trữ trong suốt thời gian tài khoản còn hoạt động để phục vụ
            tra cứu lịch sử đặt phòng và đối soát hóa đơn.
          </li>
          <li>
            Co-Space Working sử dụng dịch vụ gửi email giao dịch (SMTP) để chuyển phát thông báo đặt
            phòng và dịch vụ lưu trữ ảnh (Cloudinary) cho hình ảnh phòng công khai; chúng tôi không
            bán hoặc chia sẻ dữ liệu cá nhân cho bên thứ ba phục vụ quảng cáo.
          </li>
        </ul>
      </section>

      <section className="grid gap-3">
        <h2 className="text-h2">4. Quyền truy cập, chỉnh sửa & yêu cầu xóa dữ liệu</h2>
        <p className="leading-relaxed text-muted-foreground">
          Theo Nghị định 13/2023/NĐ-CP, bạn có quyền xem, cập nhật họ tên/số điện thoại hoặc thực
          hiện yêu cầu xóa & ẩn danh tài khoản trực tiếp tại trang{' '}
          <Link to="/account" className="font-medium text-foreground underline underline-offset-4">
            Tài khoản cá nhân
          </Link>{' '}
          (sau khi hoàn tất hoặc hủy các lịch đặt phòng đang chờ). Khi xóa tài khoản, email, họ tên,
          số điện thoại, mật khẩu và dấu vết đồng ý gắn với tài khoản sẽ được ẩn danh vĩnh viễn;
          lịch sử giao dịch kế toán chỉ giữ lại mã đơn ẩn danh theo quy định đối soát.
        </p>
      </section>

      <section className="grid gap-3">
        <h2 className="text-h2">5. Đầu mối liên hệ bảo vệ dữ liệu</h2>
        <p className="leading-relaxed text-muted-foreground">
          Nếu bạn có yêu cầu hỗ trợ hoặc khiếu nại liên quan đến dữ liệu cá nhân, vui lòng liên hệ
          qua email <span className="font-medium text-foreground">{contact.email}</span>, hotline{' '}
          <span className="font-medium text-foreground tabular-nums">{contact.hotline}</span> hoặc
          trực tiếp tại {contact.address}.
        </p>
      </section>
    </LegalDocumentLayout>
  );
}
