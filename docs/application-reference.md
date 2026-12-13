# Co-Space Working — API và luồng nghiệp vụ

[Quay lại README](../README.md). Các lệnh bên dưới chạy tại thư mục gốc dự án.

## 🌐 Giao Diện & Xác Thực Phía Client (Frontend Auth, Navigation & Session)

Ứng dụng React tại `apps/client` quản lý định tuyến bằng **React Router v7**, xác thực và phân quyền RBAC dựa trên JWT, giao diện "Editorial Minimalist" (Tailwind CSS v4 + shadcn/ui) có chế độ sáng/tối, và hỗ trợ đa thiết bị cùng các tiêu chuẩn trợ năng (a11y). Token, thành phần và quy tắc thiết kế được mô tả tại [`apps/client/DESIGN.md`](../apps/client/DESIGN.md).

### 1. Bảng Định Tuyến Tuyến Đường (Client Routes & Access Rules)

| Tuyến đường                             | Nội dung & Quyền truy cập                                                                                                                                                                                                                                                                                                                                                                                                        | Hành vi điều hướng & Quy tắc hiển thị                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/login`                                | Form đăng nhập (Email, mật khẩu, nút ẩn/hiện mật khẩu, liên kết đăng ký).                                                                                                                                                                                                                                                                                                                                                        | Người dùng đã đăng nhập tự động chuyển về trang đích theo role (`CUSTOMER` → `/`, `ADMIN` → `/admin`). Điền sẵn email và hiển thị thông báo thành công nếu nhận state từ trang Đăng ký. Hỗ trợ quay lại an toàn các đường dẫn kèm query string (`location.pathname + location.search`) qua `state.from`: `CUSTOMER` (`/rooms`, `/rooms/:id`, `/bookings`, `/bookings/:uuid`, `/booking-confirmation`, `/booking-confirmation/:uuid`, `/account`) và `ADMIN` (`/admin`, `/admin/*`, `/account`). |
| `/register`                             | Form đăng ký tài khoản khách hàng (`fullName`, `email`, `phoneNumber` tùy chọn, `password` + chỉ báo độ mạnh + lỗi theo field theo CWB-106, `confirmPassword`, nút ẩn/hiện mật khẩu, checkbox bắt buộc đồng ý `/terms` & `/privacy` mở tab mới).                                                                                                                                                                                 | Người dùng đã đăng nhập tự chuyển về trang đích theo role. Thiếu checkbox đồng ý không gửi request đăng ký. Đăng ký thành công → `/login` kèm email điền sẵn và banner thông báo thành công (chưa cấp phiên).                                                                                                                                                                                                                                                                                   |
| `/terms`, `/privacy`, `/booking-policy` | Trang công khai Điều khoản sử dụng, Chính sách bảo mật (Nghị định 13/2023) và Chính sách đặt phòng, hủy, đổi lịch & hoàn tiền (CWB-101).                                                                                                                                                                                                                                                                                         | Truy cập công khai qua link Footer hoặc form đăng ký; hiển thị thông tin liên hệ lễ tân và thông số policy đồng bộ từ `GET /api/v1/site-config`.                                                                                                                                                                                                                                                                                                                                                |
| `/forgot-password`                      | Form yêu cầu liên kết đặt lại mật khẩu (`email`).                                                                                                                                                                                                                                                                                                                                                                                | Nằm trong `AuthLayout` ngoài `GuestRoute` để cả khách và người dùng đang đăng nhập đều mở được. Hiển thị liên kết quay lại `/login` (khách) hoặc `/account` (đã đăng nhập).                                                                                                                                                                                                                                                                                                                     |
| `/reset-password`                       | Form đặt lại mật khẩu mới từ link email (`?token=...`), xóa token khỏi URL ngay khi nạp và giữ trong state cục bộ; có chỉ báo độ mạnh và map lỗi validation theo từng field (CWB-106).                                                                                                                                                                                                                                           | Nằm trong `AuthLayout` ngoài `GuestRoute`. Khi đặt lại mật khẩu thành công, tự động xóa ngầm session cục bộ hiện có (vì server đã tăng `tokenVersion`) để nút "Đăng nhập" vào thẳng `/login`.                                                                                                                                                                                                                                                                                                   |
| `/verify-email`                         | Trang xác thực email (CWB-87): nhận token từ query param `?token=...`, tự động xóa query khỏi URL ngay khi nạp để chống rò rỉ token qua Referer/lịch sử, cung cấp nút "Xác nhận kích hoạt" rõ ràng để gửi yêu cầu tiêu thụ token, ngăn email security scanner/prefetcher tự kích hoạt.                                                                                                                                           | Nằm trong `PublicLayout` ngoài `GuestRoute` để người dùng có thể kích hoạt khi đang hoặc chưa đăng nhập. Xác thực thành công hiển thị nút chuyển đến Đặt phòng hoặc Đăng nhập.                                                                                                                                                                                                                                                                                                                  |
| `/`                                     | Trang chào công khai: hiển thị trạng thái đăng nhập, nút Đăng xuất, liên kết Quản trị (nếu là `ADMIN`), liên kết Lịch sử đặt phòng (nếu là `CUSTOMER`), và khám phá danh sách phòng làm việc.                                                                                                                                                                                                                                    | Truy cập công khai cho cả khách vãng lai và người dùng đã đăng nhập.                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `/admin`                                | Trang quản trị phòng làm việc dành cho vai trò `ADMIN`: danh sách phòng phân trang, xem tiện ích/ảnh, form inline tạo và chỉnh sửa phòng dùng chung, quản lý danh sách URL ảnh thủ công.                                                                                                                                                                                                                                         | Khách chưa đăng nhập → chuyển hướng sang `/login` (lưu vị trí `from`). Tài khoản `CUSTOMER` truy cập → hiển thị giao diện **403 - Không có quyền truy cập**, không tự đăng xuất và không chuyển hướng login.                                                                                                                                                                                                                                                                                    |
| `/admin/bookings`                       | Trang quản trị đặt phòng dành cho vai trò `ADMIN`: tra cứu đơn theo mã một phần ($\ge 4$ ký tự, không phân biệt hoa thường), khách hàng, phòng, trạng thái đặt phòng, trạng thái thanh toán, khoảng ngày VN `from`/`to` ($\le 92$ ngày), đơn cần xử lý (CWB-91), đơn cần hoàn tiền (`needsRefund`), kết hợp logic AND và đồng bộ `RevenueSummary`; form đặt phòng trực tiếp cho khách vãng lai hoặc khách có tài khoản (CWB-99). | Khách chưa đăng nhập → chuyển hướng sang `/login` (lưu vị trí `from`). Tài khoản `CUSTOMER` truy cập → hiển thị giao diện **403 - Không có quyền truy cập**, không tự đăng xuất và không chuyển hướng login.                                                                                                                                                                                                                                                                                    |
| `/admin/audit`                          | Lịch sử thao tác (CWB-67) dành cho `ADMIN`: lọc theo đối tượng, thao tác, ID; phân trang 20 sự kiện/trang; hiển thị trường thay đổi trước → sau.                                                                                                                                                                                                                                                                                 | Như `/admin`: chưa đăng nhập → `/login`; `CUSTOMER` → giao diện 403.                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `/admin/closures`                       | Quản lý khung đóng cửa (CWB-86) dành cho `ADMIN`: danh sách lịch nghỉ lễ/bảo trì toàn cơ sở hoặc theo phòng, lọc theo phòng và khung sắp tới, thêm/sửa/xóa và cảnh báo xung đột với booking hiện có.                                                                                                                                                                                                                             | Như `/admin`: chưa đăng nhập → `/login`; `CUSTOMER` → giao diện 403.                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `/admin/emails`                         | Email thông báo (CWB-68, CWB-91) dành cho `ADMIN`: trạng thái gửi email xác nhận/nhắc lịch/cảnh báo phòng không khả dụng/hủy, lọc theo loại email và trạng thái, nút gửi lại cho email `FAILED`/`SKIPPED`.                                                                                                                                                                                                                       | Như `/admin`: chưa đăng nhập → `/login`; `CUSTOMER` → giao diện 403.                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `/booking-confirmation`                 | Màn hình xác nhận đặt phòng thành công: hiển thị mã đặt phòng, thông tin phòng, thời gian, trạng thái, liên kết xem chi tiết/lịch sử và hướng dẫn thanh toán tại quầy.                                                                                                                                                                                                                                                           | Nhận dữ liệu đặt phòng qua router state sau khi tạo thành công. Truy cập trực tiếp không có state sẽ hiển thị giao diện fallback thông báo thân thiện và nút quay lại danh sách phòng.                                                                                                                                                                                                                                                                                                          |
| `/bookings`                             | Trang lịch sử đặt phòng dành cho vai trò `CUSTOMER`: danh sách đơn phân trang (10 đơn/trang), 4 bộ lọc (Tất cả, Sắp tới, Đã kết thúc, Đã hủy) đồng bộ URL `?view=`, hiển thị rõ mã đơn, ngày giờ, số tiền, trạng thái, nhãn "Đang diễn ra" và trạng thái hoàn tiền.                                                                                                                                                              | Khách chưa đăng nhập → chuyển hướng sang `/login`. Vai trò `ADMIN` truy cập → chuyển về trang chủ `/`. Đổi tài khoản tự động làm mới dữ liệu, không rò rỉ đơn của phiên cũ.                                                                                                                                                                                                                                                                                                                     |
| `/bookings/:id`                         | Trang chi tiết đặt phòng dành cho vai trò `CUSTOMER`: tải trực tiếp dữ liệu từ API bằng UUID, kiểm tra quyền sở hữu IDOR phía server, hiển thị đầy đủ thông tin phòng, giờ VN, tiền và trạng thái.                                                                                                                                                                                                                               | Khách chưa đăng nhập → chuyển hướng sang `/login`. Đơn không tồn tại hoặc thuộc người khác → hiển thị thông báo không tìm thấy (404), kèm liên kết quay lại lịch sử và danh sách phòng.                                                                                                                                                                                                                                                                                                         |
| Đường dẫn khác                          | Giao diện 404 Not Found thân thiện.                                                                                                                                                                                                                                                                                                                                                                                              | Cung cấp liên kết đưa người dùng quay trở về trang chủ `/`.                                                                                                                                                                                                                                                                                                                                                                                                                                     |

### 2. Quản Lý Phiên Làm Việc (Session Storage & Lifecycle)

- **Lưu trữ Token:** JWT Access Token được lưu trữ tại `localStorage` dưới khóa định danh `cospace.accessToken`. Hệ thống **tuyệt đối không lưu mật khẩu** hay thông tin nhạy cảm ở client.
- **Đọc phiên khi tải lại trang (Reload):** Ứng dụng giải mã an toàn các claims `sub`, `role`, `exp` từ payload JWT để hiển thị thông tin và định hướng route. Nếu token bị rỗng, hỏng cấu trúc, thiếu claim bắt buộc hoặc đã quá hạn (`exp * 1000 <= Date.now()`), token sẽ bị xóa khỏi `localStorage` và chuyển về trạng thái chưa đăng nhập.
- **Tự động hủy phiên theo thời gian:** Hệ thống tự động thiết lập bộ đếm thời gian (`setTimeout`) dựa trên thời điểm hết hạn `exp`. Khi phiên hết hiệu lực trên route bảo vệ (`/bookings*`, `/booking-confirmation*`, `/account`, `/admin*`) hoặc `/rooms/:id`, ứng dụng chuyển về `/login` kèm thông báo hết phiên và lưu `state.from` (`pathname + search`); trên route công khai (`/`, `/rooms`, `/terms`, `/privacy`, `/booking-policy`, `/verify-email`, `/forgot-password`, `/reset-password`), ứng dụng chỉ xóa ngầm session cục bộ mà không hiển thị cảnh báo hay chuyển hướng.
- **Đồng bộ đa tab & Cảnh báo/Gia hạn phiên (CWB-102):** Thông qua sự kiện `window.addEventListener('storage')`, nếu người dùng đăng xuất ở một tab khác, các tab ở route bảo vệ sẽ đồng bộ về `/login` (xóa sạch `state.from`), còn các tab ở route công khai chỉ xóa ngầm session cục bộ tại chỗ. Trong cửa sổ 15 phút cuối trước `exp`, nếu người dùng còn tương tác và chưa chạm trần `SESSION_MAX_LIFETIME` (`12h`), client tự gọi `POST /api/v1/auth/extend-session` ngầm để gia hạn và đồng bộ sang các tab khác. Nếu không tương tác, client bật dialog `SessionExpiryDialog` trước `exp` 5 phút (hỗ trợ bàn phím, trả focus về ô đang nhập khi đóng bằng `Esc`/"Để sau", chuyển sang thông báo chạm trần tối đa ở 5 phút cuối của trần `12h`). Khi hết hạn tự động trên trang bảo vệ hoặc `/rooms/:id`, client điều hướng về `/login` kèm `state.from`.

### 3. Tích Hợp API & Axios Interceptor

Tất cả các lệnh gọi API được đóng gói qua `apiClient` tại `apps/client/src/services/api.ts` và module `authApi` tại `apps/client/src/services/auth.api.ts`:

- **Request Interceptor:** Tự động đính kèm header `Authorization: Bearer <token>` nếu có token trong `localStorage`. Tự động bỏ qua việc gắn token đối với các endpoint xác thực/cấu hình công khai (`/auth/login`, `/auth/register`, `/auth/forgot-password`, `/auth/reset-password`, `/auth/verify-email`, `/site-config`).
- **Response Interceptor:**
  - Bắt mã lỗi `401 Unauthorized`:
    - Nếu là request đến các endpoint xác thực/cấu hình công khai (`/auth/login`, `/auth/register`, `/auth/forgot-password`, `/auth/reset-password`, `/auth/verify-email`, `/site-config`): Giữ nguyên trạng thái form/luồng token, không coi là hết phiên làm việc.
    - Nếu là `GET /me` bị `401` khi người dùng đang đứng trên route công khai (`/`, `/rooms*`, `/terms`, `/privacy`, `/booking-policy`, `/verify-email`, `/forgot-password`, `/reset-password`): Chỉ xóa ngầm session cục bộ (`localStorage` + state), không bật cảnh báo hết phiên và không ép chuyển hướng `/login`.
    - Nếu là request nghiệp vụ khác có token (hoặc bất kỳ `401` nào khi đang ở route bảo vệ như `/bookings*`, `/booking-confirmation*`, `/account`, `/admin*`): Kiểm tra token gửi đi có khớp với token phiên hiện tại hay không. Nếu khớp, xóa token trong `localStorage` và chuyển người dùng về `/login` kèm thông báo hết phiên và `state.from` (`pathname + search` nếu là route cho phép quay lại; giữ nguyên `state.from` sẵn có nếu đang ở `/login`).
    - **Chống race condition phiên cũ:** Phản hồi `401` đến muộn từ request mang token cũ sẽ bị bỏ qua và không xóa token của phiên đăng nhập mới.
  - Mã lỗi `403 Forbidden`: Giữ nguyên phiên làm việc, không tự động đăng xuất.

### 4. Yêu Cầu Cấu Hình SPA Fallback Khi Triển Khai (Production Deployment)

Vì ứng dụng sử dụng React Router với HTML5 History API (`BrowserRouter`), các yêu cầu HTTP truy cập trực tiếp hoặc khi người dùng refresh tại các đường dẫn như `/login`, `/register`, `/admin` cần phải được máy chủ web phục vụ file `index.html`.

- **Nginx:**
  ```nginx
  location = /index.html {
      add_header Cache-Control "no-cache" always;
      add_header X-Frame-Options "SAMEORIGIN" always;
      add_header X-Content-Type-Options "nosniff" always;
      add_header Referrer-Policy "strict-origin-when-cross-origin" always;
  }

  location / {
      try_files $uri $uri/ /index.html;
  }
  ```
- **Apache (.htaccess):**
  ```apache
  <IfModule mod_rewrite.c>
      RewriteEngine On
      RewriteBase /
      RewriteRule ^index\.html$ - [L]
      RewriteCond %{REQUEST_FILENAME} !-f
      RewriteCond %{REQUEST_FILENAME} !-d
      RewriteRule . /index.html [L]
  </IfModule>
  ```
- **Vercel / Netlify:** Đã có cấu hình mặc định hoặc thêm file `vercel.json` / `_redirects` (`/* /index.html 200`).

### 5. Đánh Giá Bảo Mật & Giới Hạn Của `localStorage`

- **Rủi ro XSS (Cross-Site Scripting):** Dữ liệu trong `localStorage` có thể bị truy cập bởi bất kỳ mã JavaScript nào thực thi trên cùng domain. Nếu ứng dụng có lỗ hổng XSS (chèn mã độc qua thư viện bên thứ ba hoặc nội dung chưa được khử khuẩn), mã độc có thể đánh cắp Access Token.
- **Khuyến nghị cho môi trường Production cao cấp:**
  1. Với các hệ thống yêu cầu bảo mật cao (như thanh toán, dữ liệu nhạy cảm), giải pháp tốt nhất là lưu JWT trong **`httpOnly`, `Secure`, `SameSite=Strict` Cookies**. Cookie `httpOnly` hoàn toàn không thể đọc bằng JavaScript phía client, qua đó vô hiệu hóa nguy cơ đánh cắp token qua XSS.
  2. Triển khai cơ chế **Refresh Token Rotation** (kết hợp Access Token ngắn hạn ~15 phút và Refresh Token trong cookie) để giảm thiểu tối đa cửa sổ rủi ro.
  3. Áp dụng Content Security Policy (CSP) chặt chẽ để ngăn chặn việc nạp script tùy tiện.

### 6. Tách Bundle Theo Route (CWB-58)

- Mọi trang và hai layout `AuthLayout`/`AdminLayout` được nạp bằng `React.lazy`. Guard `GuestRoute`/`AdminRoute`/`CustomerRoute` vẫn nạp sẵn, nên RBAC và chuyển hướng chạy trước khi tải bất kỳ code admin nào: khách và customer không bao giờ tải chunk admin.
- `LazyMotion` nạp bộ tính năng `domAnimation` qua dynamic import (`src/lib/motion-features.ts`, thử lại 1 lần), không chặn lần render đầu (hạ từ `domMax` trong CWB-125 sau khi thay các chỉ báo `layoutId` bằng CSS transitions thuần).
- `RouteSuspense` (Suspense + error boundary) bọc outlet của các layout và các layout lazy: trong lúc tải hiện `PageLoading`. Nếu tải chunk lỗi (mất mạng, vừa deploy bản mới), trang hiện `ErrorState` "Không thể tải trang" kèm nút tải lại, layout vẫn dùng được và lỗi tự xóa khi người dùng chuyển route.
- `vite.config.ts` tách React/React Router thành chunk `vendor-react` để giữ cache qua các lần deploy mã app. Không nâng `chunkSizeWarningLimit`.
- Số đo build production (Vite 6): JS entry giảm từ 677.81 KB (gzip 218.30 KB) xuống 566.44 KB (gzip 183.09 KB), gồm `index` 302.57 KB và `vendor-react` 263.87 KB; `motion-features` 97 KB tải async (CWB-58; tới CWB-125 hạ `domMax` xuống `domAnimation` còn ~52 KB và tách `RoomDetailPage` khỏi GSAP/`SplitReveal`). Đo trên viewport Pixel 7: lần đầu vào `/` tải 816 KB JS chưa nén (gồm gsap của landing), chuyển sang `/rooms` thêm 27 KB, `/login` thêm 101 KB (zod + form auth); `/admin` khi chưa đăng nhập chuyển về `/login` mà không tải chunk admin.

---

## 🔐 API Xác Thực (Authentication API)

- **Đăng ký tài khoản (Customer):** `POST /api/v1/auth/register`
  - Body: `{ email, password, fullName, phoneNumber?, acceptedTerms: true }`
  - Mật khẩu tối thiểu 8 ký tự (Unicode code points), tối đa 72 UTF-8 bytes, hỗ trợ passphrase & Unicode không ép ký tự hoa/số/đặc biệt (NIST 800-63B, CWB-106); từ chối chuỗi lặp 1 ký tự, danh sách mật khẩu phổ biến offline và mật khẩu trùng/chứa phần local của email (lỗi trả `400 VALIDATION_ERROR` kèm `details[{ field: 'password', message }]`). Role luôn là `CUSTOMER`. Thiếu `acceptedTerms: true` hoặc gửi kèm `termsAcceptedAt`/`termsVersion` từ client bị từ chối với `400 VALIDATION_ERROR`; server tự đóng dấu `termsAcceptedAt = now` và `termsVersion = '2026-11'` (CWB-101).
  - Tài khoản mới được khởi tạo ở trạng thái chưa xác thực email (`emailVerifiedAt: null`). Trong cùng database transaction tạo user, hệ thống ghi một sự kiện outbox `EMAIL_VERIFICATION` để gửi email kích hoạt tài khoản kèm token một lần (CWB-87).
  - Rate limit (CWB-78) 10 yêu cầu/IP/1 giờ; mọi yêu cầu đều được tính (kể cả lỗi validation). Vượt ngưỡng trả `429 TOO_MANY_REQUESTS`.
  - **Quyết định Product & Trade-off (CWB-87 - AC4):** Hệ thống quyết định giữ nguyên phản hồi `409 EMAIL_ALREADY_EXISTS` và chuẩn hóa email (chữ thường, cắt khoảng trắng thừa) khi đăng ký trùng email nhằm bảo toàn tính tương thích API và tối ưu trải nghiệm người dùng (ngay lập tức biết email đã có tài khoản để chuyển sang đăng nhập hoặc khôi phục mật khẩu). Quyết định này chấp nhận việc endpoint đăng ký tiết lộ sự tồn tại của email (không trung tính hóa để chống account enumeration); ngược lại, luồng quên mật khẩu (`POST /api/v1/auth/forgot-password`) và gửi lại email xác thực (`POST /api/v1/auth/resend-verification`) duy trì phản hồi trung tính (generic response) để bảo vệ quyền riêng tư người dùng.
- **Đăng nhập:** `POST /api/v1/auth/login`
  - Body: `{ email, password }`
  - Password không rỗng và tối đa 72 UTF-8 bytes (tài khoản cũ có mật khẩu yếu vẫn đăng nhập bình thường để tự đổi mật khẩu, CWB-106); vượt giới hạn 72 bytes trả `400 VALIDATION_ERROR`.
  - Trả về JWT Access Token (HS256), mặc định 1 giờ, chứa `{ sub, role, tv, sa, mse, iat, exp }` (với `sa` là thời điểm bắt đầu phiên và `mse` là trần tối đa `sa + SESSION_MAX_LIFETIME`); `data.expiresIn` luôn khớp thời hạn token (giây). Dữ liệu `user` trả về kiểu `SafeUser` chứa `emailVerifiedAt` (`string | null`).
  - Tài khoản bị admin khóa (CWB-79) trả `403 ACCOUNT_LOCKED`, không có token. Trạng thái khóa chỉ lộ ra khi mật khẩu đúng; sai mật khẩu vẫn là `401 INVALID_CREDENTIALS`.
  - Người dùng chưa xác thực email vẫn có thể đăng nhập bình thường và xem phòng/hồ sơ cá nhân, nhưng bị chặn khi đặt phòng cho đến khi hoàn tất xác thực.
  - **Rate limit (CWB-33, CWB-108):** chỉ tính lần xác thực thất bại thật (`401`/`403` sau validation; request bị limiter khác chặn `429` hoặc lỗi server `5xx` không bị tính), cửa sổ 15 phút; vượt ngưỡng trả `429 TOO_MANY_REQUESTS` (cùng một thông báo cho mọi limiter): 10 lần sai / cặp IP + email (thành công reset đúng cặp đó, không reset tài khoản khác cùng IP), 20 lần sai / email trên mọi IP (thành công của tài khoản đó reset), 50 lần sai / IP (không reset khi thành công; IPv6 gom `/56`). Đánh đổi đã chấp nhận: giới hạn theo email cho phép kẻ tấn công cố ý khóa đăng nhập của một email tối đa 15 phút.
  - Khi email không tồn tại/đã ẩn danh, server vẫn so sánh mật khẩu với một hash giả sinh lúc nạp module bằng đúng `BCRYPT_SALT_ROUNDS`, nên thời gian phản hồi không lộ sự tồn tại của email.
- **Gia hạn phiên trượt (Sliding Session, CWB-102, ADR 0003):** `POST /api/v1/auth/extend-session`
  - Yêu cầu `verifyToken` và body rỗng `{}` (`VALIDATION_ERROR` 400 nếu có field thừa).
  - Kiểm tra trực tiếp DB (`token_version`, `locked_at`, `deleted_at` — thu hồi tức thì mọi phiên đã đổi/reset mật khẩu, đăng xuất mọi thiết bị, khóa hoặc xóa tài khoản với `401 UNAUTHORIZED`).
  - Kiểm tra trần tuyệt đối `mse` (mặc định `12h` từ lúc đăng nhập/đổi mật khẩu): nếu đã chạm trần trả `401 SESSION_MAX_LIFETIME_EXCEEDED`; nếu còn hạn, cấp JWT mới giữ nguyên `sa`/`mse` với `expiresIn = min(JWT_EXPIRES_IN, mse - now)`.
  - Rate limit: 20 lần thất bại / 15 phút / IP (`extendSessionIpRateLimiter`, không tính `2xx`, `429` và `5xx`) và 15 lần / 15 phút / tài khoản (`extendSessionUserRateLimiter`). Không ghi log token.

Email, `fullName` và `phoneNumber` giới hạn 191 ký tự theo schema MySQL. Email trùng trả `409 EMAIL_ALREADY_EXISTS`; unique constraint khác trả `409 RESOURCE_CONFLICT`.

- **Xác thực email (CWB-87):** `POST /api/v1/auth/verify-email` với body `{ token }`.
  - Endpoint công khai (không yêu cầu đăng nhập) để tiêu thụ token xác thực gửi trong email kích hoạt.
  - Token là 32 byte ngẫu nhiên (base64url, 43 ký tự). Bảng `email_verification_tokens` lưu SHA-256 của token, `userId`, thời điểm hết hạn `expiresAt` (30 phút kể từ lúc cấp).
  - Tiêu thụ token nguyên tử trong database transaction: khóa dòng `users` trước (`FOR UPDATE`), từ chối tài khoản đã xóa hoặc đang bị khóa, xác nhận token chưa hết hạn và chưa dùng, cập nhật `emailVerifiedAt = now()` trên bảng `users`, đánh dấu tiêu thụ token để chống replay, và xóa mọi token xác thực chưa dùng còn lại của tài khoản.
  - Token sai/hết hạn/đã dùng hoặc thuộc tài khoản đã xóa/bị khóa trả `400 INVALID_VERIFICATION_TOKEN`.
  - Rate limit: 10 lần thất bại / 15 phút / IP (`verifyEmailRateLimiter`); các lần gọi thành công không bị tính vào giới hạn này.
- **Gửi lại email xác thực (CWB-87):** `POST /api/v1/auth/resend-verification`.
  - Endpoint yêu cầu xác thực người dùng (`verifyToken`). Người dùng có thể yêu cầu gửi lại từ thông báo banner tại trang Tài khoản hoặc màn hình đặt phòng.
  - Phản hồi trung tính: Luôn trả về `200` kèm thông điệp chung (`"Nếu tài khoản chưa xác thực, email xác thực mới đã được gửi. Vui lòng kiểm tra hộp thư."`) để không tiết lộ trạng thái tài khoản.
  - Nếu tài khoản đã xác thực (`emailVerifiedAt !== null`), đã xóa (`deletedAt !== null`), đang bị khóa (`lockedAt !== null`) hoặc không tìm thấy người dùng, hệ thống âm thầm bỏ qua (no-op) mà không gửi email hay báo lỗi; worker outbox cũng đánh dấu `SKIPPED` (`ACCOUNT_DELETED` / `ACCOUNT_LOCKED`) nếu trạng thái đổi trước lúc gửi.
  - Khi chưa xác thực: ghi nhận bản ghi `EMAIL_VERIFICATION` vào bảng `email_outbox` kèm `userId` trong database transaction, sau đó kích hoạt worker nền sinh token mới và gửi email chứa đường link xác thực.
  - Rate limit: 5 yêu cầu / 15 phút / tài khoản (`resendVerificationRateLimiter`). Vượt ngưỡng trả `429 TOO_MANY_REQUESTS`.
- **Quên mật khẩu (CWB-64, cập nhật CWB-112):** `POST /api/v1/auth/forgot-password` với body `{ email }`.
  - Luôn trả `200` cùng một thông điệp, và trả ngay, dù email có đăng ký hay không. Việc tìm tài khoản, tạo token và gửi email chạy nền (được graceful shutdown chờ), nên thời gian phản hồi không tiết lộ email có tồn tại.
  - Token là 32 byte ngẫu nhiên (base64url, 43 ký tự). Bảng `password_reset_tokens` chỉ lưu SHA-256 của token; hiệu lực 30 phút. Khi cấp mới dưới khóa dòng `users` (`FOR UPDATE`), hệ thống từ chối tài khoản đã xóa hoặc đang bị khóa, chỉ dọn các token đã hết hạn (`expiresAt <= now`) và giữ nguyên các link chưa hết hạn trước đó để lỗi SMTP tạm thời ở lần gửi sau không làm hỏng link hợp lệ đã gửi.
  - Thiếu/sai cấu hình SMTP thì không tạo token. Gửi email lỗi thì xóa token vừa tạo. Log chỉ ghi user id, không ghi email hay token.
  - Link email: `${CLIENT_URL}/reset-password?token=...`, nên `CLIENT_URL` phải là URL công khai của frontend.
  - Rate limit 5 yêu cầu/IP/15 phút; mọi yêu cầu đều được tính.
- **Đặt lại mật khẩu:** `POST /api/v1/auth/reset-password` với body `{ token, newPassword }` (cùng chính sách mật khẩu CWB-106 như đăng ký).
  - Token được tiêu thụ nguyên tử dưới khóa dòng `users` (`FOR UPDATE`): từ chối tài khoản đã xóa hoặc đang bị khóa, chỉ cập nhật khi chưa dùng và chưa hết hạn nên khi hai request đồng thời thì chỉ một request thành công. Kiểm tra trùng phần local của email chỉ chạy sau khi xác thực token/trạng thái tài khoản hợp lệ (chống lộ danh tính email qua token sai) và trước khi đánh dấu đã dùng (nên mật khẩu bị từ chối không làm hỏng link). Đặt lại thành công sẽ tăng `token_version` (thu hồi ngay các JWT đã cấp trước đó theo CWB-77) và xóa toàn bộ link reset chưa dùng còn lại của tài khoản.
  - Token sai/hết hạn/đã dùng hoặc thuộc tài khoản đã xóa/bị khóa trả `400 INVALID_RESET_TOKEN`. Rate limit 10 lần thất bại/IP/15 phút.
  - Client: liên kết "Quên mật khẩu?" ở trang đăng nhập, trang `/forgot-password` và `/reset-password` (nằm trong `AuthLayout`, ngoài `GuestRoute` để người dùng đang đăng nhập vẫn mở được). Token được xóa khỏi URL ngay khi trang mở; khi đặt lại mật khẩu thành công, session cục bộ hiện có (nếu đang đăng nhập) sẽ được xóa ngầm tại chỗ để nút "Đăng nhập" đi thẳng vào `/login`.

Biến môi trường cần thiết trong `apps/server/.env`:

- `JWT_SECRET`: Khóa bí mật ký JWT (bắt buộc, tối thiểu 32 ký tự).
- `JWT_EXPIRES_IN`: Số nguyên dương kèm đơn vị `s`, `m`, `h`, `d` (mặc định `1h`, ví dụ `15m`); cấu hình không hợp lệ khiến server từ chối khởi động.
- `SESSION_MAX_LIFETIME`: Thời gian tối đa tuyệt đối của một phiên trượt tính từ lúc đăng nhập hoặc đổi mật khẩu, cùng định dạng `s`, `m`, `h`, `d` (mặc định `12h`, bắt buộc `>= JWT_EXPIRES_IN`; CWB-102).
- `BCRYPT_SALT_ROUNDS`: Số nguyên từ 10 đến 14 (mặc định `10`); không chấp nhận số thập phân.
- `CONTACT_ADDRESS`, `CONTACT_HOTLINE`, `CONTACT_EMAIL`, `CONTACT_MAPS_URL`: Nguồn cấu hình liên hệ duy nhất cho email giao dịch đặt phòng, Footer và các trang chính sách (CWB-101; có default demo an toàn; `CONTACT_MAPS_URL` chỉ nhận chuỗi rỗng để ẩn link hoặc URL `https://`).
- `VNPAY_TMN_CODE`, `VNPAY_HASH_SECRET`, `VNPAY_PAYMENT_URL`, `VNPAY_RETURN_URL`, `VNPAY_ENABLE_MOCK`: Cấu hình cổng thanh toán trực tuyến VNPay (CWB-104). Để trống cả 4 biến chính (`VNPAY_ENABLE_MOCK=false`) để tắt thanh toán online; thiếu một phần, secret < 16 ký tự, URL không hợp lệ hoặc bật `VNPAY_ENABLE_MOCK=true` ở `NODE_ENV=production` khiến server từ chối khởi động (không log secret).

Endpoint công khai đồng bộ cấu hình venue/policy: `GET /api/v1/site-config` trả về `{ contact, bookingPolicy, onlinePayment }` từ `ENV.CONTACT`, hằng số policy và trạng thái kích hoạt VNPay (`{ enabled, provider: 'VNPAY' | null }`).

### Chạy test auth

`npm test` chạy unit/API tests với repository giả lập, bcrypt/JWT thật và cấu hình test riêng; không kết nối database development. `npm run typecheck:tests --workspace=apps/server` kiểm tra TypeScript của cả test và cấu hình Vitest.

Để chạy integration tests với MySQL thật:

1. Tạo database riêng có tên kết thúc bằng `_test`, ví dụ `cospace_test`, với tài khoản MySQL chỉ có quyền trên database đó.
2. Cấu hình `TEST_DATABASE_URL` trong `apps/server/.env` hoặc environment. Không trỏ tới schema của `DATABASE_URL`.
3. Apply các migration hiện có vào test database bằng `prisma migrate deploy` với `DATABASE_URL` của riêng tiến trình đó trỏ đến test database; không thay đổi URL development đã lưu.
4. Chạy `npm run test:integration --workspace=apps/server`.

Integration tests từ chối chạy nếu thiếu URL hoặc dùng schema không hợp lệ/trùng schema development. Cleanup chỉ nhắm các email có UUID của lần chạy hiện tại; không xóa dữ liệu cũ bằng điều kiện chứa `test_`.

---

## 👤 API Tài Khoản Cá Nhân (`/api/v1/me`, CWB-63)

Áp dụng cho mọi vai trò đã đăng nhập (`CUSTOMER`, `ADMIN`). Mọi thao tác luôn dùng tài khoản trong JWT đã xác thực (`sub`); request không thể chỉ định `userId`, nên không có IDOR. Không có/sai token → `401`; token hợp lệ nhưng tài khoản đã bị xóa → `401`. Không nhận query parameter.

| Endpoint                     | Body                                                                                                      | Thành công                                                                             | Lỗi                                                                                                                                                                                                                                                                                                 |
| ---------------------------- | --------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/v1/me`             | —                                                                                                         | `200` `SafeUser` (`id`, `email`, `fullName`, `phoneNumber`, `role`, `emailVerifiedAt`) | `401`                                                                                                                                                                                                                                                                                               |
| `PATCH /api/v1/me`           | `fullName?` (1–191 ký tự), `phoneNumber?` (`""`/`null` để xóa)                                            | `200` `SafeUser` đã cập nhật                                                           | `400 VALIDATION_ERROR` với body rỗng hoặc field khác (`role`, `email`, `id`, `passwordHash`...); `401`; `403 ACCOUNT_LOCKED`                                                                                                                                                                        |
| `POST /api/v1/me/password`   | `currentPassword`, `newPassword` (chính sách CWB-106: 8 ký tự–72 byte, khác mật khẩu cũ/email/common/lặp) | `200` `{ accessToken, tokenType, expiresIn, user }`                                    | `400 INVALID_CURRENT_PASSWORD`; `400 VALIDATION_ERROR` (kèm `details[]` theo field); `401`; `403 ACCOUNT_LOCKED`; `429 TOO_MANY_REQUESTS` sau 5 lần sai trong 15 phút/tài khoản                                                                                                                     |
| `POST /api/v1/me/logout-all` | — (body/query phải rỗng)                                                                                  | `200` `data: null`; mọi token của tài khoản (kể cả token đang dùng) bị thu hồi         | `400 VALIDATION_ERROR` nếu có field; `401`                                                                                                                                                                                                                                                          |
| `POST /api/v1/me/deletion`   | `currentPassword` (CWB-88, chỉ `CUSTOMER`)                                                                | `200` `data: null`; tài khoản bị ẩn danh hóa, mọi token bị thu hồi                     | `400 INVALID_CURRENT_PASSWORD`; `400 VALIDATION_ERROR`; `403 ACCOUNT_DELETION_FORBIDDEN` (ADMIN); `403 ACCOUNT_LOCKED`; `409 ACCOUNT_HAS_ACTIVE_BOOKINGS` với `details.bookings[]` (`id`, `bookingCode`, `roomName`, `startTime`, `endTime`); `429` (chung hạn mức sai mật khẩu với `/me/password`) |

- Sai mật khẩu hiện tại trả `400` (không phải `401`) để không kết thúc phiên đang dùng. Mật khẩu mới được hash bằng bcrypt (`BCRYPT_SALT_ROUNDS`), không bao giờ được trả về hay ghi log.
- **Thu hồi token phía server (CWB-77):** bảng `users` có cột `token_version` (`INT NOT NULL DEFAULT 0`). JWT mang thêm claim `tv` (cùng `sub`, `role`, `sa`, `mse`, `iat`, `exp`; không thêm dữ liệu cá nhân). `verifyToken` đọc `token_version` theo khóa chính ở **mọi** request có xác thực (không cache, để thu hồi có hiệu lực ngay trên mọi instance) và trả `401 UNAUTHORIZED` "Token không hợp lệ hoặc đã hết hạn" khi `tv` khác giá trị lưu trữ hoặc tài khoản không còn tồn tại — không tiết lộ lý do cụ thể. Token phát hành trước CWB-77 (không có `tv`) được coi là `tv = 0`, nên deploy migration không làm mất phiên đang có.
  - **Đổi mật khẩu** (`POST /me/password`): cập nhật hash và tăng `token_version` trong cùng một câu lệnh; phiên hiện tại tiếp tục bằng token mới trong response, mọi token cũ (thiết bị khác) nhận `401` và client tự đăng xuất qua interceptor 401 hiện có.
  - **Đặt lại mật khẩu** (`POST /auth/reset-password`): tăng `token_version` trong cùng transaction tiêu thụ reset token, nên mọi token đã phát hành trước đó nhận `401`.
  - **Đăng xuất mọi thiết bị** (`POST /me/logout-all`, nút "Đăng xuất mọi thiết bị" trong thẻ "Phiên đăng nhập" ở `/account`, có hộp thoại xác nhận): tăng `token_version`, kể cả phiên đang gọi; client xóa token và chuyển về `/login`.
  - Sai mật khẩu hiện tại không thu hồi phiên nào. Lỗi đọc DB khi kiểm tra phiên trả `500`, không bao giờ cho request đi tiếp.
- **Xóa tài khoản / ẩn danh hóa (CWB-88, cập nhật CWB-112, Nghị định 13/2023):** `POST /me/deletion` yêu cầu nhập lại mật khẩu. Bị chặn `403 ACCOUNT_LOCKED` nếu tài khoản đang bị khóa (kể cả khi bị khóa song song dưới row lock) và bị chặn `409` khi còn booking `CONFIRMED` chưa kết thúc (`end_time > now`, gồm cả booking đang diễn ra); khách phải hủy trước. Không xóa cứng (Booking tham chiếu User với `onDelete: Restrict`), mà trong một transaction khóa dòng `users` (`SELECT ... FOR UPDATE`, cùng thứ tự khóa với tạo/đổi lịch booking và khóa tài khoản nên các thao tác chạy song song được tuần tự hóa an toàn):
  - `email` → `deleted-<id>@deleted.invalid` (duy nhất, không định danh, TLD `.invalid` không định tuyến thư); `full_name` → "Tài khoản đã xóa"; `phone_number` → `NULL`; `password_hash` → giá trị không phải bcrypt (không mật khẩu nào khớp); `email_verified_at` → `NULL`; `deleted_at` (cột mới) → thời điểm xóa; `token_version` + 1.
  - Xóa mọi reset token và verification token; email `QUEUED` của tài khoản/booking của tài khoản chuyển `SKIPPED` (`last_error = ACCOUNT_DELETED`). Worker outbox kiểm tra `deleted_at` ở mọi lần gửi, nên admin requeue cũng không gửi tới địa chỉ đã ẩn danh.
  - Booking, refund, doanh thu, báo cáo và audit giữ nguyên. Đăng nhập bằng tài khoản đã xóa trả `401 INVALID_CREDENTIALS` giống email không tồn tại; email gốc được giải phóng và có thể đăng ký tài khoản mới. Ghi chú (`note`) khách tự nhập trên booking cũ không bị sửa.
  - Client: thẻ "Xóa tài khoản" ở `/account` (chỉ hiện với `CUSTOMER`) mở hộp thoại xác nhận có ô mật khẩu (Enter để gửi, Esc để đóng, focus trả về nút); lỗi `409` liệt kê mã booking cần hủy; thành công thì xóa token và chuyển về `/login`.
- **Client:** trang `/account` (guard `AuthenticatedRoute`, liên kết "Tài khoản" trên header) cho sửa họ tên/số điện thoại, đổi mật khẩu (kèm chỉ báo độ mạnh và map lỗi theo field, CWB-106) và đăng xuất mọi thiết bị, có trạng thái loading/lỗi/thử lại. Sau khi refresh, `AuthContext` gọi `GET /me` để khôi phục tên/email trên header (token chỉ chứa `id`/`role`); vẫn lưu token như trước, không lưu thêm dữ liệu hồ sơ vào `localStorage`.

---

## 🚪 API Danh Sách & Chi Tiết Phòng (Room API)

Cung cấp các endpoint công khai (không cần xác thực) phục vụ tìm kiếm, lọc và xem chi tiết phòng làm việc.

### 1. Danh sách phòng: `GET /api/v1/rooms`

Hỗ trợ phân trang và bộ lọc linh hoạt:

- **Query Parameters**:
  - `page` (tùy chọn): Số nguyên dương $\ge 1$, mặc định `1`; request tạo offset vượt giới hạn cơ sở dữ liệu sẽ bị từ chối.
  - `limit` (tùy chọn): Số nguyên từ `1` đến `100`, mặc định `10`.
  - `capacity` (tùy chọn): Sức chứa tối thiểu (lọc `capacity >= value`), trong phạm vi số nguyên của cột dữ liệu.
  - `minPrice` (tùy chọn): Giá theo giờ tối thiểu (không âm, inclusive), tối đa 2 chữ số thập phân.
  - `maxPrice` (tùy chọn): Giá theo giờ tối đa (không âm, inclusive), tối đa 2 chữ số thập phân. Giá phải nằm trong phạm vi `DECIMAL(10,2)`; `minPrice > maxPrice` sẽ trả về `400 VALIDATION_ERROR`.
  - `amenityIds` (tùy chọn): Chuỗi danh sách UUID phân cách bằng dấu phẩy (ví dụ `uuid1,uuid2`). Tự động chuẩn hóa khoảng trắng và loại bỏ ID trùng lặp.
  - `q` (tùy chọn, CWB-84 / CWB-94, tối đa 100 ký tự, tự trim): Từ khóa tìm chuỗi con trong tên phòng (không phân biệt hoa thường, giữ nguyên tìm tiếng Việt có dấu). Các ký tự `%`, `_`, `\` được escape ở tầng truy vấn MySQL để khớp đúng ký tự literal thay vì làm wildcard `LIKE`.
  - `sort` (tùy chọn): Sắp xếp kết quả theo `price_asc`, `price_desc`, `capacity_asc`, `capacity_desc`, hoặc `newest` (mặc định `newest`). Mọi chế độ đều dùng `id ASC` làm tie-breaker xác định.
  - `date` (tùy chọn): Ngày đặt theo lịch thực tế (`YYYY-MM-DD`). Phải đi cùng `startTime` và `endTime`.
  - `startTime`, `endTime` (tùy chọn): Khung giờ tìm phòng trống (`HH:mm` hoặc `HH:mm:ss`), hiểu theo múi giờ Việt Nam (`+07:00`). Bộ 3 `date`, `startTime`, `endTime` phải cung cấp cùng nhau và vượt qua quy tắc `validateBookingTime`; chỉ trả về các phòng `AVAILABLE` không trùng booking chặn slot (`CONFIRMED`) và không giao `Closure` (bao gồm đóng cửa toàn cơ sở `roomId = null`).
- **Quy tắc lọc tiện ích (Amenity ALL Semantics)**:
  - Phòng phải sở hữu **tất cả** các tiện ích trong `amenityIds` mới xuất hiện trong kết quả. Phòng chỉ có một phần hoặc không có tiện ích nào sẽ bị loại trừ.
  - UUID hợp lệ nhưng không tồn tại trong hệ thống sẽ trả về danh sách rỗng (`total: 0`), không báo lỗi.
- **Kiểm tra đầu vào (Strict Query Whitelisting)**:
  - Bất kỳ query parameter nào không nằm trong danh sách cho phép (ví dụ `order`, `filter`) hoặc sai định dạng sẽ bị từ chối ngay lập tức với `400 VALIDATION_ERROR` trước khi truy cập cơ sở dữ liệu.
- **Phân trang & Ảnh bìa (Pagination & Cover Fallback)**:
  - `data.pagination`: Chứa `{ page, limit, total, totalPages }`. Trang vượt quá phạm vi dữ liệu sẽ trả danh sách `items: []` rỗng kèm metadata, không báo lỗi.
  - `data.maxAdvanceDays` (CWB-120): Số ngày đặt trước tối đa (`BOOKING_MAX_ADVANCE_DAYS`) để bộ lọc khung giờ ở client đồng bộ ngưỡng thời gian với backend.
  - `coverImage`: Lấy ảnh primary đầu tiên; nếu phòng không có ảnh primary thì lấy ảnh đầu tiên theo thứ tự tạo (`createdAt/id`); nếu phòng không có ảnh nào thì trả về `null`.
  - `pricePerHour`: Luôn được định dạng chuỗi số thập phân 2 chữ số (ví dụ `"180000.00"`).
  - Phạm vi & sắp xếp: Danh sách công khai luôn loại trừ phòng `ARCHIVED` (và chỉ giữ phòng `AVAILABLE` khi lọc theo khung giờ); sắp xếp mặc định `newest` (`createdAt DESC`, sau đó `id ASC`).

**Ví dụ phản hồi `200 OK`:**

```json
{
  "success": true,
  "message": "Lấy danh sách phòng thành công",
  "data": {
    "items": [
      {
        "id": "c1f72922-38ef-46c5-9276-88b1424df94a",
        "name": "Meeting Room Creative 4P",
        "capacity": 4,
        "pricePerHour": "180000.00",
        "status": "AVAILABLE",
        "coverImage": "https://images.unsplash.com/photo-1517502884422-41eaead166d4?w=800",
        "amenities": [
          {
            "id": "e89d5334-a1a7-47b7-b0a6-21822a76f2f3",
            "name": "High-Speed Wi-Fi",
            "icon": "wifi",
            "description": "Kết nối Internet cáp quang tốc độ cao 300Mbps"
          },
          {
            "id": "f51a4413-4357-4183-93d3-13e77864f7b2",
            "name": "Monitor 4K",
            "icon": "monitor",
            "description": "Màn hình Dell UltraSharp 27 inch 4K Type-C"
          }
        ]
      }
    ],
    "pagination": {
      "page": 1,
      "limit": 10,
      "total": 1,
      "totalPages": 1
    },
    "maxAdvanceDays": 60
  }
}
```

### 2. Chi tiết phòng: `GET /api/v1/rooms/:id`

- **Path Parameters**:
  - `id`: UUID hợp lệ của phòng. Nếu không đúng định dạng UUID, trả `400 VALIDATION_ERROR`.
- **Hành vi & Dữ liệu trả về**:
  - Trả về thông tin chi tiết: `id`, `name`, `description`, `capacity`, `pricePerHour`, `status`, toàn bộ `images` và toàn bộ `amenities`.
  - Trong `images`: Ảnh primary được xếp lên đầu tiên.
  - Trong `amenities`: Được sắp xếp theo thứ tự bảng chữ cái của tên tiện ích (`name ASC`).
  - **Bảo mật dữ liệu**: Không làm lộ `publicId` (Cloudinary) hoặc dữ liệu bảng nối trung gian (`roomId`, `amenityId`).
  - Khi `id` hợp lệ nhưng phòng không tồn tại trong hệ thống hoặc đang ở trạng thái `ARCHIVED`: Trả về mã lỗi `404 ROOM_NOT_FOUND`.

**Ví dụ phản hồi `200 OK`:**

```json
{
  "success": true,
  "message": "Lấy thông tin chi tiết phòng thành công",
  "data": {
    "id": "c1f72922-38ef-46c5-9276-88b1424df94a",
    "name": "Meeting Room Creative 4P",
    "description": "Phòng họp nhóm 4 người với bàn tròn thảo luận, bảng viết kích thước lớn và màn hình trình chiếu.",
    "capacity": 4,
    "pricePerHour": "180000.00",
    "status": "AVAILABLE",
    "images": [
      {
        "id": "2b6b553e-53c8-4712-b06c-31fb8442a8b3",
        "imageUrl": "https://images.unsplash.com/photo-1517502884422-41eaead166d4?w=800",
        "isPrimary": true
      },
      {
        "id": "8b9e69c1-8ce2-473d-82d2-8a90ecbb34d5",
        "imageUrl": "https://images.unsplash.com/photo-1577495508048-b635879837f1?w=800",
        "isPrimary": false
      }
    ],
    "amenities": [
      {
        "id": "e89d5334-a1a7-47b7-b0a6-21822a76f2f3",
        "name": "High-Speed Wi-Fi",
        "icon": "wifi",
        "description": "Kết nối Internet cáp quang tốc độ cao 300Mbps"
      },
      {
        "id": "f51a4413-4357-4183-93d3-13e77864f7b2",
        "name": "Monitor 4K",
        "icon": "monitor",
        "description": "Màn hình Dell UltraSharp 27 inch 4K Type-C"
      }
    ]
  }
}
```

### 3. Kiểm tra lịch trống của phòng: `GET /api/v1/rooms/:id/availability`

- **Quyền truy cập**: Công khai (không yêu cầu xác thực).
- **Path Parameters**:
  - `id`: UUID hợp lệ của phòng. Nếu không đúng định dạng UUID, trả `400 VALIDATION_ERROR`.
- **Query Parameters**:
  - `date` (bắt buộc): Chuỗi ngày theo định dạng `YYYY-MM-DD`. Bắt buộc phải là ngày lịch thực tế hợp lệ (bao gồm kiểm tra năm nhuận). Bất kỳ query parameter nào ngoài danh sách cho phép đều bị từ chối với `400 VALIDATION_ERROR`.
- **Hành vi & Dữ liệu trả về**:
  - Trả về danh sách **48 slot 30 phút liên tiếp**, bao phủ trọn vẹn 24 giờ của ngày yêu cầu theo múi giờ nghiệp vụ `Asia/Ho_Chi_Minh` (`+07:00`) từ `00:00` đến `24:00` (ngày kế tiếp).
  - Trạng thái từng slot là `AVAILABLE`, `BOOKED` hoặc `CLOSED` (kèm `reason` tùy chọn khi slot giao với khung đóng cửa `Closure`, CWB-86 / CWB-116).
  - **Ý nghĩa trạng thái**: Trạng thái `AVAILABLE` thể hiện slot hiện tại chưa có booking blocking hay khung đóng cửa tại thời điểm truy vấn. Trạng thái này không đóng vai trò khóa giữ chỗ (lock/reservation) và không đồng nghĩa với việc một slot 30 phút đơn lẻ có thể tạo booking độc lập (các quy tắc nghiệp vụ khi đặt phòng như thời lượng tối thiểu 1 giờ, tối đa 8 giờ, lead time tối thiểu 30 phút vẫn do API tạo booking kiểm soát và quyết định). Khi slot vừa có booking blocking (`CONFIRMED`) vừa giao với `Closure`, trạng thái `BOOKED` được ưu tiên trước `CLOSED` và vẫn giữ lại `reason` của `Closure` đang hiệu lực (giúp giao diện giữ nguyên thông tin đóng cửa và ngăn tự mở khóa slot khi đổi lịch); chỉ khi không có booking blocking thì slot giao `Closure` mới mang trạng thái `CLOSED` kèm `reason` (CWB-116).
  - **Thuật toán Overlap**: Một slot mang trạng thái `BOOKED` khi tồn tại booking có trạng thái thuộc danh sách chặn (`CONFIRMED`) giao với slot:
    $$\text{existing.startTime} < \text{slot.endTime} \quad\land\quad \text{existing.endTime} > \text{slot.startTime}$$
  - **Quy tắc chạm biên (Boundary Touching)**: Không bị tính là trùng lặp. Ví dụ booking kết thúc lúc `10:00` và slot bắt đầu lúc `10:00` thì slot đó vẫn là `AVAILABLE`.
  - Các booking có trạng thái khác (`CANCELLED`, `COMPLETED`, `NO_SHOW`) hoặc booking của phòng khác không làm ảnh hưởng trạng thái slot.
  - **Booking horizon (CWB-75)**: response có thêm `maxAdvanceDays` (giá trị `BOOKING_MAX_ADVANCE_DAYS`) và `bookableUntil` (ISO UTC, `now + maxAdvanceDays` ngày, mốc bắt đầu muộn nhất được đặt). Ngày mà slot đầu tiên (`00:00` giờ Việt Nam) đã sau `bookableUntil` trả `400 BOOKING_HORIZON` thay vì danh sách slot. Ngày cuối còn một phần trong horizon vẫn trả 48 slot; client vô hiệu hóa các slot bắt đầu sau `bookableUntil` (vẫn cho chọn làm điểm kết thúc của khoảng bắt đầu trước đó), còn API tạo booking là nơi quyết định.
  - **Bảo mật dữ liệu**: API chỉ trả về mảng slot với mốc thời gian ISO 8601 UTC và trạng thái, không làm lộ bất kỳ thông tin cá nhân, mã đặt chỗ hay định danh booking nào.
- **Xử lý lỗi**:
  - `400 VALIDATION_ERROR`: Thiếu `date`, sai định dạng `YYYY-MM-DD`, ngày không hợp lệ trên lịch (ví dụ `2026-02-29`, `2026-04-31`), ID phòng không phải UUID, hoặc truyền tham số truy vấn ngoài danh sách.
  - `400 BOOKING_HORIZON`: Ngày nằm ngoài khoảng đặt trước tối đa (kiểm tra trước khi tra phòng).
  - `404 ROOM_NOT_FOUND`: Phòng không tồn tại trong hệ thống.
  - `409 ROOM_NOT_AVAILABLE`: Phòng đang ở trạng thái bảo trì (`MAINTENANCE`).

**Ví dụ phản hồi `200 OK`:**

```json
{
  "success": true,
  "message": "Lấy thông tin lịch trống của phòng thành công",
  "data": {
    "roomId": "c1f72922-38ef-46c5-9276-88b1424df94a",
    "date": "2026-09-21",
    "timezone": "Asia/Ho_Chi_Minh",
    "slots": [
      {
        "startTime": "2026-09-20T17:00:00.000Z",
        "endTime": "2026-09-20T17:30:00.000Z",
        "status": "AVAILABLE"
      },
      {
        "startTime": "2026-09-20T17:30:00.000Z",
        "endTime": "2026-09-20T18:00:00.000Z",
        "status": "AVAILABLE"
      }
    ],
    "maxAdvanceDays": 60,
    "bookableUntil": "2026-11-20T02:00:00.000Z"
  }
}
```

### 4. Danh mục tiện ích: `GET /api/v1/amenities`

- **Quyền truy cập**: Công khai (không yêu cầu xác thực).
- **Tham số truy vấn (Query Parameters)**: Không nhận bất kỳ query parameter nào. Bất kỳ query parameter nào được truyền vào đều bị từ chối với `400 VALIDATION_ERROR`.
- **Hành vi & Dữ liệu trả về**:
  - Trả về toàn bộ danh mục tiện ích công khai trong hệ thống để phục vụ bộ lọc tìm kiếm.
  - Danh sách được sắp xếp theo tên tăng dần (`name ASC`).
  - Chỉ bao gồm các trường: `id`, `name`, `icon`, `description`. Không làm lộ các trường nội bộ như `createdAt`, `updatedAt` hay quan hệ dữ liệu.

**Ví dụ phản hồi `200 OK`:**

```json
{
  "success": true,
  "message": "Lấy danh sách tiện ích thành công",
  "data": [
    {
      "id": "e89d5334-a1a7-47b7-b0a6-21822a76f2f3",
      "name": "High-Speed Wi-Fi",
      "icon": "wifi",
      "description": "Kết nối Internet cáp quang tốc độ cao 300Mbps"
    },
    {
      "id": "f51a4413-4357-4183-93d3-13e77864f7b2",
      "name": "Monitor 4K",
      "icon": "monitor",
      "description": "Màn hình Dell UltraSharp 27 inch 4K Type-C"
    }
  ]
}
```

---

## 🏢 API Quản Trị Phòng (Admin Room API)

Các endpoint dành riêng cho vai trò `ADMIN` phục vụ quản trị danh sách, tạo mới và cập nhật thông tin phòng làm việc. Toàn bộ endpoint được bảo vệ bởi middleware `verifyToken` và `checkRole([Role.ADMIN])`.

### 1. Danh sách phòng quản trị: `GET /api/v1/admin/rooms`

- **Quyền truy cập**: Bắt buộc đăng nhập với vai trò `ADMIN`. Không có token trả về `401 UNAUTHORIZED`; vai trò `CUSTOMER` trả về `403 FORBIDDEN`.
- **Query Parameters**: Tái sử dụng query schema của danh sách công khai (`page`, `limit`, `q`, `capacity`, `minPrice`, `maxPrice`, `amenityIds`, `sort`, `date`, `startTime`, `endTime`) kèm `status`. Tham số `q` cũng escape literal `%`, `_`, `\` như API công khai (CWB-94).
- **Phản hồi**: `200 OK` kèm danh sách phòng, phân trang và thông tin trạng thái đầy đủ.
- **Phía client (CWB-54)**: Trang quản trị phòng hủy request cũ bằng `AbortController` khi đổi trang, đổi phiên đăng nhập hoặc rời trang. Chỉ response mới nhất của phiên hiện tại được cập nhật danh sách, phân trang, loading và lỗi. Đổi tài khoản sẽ xóa danh sách cũ và tải lại từ trang 1.

### 2. Tạo phòng mới: `POST /api/v1/admin/rooms`

- **Quyền truy cập**: `ADMIN`.
- **Payload Request (`application/json`)**:
  - `name` (bắt buộc): Chuỗi ký tự từ 1 đến 191 ký tự (được trim khoảng trắng).
  - `description` (tùy chọn): Chuỗi mô tả phòng; chuỗi rỗng được chuẩn hóa thành `null`.
  - `capacity` (bắt buộc): Số nguyên dương $\ge 1$ và $\le 2,147,483,647$ (MySQL `INT`).
  - `pricePerHour` (bắt buộc): Số hoặc chuỗi số thập phân không âm với tối đa 2 chữ số thập phân, không vượt quá giới hạn `DECIMAL(10,2)` (`99,999,999.99`). Chuẩn hóa thành chuỗi 2 chữ số thập phân khi lưu và trả về.
  - `amenityIds` (tùy chọn, mặc định `[]`): Mảng UUID tiện ích không trùng lặp. Toàn bộ tiện ích phải tồn tại trong cơ sở dữ liệu.
  - `images` (tùy chọn, mặc định `[]`): Mảng các đối tượng `{ imageUrl, isPrimary }`, tối đa `MAX_ROOM_IMAGE_FILES` (**10 ảnh/phòng**). `imageUrl` là URL $\le 500$ ký tự, không trùng lặp URL; môi trường `production` bắt buộc `https://`, các môi trường khác chấp nhận `http://` hoặc `https://`. Nếu mảng có phần tử, bắt buộc phải có **đúng 1 ảnh** có `isPrimary: true`. Phòng không có ảnh (`images: []`) vẫn hợp lệ.
  - _Chặn Mass Assignment_: Schema sử dụng `.strict()`, từ chối bất kỳ trường lạ nào như `status`, `id`, `createdAt`, `updatedAt`. Phòng mới tạo luôn có trạng thái mặc định là `AVAILABLE`.
- **Transaction & Đồng bộ dữ liệu**:
  - Thực thi trong một Database Transaction duy nhất.
  - Kiểm tra tính tồn tại của tất cả tiện ích trong `amenityIds`; nếu thiếu ID ném lỗi `400 INVALID_AMENITY_IDS` kèm danh sách `missingIds` và rollback toàn bộ.
  - Lưu ảnh URL thủ công với `public_id = null`.
- **Phản hồi `201 Created`**: Trả về `RoomDetail` hoàn chỉnh.

### 3. Cập nhật một phần phòng: `PATCH /api/v1/admin/rooms/:id`

- **Quyền truy cập**: `ADMIN`.
- **Path Parameter**: `id` là UUID hợp lệ của phòng.
- **Payload Request (`application/json`)**:
  - Chấp nhận các trường tùy chọn: `name`, `description`, `capacity`, `pricePerHour`, `amenityIds`, `images`, `status`, `acknowledgeFutureBookings`.
  - Từ chối body rỗng (`{}`) với `400 VALIDATION_ERROR`.
  - `status` (tùy chọn): Trạng thái phòng (`AVAILABLE` hoặc `MAINTENANCE`).
  - `acknowledgeFutureBookings` (tùy chọn, boolean, mặc định `false`): Cờ xác nhận rõ ràng của Admin cho phép chuyển sang `MAINTENANCE` khi phòng có booking đang diễn ra hoặc sắp tới. Tên trường được giữ để tương thích API.
  - Quy tắc Partial Update & Quan hệ:
    - Các trường scalar hoặc relation bị bỏ qua (omitted) thì giữ nguyên dữ liệu hiện tại.
    - Nếu gửi `amenityIds` hoặc `images`, mảng mới sẽ **thay thế toàn bộ** tập hợp hiện tại của phòng (giới hạn tối đa 10 ảnh/phòng và yêu cầu `https://` ở `production`). Gửi mảng rỗng `[]` sẽ xóa toàn bộ liên kết tiện ích hoặc ảnh tương ứng. Nếu cập nhật danh sách ảnh loại bỏ ảnh Cloudinary cũ, hệ thống tự động đưa tác vụ xóa tài nguyên tương ứng trên Cloudinary vào `trackBackgroundTask(...)` sau khi commit transaction thành công để graceful shutdown chờ hoàn tất.
  - **Quy tắc chuyển trạng thái Bảo trì & Cảnh báo booking chưa kết thúc (CWB-52)**:
    - Khóa hàng MySQL `SELECT id, name, status, price_per_hour FROM rooms WHERE id = ? FOR UPDATE` trong transaction để đảm bảo tính tuần tự.
    - Khi chuyển từ `AVAILABLE` sang `MAINTENANCE`: Kiểm tra booking theo `BLOCKING_BOOKING_STATUSES` (hiện tại là `CONFIRMED`) có `endTime > now`, với `now` được chụp sau khi lấy khóa phòng. Bao gồm booking đang diễn ra và sắp tới; `startTime == now` vẫn được tính, `endTime == now` không còn được tính. Booking `CANCELLED`, `COMPLETED`, `NO_SHOW` không tham gia cảnh báo.
    - Nếu tồn tại booking bị ảnh hưởng và request **không có** `acknowledgeFutureBookings: true`, transaction hủy ngay lập tức trước khi ghi dữ liệu và trả về `409 ROOM_HAS_FUTURE_BOOKINGS`. `details.futureBookingCount` là tổng số booking chưa kết thúc bị ảnh hưởng; `details.bookings` chứa `bookingCode`, `startTime`, `endTime`, sắp xếp theo thời gian bắt đầu. Mã lỗi và tên trường giữ nguyên để tương thích API.
    - Khi gửi lại với `acknowledgeFutureBookings: true`: Cập nhật trạng thái phòng sang `MAINTENANCE` thành công. **Bảo toàn bất biến nghiệp vụ**: Mọi lịch đặt phòng hiện có **giữ nguyên trạng thái và KHÔNG tự động bị hủy**.
    - Giao diện hiển thị warning do server trả về, yêu cầu Admin xác nhận hoặc quay lại để xử lý thủ công. Tạo booking và chuyển bảo trì cùng dùng khóa hàng phòng: nếu bảo trì thành công trước, booking mới bị từ chối; nếu booking được tạo trước, chuyển bảo trì chưa xác nhận phải trả về xung đột.
- **Xử lý lỗi**:
  - `404 ROOM_NOT_FOUND`: Nếu phòng với `id` cung cấp không tồn tại.
  - `400 INVALID_AMENITY_IDS`: Nếu có bất kỳ amenity ID nào không tồn tại trong cơ sở dữ liệu.
  - `409 ROOM_HAS_FUTURE_BOOKINGS`: Khi chuyển sang bảo trì có booking đang diễn ra hoặc sắp tới mà chưa xác nhận.
  - Giao dịch thực thi nguyên tử (atomic transaction): nếu xảy ra bất kỳ lỗi nào, toàn bộ thay đổi scalar và relations đều bị rollback.
- **Phản hồi `200 OK`**: Trả về `RoomDetail` sau cập nhật.

### 4. Tải ảnh trực tiếp lên Cloudinary: `POST /api/v1/admin/rooms/:id/images`

- **Quyền truy cập**: `ADMIN`.
- **Path Parameter**: `id` là UUID hợp lệ của phòng.
- **Request Format (`multipart/form-data`)**:
  - Field name: `images` (tải lên 1 hoặc nhiều file ảnh).
  - Giới hạn: Tối đa 10 files mỗi lần gửi và **tổng tối đa 10 ảnh đang lưu trên mỗi phòng** (`existing + files <= MAX_ROOM_IMAGE_FILES`), dung lượng tối đa 5MB mỗi file.
  - Định dạng hỗ trợ: JPEG (`image/jpeg`, `image/jpg`), PNG (`image/png`), WebP (`image/webp`).
  - Kiểm tra an toàn kép (Dual Validation): Multer filter kiểm tra MIME type và Service kiểm tra **Magic Bytes (File Signature)** chống giả mạo đuôi mở rộng, đồng thời kiểm tra tổng ảnh hiện có của phòng trước khi upload Cloudinary.
- **Lưu trữ & Transaction**:
  - Upload tuần tự từng ảnh lên Cloudinary tại folder `co-space/rooms/<roomId>`.
  - Khóa hàng MySQL `SELECT id FROM rooms WHERE id = ? FOR UPDATE` trong Prisma transaction và tái kiểm tra tổng ảnh `existingImages.length + images.length <= 10` trước khi insert để chống race condition khi bổ sung ảnh đồng thời.
  - Lưu bản ghi vào bảng `room_images` với `room_id`, `image_url` (`secure_url`), `public_id`, `is_primary`. Nếu phòng chưa có ảnh, file đầu tiên được tự động đánh dấu là `is_primary: true`.
  - Bảo mật dữ liệu: Public API response (`RoomDetailDto`) chỉ trả về `id`, `imageUrl`, `isPrimary` và **tuyệt đối không bao giờ để lộ `public_id`**.
  - Cơ chế Rollback bù (Compensating Cleanup): Nếu lưu database thất bại (bao gồm vượt quá giới hạn 10 ảnh/phòng khi race) hoặc request lỗi giữa chừng, hệ thống tự động gọi dọn dẹp các asset vừa upload lên Cloudinary (best-effort với cơ chế log sanitized khi nhà cung cấp xảy ra lỗi) để tránh lưu trữ file mồ côi.
- **Xử lý lỗi**:
  - `400 VALIDATION_ERROR`: Thiếu file upload, vượt quá tổng số 10 ảnh/phòng, sai định dạng file hoặc sai magic bytes.
  - `404 ROOM_NOT_FOUND`: Nếu phòng không tồn tại.
  - `413 FILE_TOO_LARGE`: Nếu bất kỳ file nào vượt quá 5MB.
- **Phản hồi `201 Created`**: Trả về `RoomDetail` hoàn chỉnh chứa danh sách ảnh đã được cập nhật.

### 5. Danh mục tiện ích (CWB-65)

Chỉ `ADMIN` (thiếu token → `401`, `CUSTOMER` → `403`). `GET /api/v1/amenities` công khai giữ nguyên định dạng.

| Endpoint                             | Body / Ghi chú                                                                                            | Thành công                                          | Lỗi                                                                            |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------- | --------------------------------------------------- | ------------------------------------------------------------------------------ |
| `GET /api/v1/admin/amenities`        | —                                                                                                         | `200` danh sách kèm `roomCount` (số phòng đang gán) | —                                                                              |
| `POST /api/v1/admin/amenities`       | `name` (1–100), `icon?` (slug `[a-z0-9-]`, tối đa 50), `description?` (tối đa 500); `""` lưu thành `null` | `201` tiện ích mới                                  | `400 VALIDATION_ERROR`; `409 AMENITY_NAME_EXISTS` (không phân biệt hoa thường) |
| `PATCH /api/v1/admin/amenities/:id`  | Một hoặc nhiều trường trên                                                                                | `200`                                               | `400`; `404 AMENITY_NOT_FOUND`; `409 AMENITY_NAME_EXISTS`                      |
| `DELETE /api/v1/admin/amenities/:id` | Chỉ xóa khi chưa gán cho phòng nào                                                                        | `200`                                               | `404`; `409 AMENITY_IN_USE` kèm `details.roomCount`                            |

- **Chính sách xóa:** không bao giờ xóa ngầm quan hệ Room–Amenity. Tiện ích đang gán phải được gỡ khỏi phòng trước (qua `PATCH /admin/rooms/:id` với `amenityIds`). Phép xóa khóa dòng tiện ích (`SELECT ... FOR UPDATE`) rồi kiểm tra số phòng trong cùng transaction. Thao tác gán phòng chạy đồng thời sẽ chờ khóa và thất bại do khóa ngoại, chứ không bị cascade mất.
- **Client:** trang `/admin/amenities` (mục "Tiện ích" trên menu quản trị) gồm form thêm/sửa, danh sách kèm số phòng đang dùng, dialog xác nhận xóa (nút xóa bị vô hiệu khi tiện ích đang được gán), và trạng thái loading/lỗi/trống.

---

## 🛡️ Middleware Xác Thực & Phân Quyền Route (Auth & RBAC Middleware)

Hệ thống bảo vệ các endpoint nội bộ thông qua middleware xác thực JWT `verifyToken` và phân quyền dựa trên vai trò `checkRole`.

### 1. Chuẩn gửi Token

Client gửi Access Token qua HTTP header:

```http
Authorization: Bearer <access_token>
```

- **Scheme Bearer:** Không phân biệt chữ hoa/thường (`Bearer`, `bearer`, `BEARER` đều hợp lệ); giá trị token được giữ nguyên.
- **Thuật toán & chữ ký:** Chỉ chấp nhận JWT sử dụng thuật toán `HS256`, chữ ký khớp với `JWT_SECRET` và token chưa hết hạn.
- **Payload tối thiểu:** Token được kiểm tra runtime bắt buộc phải có `sub` (chuỗi ID không rỗng), `role` (`CUSTOMER` hoặc `ADMIN` theo enum Prisma), và `exp` (thời điểm hết hạn hợp lệ).
- **Principal:** Middleware chỉ trích xuất và gán `{ sub, role }` vào `req.user`. Không nhận identity hay role từ request body/query để ngăn chặn tấn công giả mạo quyền hạn (privilege escalation).

### 2. Bảng Phân Quyền Tuyến Đường

| Nhóm Route                                                                                                                                | Middleware Áp Dụng                           |  CUSTOMER  |   ADMIN    | Không Có Token |
| ----------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- | :--------: | :--------: | :------------: |
| `/api/v1/auth/register`, `/api/v1/auth/login`, `/api/v1/auth/forgot-password`, `/api/v1/auth/reset-password`, `/api/v1/auth/verify-email` | Không (Public)                               |     ✅     |     ✅     |       ✅       |
| `/api/v1/auth/resend-verification`, `/api/v1/auth/extend-session`                                                                         | `verifyToken`                                |     ✅     |     ✅     |   ❌ (`401`)   |
| `/api/v1/health`                                                                                                                          | Không (Public)                               |     ✅     |     ✅     |       ✅       |
| `/api/v1/rooms/*`                                                                                                                         | Không (Public)                               |     ✅     |     ✅     |       ✅       |
| `/api/v1/amenities`                                                                                                                       | Không (Public)                               |     ✅     |     ✅     |       ✅       |
| `/api/v1/site-config`                                                                                                                     | Không (Public)                               |     ✅     |     ✅     |       ✅       |
| `/api/v1/payments/vnpay/ipn`                                                                                                              | Không (Public + xác thực chữ ký HMAC-SHA512) |     ✅     |     ✅     |       ✅       |
| `/api/v1/payments/vnpay/return`                                                                                                           | `verifyToken` → `checkRole([Role.CUSTOMER])` |     ✅     | ❌ (`403`) |   ❌ (`401`)   |
| `/api/v1/me/*`                                                                                                                            | `verifyToken`                                |     ✅     |     ✅     |   ❌ (`401`)   |
| `/api/v1/bookings/*`                                                                                                                      | `verifyToken` → `checkRole([Role.CUSTOMER])` |     ✅     | ❌ (`403`) |   ❌ (`401`)   |
| `/api/v1/admin/*`                                                                                                                         | `verifyToken` → `checkRole([Role.ADMIN])`    | ❌ (`403`) |     ✅     |   ❌ (`401`)   |

> **Lưu ý các nhóm endpoint hiện hành:** Nhóm `/api/v1/me` cung cấp `GET /`, `PATCH /`, `POST /password`, `POST /logout-all`, và `POST /deletion`. Nhóm `/api/v1/admin` cung cấp `/rooms`, `/amenities`, `/bookings`, `/revenue` (cùng alias `/bookings/revenue`), `/reports/bookings.csv`, `/reports/revenue.csv`, `/dashboard/*`, `/users`, `/closures`, `/audit-events`, và `/email-outbox`. Riêng `/api/v1/dev/vnpay-sandbox/*` chỉ được gắn khi `VNPAY_ENABLE_MOCK=true` và `NODE_ENV !== 'production'`.

### 3. Quy Ước Mã Lỗi Xác Thực & Phân Quyền

Tất cả các lỗi trả về theo chuẩn JSON nhất quán:

- **`401 UNAUTHORIZED`:** Xảy ra khi thiếu header `Authorization`, header sai định dạng Bearer, payload JWT không phải JSON hợp lệ, token sai chữ ký, token hết hạn, bị tamper hoặc thiếu các claims hợp lệ (`sub`, `role`, `exp`).
  ```json
  {
    "success": false,
    "code": "UNAUTHORIZED",
    "message": "Token không hợp lệ hoặc đã hết hạn"
  }
  ```
- **`403 FORBIDDEN`:** Xảy ra khi người dùng đã xác thực thành công nhưng không có quyền truy cập route yêu cầu (ví dụ: tài khoản `CUSTOMER` truy cập nhóm `/api/v1/admin` hoặc `checkRole` với danh sách quyền rỗng).
  ```json
  {
    "success": false,
    "code": "FORBIDDEN",
    "message": "Bạn không có quyền thực hiện thao tác này"
  }
  ```
- **Lỗi body request (CWB-53):** Body JSON/urlencoded vượt giới hạn mặc định của Express (100kb) trả `413 PAYLOAD_TOO_LARGE`; JSON sai cú pháp trả `400 VALIDATION_ERROR`. Hai lỗi này được xử lý ngay khi parse body, trước xác thực, và dùng cùng error shape ở trên. Chỉ lỗi ngoài dự kiến mới trả `500 INTERNAL_SERVER_ERROR` (không kèm stack hay thông tin nội bộ). Giới hạn upload ảnh phòng vẫn riêng (`413 FILE_TOO_LARGE`).

### 4. Hướng Dẫn Gắn Tuyến Đường Nghiệp Vụ Mới

Khi xây dựng các tính năng tiếp theo (booking, quản lý phòng, profile), chỉ cần khai báo handler và gắn vào router tương ứng:

- **Tuyến đường Admin:** Khai báo trong `apps/server/src/routes/admin.route.ts` (đã được bọc tự động bởi `verifyToken` và `checkRole([Role.ADMIN])`).
- **Tuyến đường cá nhân (Customer/Admin):** Khai báo trong `apps/server/src/routes/me.route.ts` (đã được bọc tự động bởi `verifyToken`). Đối với tài nguyên cá nhân (như booking), service layer chịu trách nhiệm kiểm tra ownership (`resource.userId === req.user.sub`).

---

## 📅 API Đặt Chỗ Làm Việc (Customer Booking API)

Endpoint dành cho người dùng có vai trò `CUSTOMER` thực hiện đặt phòng làm việc theo khung giờ với cơ chế kiểm tra slot trống và chống xung đột đặt phòng đồng thời (anti-double-booking concurrency lock).

### 1. Tạo đặt phòng mới: `POST /api/v1/bookings`

- **Quyền truy cập**: Bắt buộc đăng nhập với vai trò `CUSTOMER`. Thiếu token trả về `401 UNAUTHORIZED`; tài khoản `ADMIN` trả về `403 FORBIDDEN`.
- **Payload Request (`application/json`)**:
  - `roomId` (bắt buộc): Chuỗi UUID hợp lệ của phòng làm việc.
  - `startTime` (bắt buộc): Chuỗi thời gian chuẩn ISO 8601 (ví dụ: `2026-10-25T10:00:00.000Z`).
  - `endTime` (bắt buộc): Chuỗi thời gian chuẩn ISO 8601 (ví dụ: `2026-10-25T12:00:00.000Z`).
  - `note` (tùy chọn): Ghi chú của khách hàng (tối đa 500 ký tự). Chuỗi rỗng hoặc chỉ có khoảng trắng được chuẩn hóa thành `null`.
  - _Chặn Mass Assignment_: Schema sử dụng `.strict()`, từ chối bất kỳ trường client nào cố gắng can thiệp giá trị hệ thống như `userId`, `role`, `status`, `paymentStatus`, `pricePerHour`, `totalAmount`, `bookingCode`.
- **Các Quy Tắc Nghiệp Vụ Thời Gian (Time Business Rules)**:
  - **Căn chỉnh slot 30 phút**: Phút của `startTime` và `endTime` bắt buộc phải là `00` hoặc `30`; giây và mili-giây bằng 0 (`:00.000Z`).
  - **Giới hạn thời lượng**: Thời lượng đặt tối thiểu là 1 giờ (60 phút) và tối đa là 8 giờ (480 phút).
  - **Thời gian bắt đầu hợp lệ**: `startTime` không được ở trong quá khứ và phải cách thời điểm hiện tại của máy chủ tối thiểu 30 phút (`startTime >= now + 30m`).
  - **Thứ tự thời gian**: Bắt buộc `endTime > startTime`.
  - **Giờ hoạt động**: Chỉ được thuê trong khoảng **07:00–22:00 cùng ngày**, theo múi giờ `Asia/Ho_Chi_Minh` (UTC+7). Áp dụng chung cho khách hàng và admin đặt hộ khách vãng lai; server trả `400 OUTSIDE_OPERATING_HOURS` nếu ngoài giờ hoặc qua đêm. Giữ nguyên dữ liệu đặt phòng lịch sử.
- **Trạng thái Phòng & Chống Trùng Lịch (Availability, Overlap & Concurrency)**:
  - **Chặn phòng Bảo trì (AC2)**: Thực hiện khóa hàng MySQL `SELECT id, name, status, price_per_hour FROM rooms WHERE id = ? FOR UPDATE` trong transaction. Nếu trạng thái phòng là `MAINTENANCE`, request bị từ chối ngay lập tức với mã `409 ROOM_NOT_AVAILABLE`.
  - **Quy tắc Overlap chuẩn**: Slot yêu cầu bị coi là trùng lịch nếu tồn tại booking có trạng thái thuộc danh sách chặn (`CONFIRMED`) thỏa mãn điều kiện:
    $$\text{existing.startTime} < \text{requested.endTime} \quad\land\quad \text{existing.endTime} > \text{requested.startTime}$$
    Cho phép chạm mốc biên (boundary touching): một booking kết thúc lúc `10:00` và booking tiếp theo bắt đầu lúc `10:00` không bị coi là trùng lặp.
  - **Bảo vệ Concurrency / Double-booking**: Toàn bộ thao tác kiểm tra phòng, kiểm tra overlap và chèn dữ liệu được thực thi trong một `prisma.$transaction` kết hợp khóa hàng MySQL `FOR UPDATE`. Hai request đồng thời cho cùng một phòng/khung giờ sẽ được serialize; request thứ hai sẽ phát hiện overlap và trả về `409 BOOKING_CONFLICT`.
  - **Kiểm tra lại lead time sau khóa (CWB-51)**: CUSTOMER và GUEST đều gọi lại shared time validator bằng giờ server mới ngay trước insert, sau khi lấy khóa phòng và kiểm tra overlap. Mỗi lần retry mã booking cũng thực hiện kiểm tra này. Nếu thời gian chờ làm khoảng cách đến giờ bắt đầu còn dưới 30 phút, API trả `400 ADVANCE_NOTICE`, rollback và không gửi email xác nhận; đúng 30 phút vẫn hợp lệ. Nếu giờ bắt đầu đã đến hoặc qua, validator trả `400 PAST_TIME` theo quy tắc hiện có.
- **Định Giá & Tạo Mã Đặt Chỗ Phía Server**:
  - **Tính tổng tiền Authoritative**: Server tính toán tổng tiền dựa trên giá trị `price_per_hour` đọc từ database tại thời điểm giao dịch và thời lượng thực tế (`pricePerHour * durationMinutes / 60`). Sử dụng `Prisma.Decimal` với chế độ làm tròn `ROUND_HALF_UP` 2 chữ số thập phân (làm tròn một lần duy nhất trên tổng số tiền, không làm tròn theo từng slot 30 phút nhằm tránh sai lệch tích lũy; ví dụ: `100.55 * 1.5h = 150.825 -> 150.83`, `100.01 * 1.5h = 150.015 -> 150.02`), tuyệt đối không dùng số thực dấu phẩy động (floating-point) của JavaScript để bảo đảm tính chính xác tiền tệ.
  - **Định dạng mã đặt phòng**: Tạo mã duy nhất theo định dạng `CS-YYYYMMDD-XXXX` (trong đó phần ngày `YYYYMMDD` được xác định theo thời gian bắt đầu `startTime` quy đổi về múi giờ `Asia/Ho_Chi_Minh`, không phụ thuộc vào thời điểm gửi request; hậu tố gồm 4 ký tự ngẫu nhiên `[0-9A-Z]` sinh bằng `crypto.randomInt`). Khi phát hiện xung đột unique constraint trên `bookingCode` (`P2002`), hệ thống thực hiện cơ chế thử lại tối đa 5 lần tổng cộng (`MAX_CODE_RETRIES = 5`). Nếu sau 5 lần vẫn xung đột, hệ thống rollback an toàn và trả về `409 BOOKING_CODE_CONFLICT`.
  - **Trạng thái ban đầu**: Booking tạo mới luôn có `status: "CONFIRMED"`, `paymentStatus: "UNPAID"`, `paymentMethod: null`.
- **Chống giữ chỗ hàng loạt (CWB-78, cập nhật CWB-107)**:
  - **Giới hạn booking sắp tới**: mỗi customer giữ tối đa `BOOKING_MAX_ACTIVE_PER_CUSTOMER` (mặc định 5) slot đang mở có `startTime >= now` (mỗi booking đơn lẻ `seriesId = NULL` tính 1 slot; mỗi chuỗi định kỳ `BookingSeries` còn `>= 1` buổi `CONFIRMED` sắp tới tính **1** slot) và tối đa `BOOKING_MAX_ACTIVE_SERIES_PER_CUSTOMER` (mặc định 2, env 1–50) chuỗi định kỳ đang mở (`409 ACTIVE_SERIES_LIMIT`). Transaction khóa dòng `users` của customer (`SELECT id FROM users WHERE id = ? FOR UPDATE`, trước khóa phòng) rồi đếm sau bước idempotency và kiểm tra bảo trì, nên request đồng thời cho các phòng khác nhau được serialize. Vượt giới hạn trả `409 ACTIVE_BOOKING_LIMIT` hoặc `409 ACTIVE_SERIES_LIMIT` với `details: { limit }`. Guest booking/series của admin không bị giới hạn.
  - **Rate limit**: 20 request/15 phút cho mỗi tài khoản (theo `sub` của JWT đã xác thực), tính mọi request kể cả lỗi validation; vượt ngưỡng trả `429 TOO_MANY_REQUESTS` theo error shape chung kèm header `RateLimit-*`.
  - Client hiển thị thông báo của server trên form và toast; với `ACTIVE_BOOKING_LIMIT` kèm gợi ý xem các lượt sắp tới ở "Lịch sử đặt phòng".
  - **Idempotency (CWB-66, CWB-99)**: header tùy chọn `Idempotency-Key` (8–64 ký tự `[A-Za-z0-9_-]`, ví dụ UUID) cho `POST /api/v1/bookings`, `POST /api/v1/admin/bookings` và `POST /api/v1/admin/bookings/guest`. Key sai định dạng trả `400 VALIDATION_ERROR`; không gửi key thì hành vi như cũ.
    - Key có phạm vi theo người gọi (`user:<id>` cho customer, `admin:<id>` cho admin), nên người khác dùng trùng key không ảnh hưởng nhau. Server lưu `idempotency_scope`, `idempotency_key` cùng SHA-256 của payload đã chuẩn hóa (`roomId`, thời gian, ghi chú, `customerId`, thông tin khách), có UNIQUE `(scope, key)`.
    - Kiểm tra key diễn ra trong transaction, sau khi khóa dòng phòng và trước các rule thời gian/overlap (khi có gửi `Idempotency-Key`, tầng service bỏ qua bước kiểm tra thời gian trước transaction để ưu tiên đối chiếu key trong transaction trước, CWB-111). Cùng key + cùng payload trả lại booking gốc với `200` và header `Idempotent-Replayed: true`, không tạo đơn mới, không gửi lại email; trường hợp này gồm cả retry sau khi đơn đã commit nhưng response bị mất (kể cả khi thời điểm retry đã trôi qua mốc đặt trước 30 phút hoặc giờ bắt đầu), và request trùng gửi đồng thời. Cùng key + payload khác trả `409 IDEMPOTENCY_KEY_REUSED`.
    - Client giữ một key cho cùng một ý định đặt phòng (bấm lặp, retry), đổi key khi sửa phòng/giờ/ghi chú/thông tin khách, và reset sau khi đặt thành công.
- **Xử lý lỗi**:
  - `400 VALIDATION_ERROR`: Sai định dạng request body, UUID phòng không hợp lệ, chuỗi thời gian không đúng chuẩn ISO 8601, hoặc ghi chú vượt quá 500 ký tự.
  - `400 INVALID_SLOT`: Thời gian bắt đầu hoặc kết thúc không đúng mốc 30 phút (`:00` hoặc `:30`), giây/mili-giây khác 0, hoặc `endTime <= startTime`.
  - `400 MIN_DURATION`: Thời lượng đặt phòng nhỏ hơn 1 giờ (60 phút).
  - `400 MAX_DURATION`: Thời lượng đặt phòng vượt quá 8 giờ (480 phút).
  - `400 PAST_TIME`: Thời gian bắt đầu ở trong quá khứ (`startTime <= now`).
  - `400 OUTSIDE_OPERATING_HOURS`: Khoảng thuê ngoài 07:00–22:00 hoặc không nằm trong cùng ngày theo giờ Việt Nam.
  - `400 ADVANCE_NOTICE`: Thời gian đặt trước không đủ 30 phút (`startTime - now < 30m`).
  - `401 UNAUTHORIZED`: Thiếu hoặc sai token JWT.
  - `403 FORBIDDEN`: Đăng nhập với vai trò không phải `CUSTOMER` (ví dụ `ADMIN`).
  - `403 ACCOUNT_LOCKED`: Tài khoản customer đã bị admin khóa (CWB-79).
  - `403 EMAIL_NOT_VERIFIED`: Tài khoản customer chưa xác thực địa chỉ email (`emailVerifiedAt` là `null`, CWB-87). Người dùng cần hoàn tất xác thực email để mở khóa tính năng đặt phòng.
  - `404 ROOM_NOT_FOUND`: Phòng không tồn tại trong hệ thống.
  - `409 ROOM_NOT_AVAILABLE`: Phòng đang ở trạng thái `MAINTENANCE`.
  - `409 ROOM_CLOSED`: Khoảng thời gian yêu cầu giao với khung đóng cửa của phòng hoặc toàn cơ sở (CWB-86).
  - `409 BOOKING_CONFLICT`: Khung giờ yêu cầu đã bị trùng lặp với lịch đặt phòng khác.
  - `409 BOOKING_CODE_CONFLICT`: Xung đột mã đặt phòng sau số lần thử tối đa.
  - `409 ACTIVE_BOOKING_LIMIT`: Customer đã có đủ số booking sắp tới tối đa (CWB-78).
  - `429 TOO_MANY_REQUESTS`: Vượt rate limit tạo booking của tài khoản (CWB-78).
- **Phản hồi `201 Created`**:
  ```json
  {
    "success": true,
    "message": "Đặt phòng thành công",
    "data": {
      "id": "c1f19672-005d-4f81-a6ce-ca039b36ebc0",
      "bookingCode": "CS-20261025-ABCD",
      "room": {
        "id": "room-uuid",
        "name": "Phòng Hội Thảo Alpha"
      },
      "startTime": "2026-10-25T03:00:00.000Z",
      "endTime": "2026-10-25T05:00:00.000Z",
      "totalAmount": "500000.00",
      "note": "Chuẩn bị thêm 2 ghế phụ",
      "status": "CONFIRMED",
      "paymentStatus": "UNPAID",
      "paymentMethod": null
    }
  }
  ```

#### Kiểm thử tạo đặt phòng & tính giá (CWB-22)

```bash
# Unit & API tests (mocked DB, quy tắc thời gian, retry mã, mass assignment)
npm run test --workspace=apps/server -- src/__tests__/booking-time.test.ts src/__tests__/booking.test.ts

# Integration tests (MySQL thật, transaction row lock, overlap, collision retry, làm tròn giá lẻ)
npm run test:integration --workspace=apps/server -- src/__tests__/booking.integration.test.ts

# CWB-51: clock kiểm soát, biên 30 phút, lock wait thật và retry CUSTOMER/GUEST
npm run test --workspace=apps/server -- src/__tests__/booking-lead-time.test.ts
npm run test:integration --workspace=apps/server -- src/__tests__/booking-lead-time.integration.test.ts
```

---

### 2. Giao Diện Time-Grid & Đặt Phòng Phía Client (Frontend Time-Grid UI)

Biểu mẫu đặt phòng tại `/rooms/:id` được tích hợp thành phần **Time-Grid** tương tác trực quan dành cho người dùng có vai trò `CUSTOMER` đã đăng nhập:

- **Hiển thị Slot trong giờ hoạt động (Giờ Việt Nam UTC+7)**:
  - Cho phép người dùng chọn ngày xem lịch thông qua bộ chọn ngày `booking-view-date-input`.
  - API vẫn trả 48 slot để giữ hợp đồng hiện tại; giao diện chỉ cho chọn 30 khung giờ 30 phút từ 07:00 đến 22:00 theo múi giờ `Asia/Ho_Chi_Minh`.
- **Trạng thái & Màu sắc các Slot (AC1)**:
  - **Trống (`AVAILABLE`)**: Ô nền thẻ có viền (`data-slot-state="available"`), có thể tương tác click để chọn khoảng giờ.
  - **Đã đặt (`BOOKED`)**: Ô nền xám có sọc chéo và chữ gạch ngang (`data-slot-state="booked"`), mang nhãn _"Đã đặt"_, áp dụng thuộc tính native `disabled`, không thể click hay chọn bằng bàn phím.
  - **Đã qua giờ / Dưới lead time 30 phút**: Ô mờ (`data-slot-state="past"`), native `disabled`.
  - **Đang chọn / Đã chọn**: Ô nền mực đen, chữ sáng (`data-slot-state="selected"`, `aria-pressed="true"`) khi nằm trong khoảng `[startTime, endTime)`.
- **Quy tắc chọn Khung giờ & Đồng bộ Hai chiều (Two-Way Sync - AC2)**:
  - **Chọn 2 bước**: Click ô đầu tiên để bắt đầu chọn `startTime`, click ô thứ hai để chọn `endTime`.
  - Không cho phép chọn khoảng thời gian đi xuyên qua slot đã đặt (`BOOKED`).
  - Ràng buộc thời lượng: Tối thiểu 1 giờ (60 phút) và tối đa 8 giờ (480 phút). Click lại chính ô bắt đầu sẽ hiển thị thông báo hướng dẫn thời lượng tối thiểu 1 giờ.
  - Đồng bộ hai chiều: Thao tác click trên grid tự động cập nhật hai ô nhập `datetime-local`; ngược lại, việc nhập tay vào các ô thời gian cũng cập nhật highlight trên grid và tự động chuyển ngày xem lịch.
  - **Giới hạn giờ thuê**: Không cho đặt qua đêm. Nhập tay cũng phải nằm trong 07:00–22:00 cùng ngày; biểu mẫu khách hàng và admin đều kiểm tra quy tắc này trước khi gửi.
- **Tự tính Tiền Tạm tính (AC3)**:
  - Giao diện tự động tính thời lượng đặt và tổng tiền ước tính (`preview`) dựa trên `pricePerHour` của phòng và số lượng slot 30 phút.
  - Áp dụng làm tròn `ROUND_HALF_UP` trên tổng tiền (sử dụng đơn vị integer cents) đảm bảo tính toán đồng nhất với thuật toán Decimal của backend.
- **Cơ chế Preflight Refresh & Chống Xung đột**:
  - Trước khi gửi request `POST /api/v1/bookings`, hệ thống tự động tải lại (refresh) trạng thái phòng và lịch trống của các ngày liên quan để phát hiện sớm các slot vừa bị đặt bởi người dùng khác.
  - Nếu phát hiện xung đột hoặc nhận phản hồi `409 BOOKING_CONFLICT`, biểu mẫu giữ nguyên thông tin đã nhập, hiển thị thông báo lỗi rõ ràng và cập nhật lại lưới hiển thị để slot bận chuyển sang màu xám.

### 3. Quy Trình Xác Nhận & Màn Hình Kết Quả Đặt Phòng (CWB-24)

- **Quy trình 2 bước (Review Before Submit)**:
  - **Bước 1 - Chỉnh sửa (`edit`)**: Người dùng chọn ngày, chọn khung giờ trên Time-Grid hoặc nhập `datetime-local`, điền ghi chú và xem tạm tính tổng tiền. Nút _"Tiếp tục xem lại thông tin"_ thực hiện validate dữ liệu phía client trước khi chuyển sang bước duyệt thông tin (không gọi API).
  - **Bước 2 - Xem lại thông tin (`review`)**: Tóm tắt rõ ràng tên phòng, khoảng thời gian chuẩn Việt Nam UTC+7, ghi chú và tổng tiền ước tính. Cung cấp nút _"← Quay lại chỉnh sửa"_ (giữ nguyên toàn bộ dữ liệu đã nhập) và nút _"Xác nhận đặt phòng"_ để thực thi preflight availability refresh và gửi request `POST /api/v1/bookings`.
- **Màn hình xác nhận đặt phòng (`/booking-confirmation/:id`, CWB-70)**:
  - Sau khi `POST /api/v1/bookings` thành công, client điều hướng sang `/booking-confirmation/{id}`. Trang luôn tải trạng thái mới nhất qua `GET /api/v1/bookings/:id` (server kiểm tra quyền sở hữu). Router state chỉ là bản xem trước tức thời, và chỉ được dùng khi khớp cả ID lẫn người dùng hiện tại. Không lưu thêm dữ liệu booking vào `localStorage`.
  - Hiển thị đầy đủ: Mã đặt phòng do server cấp (ví dụ `CS-YYYYMMDD-XXXX`), tên phòng, khoảng thời gian chi tiết (Việt Nam UTC+7), ghi chú, trạng thái đơn (`CONFIRMED`), trạng thái thanh toán (`UNPAID`), và tổng tiền chính xác do server tính.
  - **Hộp hướng dẫn thanh toán tại quầy (Counter Payment)**: Nêu rõ đơn đặt phòng đang ở trạng thái `UNPAID`; khách hàng cần lưu giữ/xuất trình mã đặt phòng và hoàn tất thanh toán trực tiếp tại quầy khi đến nhận không gian làm việc.
  - Cung cấp nút tiện ích _"← Quay lại trang phòng"_ và _"Về danh sách phòng"_.
  - **Refresh / back / deep link**: URL có ID nên mọi lần mở lại đều tải từ API. Booking không tồn tại hoặc thuộc tài khoản khác (`404`) hiển thị trạng thái không tìm thấy, trỏ về lịch sử đặt phòng và **không** gợi ý đặt lại. Lỗi khác hiển thị nút thử lại. `401` do interceptor xử lý. Khi đổi tài khoản, trang bỏ dữ liệu cũ và tải lại cho tài khoản mới. Phiên `ADMIN` không gọi API booking của customer. Route cũ `/booking-confirmation` (không có ID) vẫn hiển thị bản xem trước từ state nếu hợp lệ.
- **Điều hướng thông minh sau đăng nhập cho khách vãng lai (Safe Post-Login Redirect)**:
  - Khách chưa đăng nhập khi xem phòng sẽ được hiển thị prompt đăng nhập kèm lưu lại đường dẫn gốc vào `location.state.from` (ví dụ `/rooms/:id`).
  - Sau khi đăng nhập thành công với vai trò `CUSTOMER`, hệ thống kiểm tra an toàn bằng regex: hỗ trợ đường dẫn phòng `/rooms/:id`, trang lịch sử `/bookings`, và chi tiết đơn `/bookings/:uuid`. Nếu hợp lệ sẽ tự động đưa người dùng trở lại đúng trang yêu cầu; nếu đường dẫn không an toàn, ngoại vi hoặc chứa path traversal sẽ fallback an toàn về `/`.
  - Tài khoản với vai trò `ADMIN` luôn được ưu tiên điều hướng về `/admin`.

### 4. Lịch Sử & Chi Tiết Đặt Phòng Phía Customer (CWB-25)

Hệ thống cung cấp tính năng theo dõi lịch sử và mở xem chi tiết các đơn đặt phòng dành riêng cho khách hàng (`CUSTOMER`):

- **API Lấy danh sách đặt phòng (`GET /api/v1/bookings`)**:
  - Yêu cầu xác thực JWT với vai trò `CUSTOMER`. Quyền sở hữu được kiểm tra nghiêm ngặt tại cơ sở dữ liệu (`userId = req.user.sub`), khách hàng không thể xem đơn của người khác.
  - Phân trang giới hạn (Bounded Pagination): tham số `page` (mặc định 1) và `limit` (mặc định 10, tối đa 100).
  - 4 chế độ xem / bộ lọc (`view`, cập nhật CWB-92):
    - `ALL` (mặc định): Toàn bộ đơn của khách hàng, sắp xếp theo `startTime desc, id desc`.
    - `UPCOMING`: Các đơn `status = CONFIRMED` và có `endTime > now` theo giờ server (bao gồm cả đơn **đang diễn ra** `startTime <= now < endTime` lẫn đơn tương lai), sắp xếp theo `startTime asc, id asc` nên các đơn đang diễn ra luôn đứng đầu danh sách.
    - `COMPLETED` (nhãn UI _"Đã kết thúc"_): Các đơn `status IN (COMPLETED, NO_SHOW)` (sau bước đánh giá trễ `evaluateNoShowBookings`), sắp xếp theo `startTime desc, id desc`.
    - `CANCELLED` (nhãn UI _"Đã hủy"_): Các đơn `status = CANCELLED` với mọi trạng thái thanh toán/hoàn tiền (`UNPAID`, `PAID`, `PARTIALLY_REFUNDED`, `REFUNDED`), sắp xếp theo `startTime desc, id desc`.
  - Nghiêm cấm nhận các tham số ngoài allowlist (từ chối query lạ bằng `400 VALIDATION_ERROR`).
  - Mỗi phần tử booking trả về kèm cờ `isOngoing` (boolean do server tính theo nửa khoảng `[startTime, endTime)` với `status = CONFIRMED` và giờ server `now`, CWB-92), thông tin chi tiết hủy: `cancellationReason` (`string | null`), `cancelledAt` (`string | null` thời điểm ISO), `cancelledBy` (`'CUSTOMER' | 'ADMIN' | null`), `refundedAmount` (`string`), và (CWB-91) trạng thái gián đoạn của đơn `CONFIRMED`: `roomUnavailable` (boolean), `roomUnavailableReason` (`string | null`), `roomUnavailableCause` (`'CLOSURE' | 'ROOM_MAINTENANCE' | 'ROOM_ARCHIVED' | null`).
- **API Lấy chi tiết đặt phòng (`GET /api/v1/bookings/:id`)**:
  - Nhận `id` là UUID của đơn đặt phòng.
  - Nếu ID không tồn tại hoặc thuộc về khách hàng khác, API trả về mã lỗi `404 BOOKING_NOT_FOUND` kèm thông báo _"Không tìm thấy đặt phòng"_ để bảo vệ quyền riêng tư và chống tấn công dò quét IDOR.
  - Trả về đầy đủ: mã đơn `bookingCode`, thông tin phòng (`id`, `name`), thời gian bắt đầu/kết thúc (ISO), số tiền đã lưu `totalAmount`, ghi chú, trạng thái đơn, trạng thái thanh toán, phương thức thanh toán, thông tin hủy đơn (`cancellationReason`, `cancelledAt`, `cancelledBy`), `refundedAmount` (`string`), cờ `isOngoing` (boolean, CWB-92), và (CWB-91) `roomUnavailable`, `roomUnavailableReason`, `roomUnavailableCause`. Đảm bảo nguyên tắc bảo mật và quyền riêng tư: chỉ trả về vai trò enum của người hủy (`CUSTOMER` hoặc `ADMIN`), tuyệt đối không để lộ danh tính hay tài khoản của admin cho khách hàng.
  - **CWB-89:** thêm `paidAt` (thời điểm xác nhận thanh toán, `null` nếu chưa thanh toán hoặc thanh toán trước CWB-89) và `paymentInstructions` (cũng có trong response `POST /bookings`): khi booking `CONFIRMED` + `UNPAID` và server có cấu hình `PAYMENT_BANK_NAME`, `PAYMENT_ACCOUNT_NUMBER` (6–20 chữ số), `PAYMENT_ACCOUNT_NAME` thì trả `{ bankName, accountNumber, accountName, transferContent, amount }` với `transferContent = bookingCode` và `amount = totalAmount` do server tính; ngược lại `null`. Ba biến là dữ liệu công khai (không phải secret), để trống cả ba để chỉ thanh toán tại quầy, cấu hình thiếu/sai làm server không khởi động. Trang chi tiết và trang xác nhận hiển thị khối "Chuyển khoản trước hoặc thanh toán tại quầy"; trạng thái chỉ chuyển "Đã thanh toán" khi admin xác nhận (hoặc qua VNPay IPN ở CWB-104). Booking `PAID` hiển thị phương thức và "Thời điểm thanh toán".
  - **CWB-104 (Thanh toán trực tuyến VNPay & tự đối soát IPN):**
    - `POST /api/v1/bookings/:id/payment-intents` (`CUSTOMER` chủ đơn): Khởi tạo hoặc tái sử dụng `PaymentIntent` (`TTL = 15 phút`, tái sử dụng nếu còn > 2 phút và khớp `totalAmount`; thu 100% `totalAmount` do server tính theo `Prisma.Decimal`, `vnp_Amount = totalAmount * 100`). Trả về `201` với `{ paymentUrl, txnRef, amount, expiresAt, reused }`. Khi đang có `PaymentIntent` `PENDING` còn hạn, `PATCH /api/v1/bookings/:id` đổi giờ/phòng bị chặn với `409 PAYMENT_IN_PROGRESS`.
    - `GET /api/v1/payments/vnpay/ipn` (public webhook, rate-limit theo IP, không log `vnp_SecureHash`): Xác thực chữ ký `HMAC-SHA512` (`timingSafeEqual`), `vnp_TmnCode`, và `vnp_Amount` dưới khóa dòng `bookings -> payment_intents`. Trả `RspCode` chuẩn VNPay (`00`, `01`, `02`, `04`, `97`, `99`). Chỉ IPN hợp lệ (`00`) mới chuyển `Booking` sang `PAID + VNPAY`, ghi `AuditEvent` (`BOOKING_PAYMENT_CONFIRMED_ONLINE`) và xếp hàng email `PAYMENT_RECEIPT`. IPN đến muộn trên đơn `CANCELLED` vẫn giữ `status = CANCELLED`, ghi `PAID + VNPAY` + `BOOKING_PAYMENT_LATE_WEBHOOK_ON_CANCELLED` để admin hoàn tiền qua `CWB-83`; IPN đến khi đơn đã thanh toán kênh khác giữ nguyên trạng thái đơn và ghi `BOOKING_PAYMENT_DUPLICATE_CHANNEL`.
    - `POST /api/v1/payments/vnpay/return` (`CUSTOMER` chủ đơn): Xác thực chữ ký phản hồi từ `/payment/vnpay-return`; **không** tự đánh dấu `PAID`, chỉ đóng `PaymentIntent` `PENDING` sang `CANCELLED`/`FAILED` khi mã lỗi khác `00` để mở khóa đổi lịch/thanh toán lại.
    - Non-prod Sandbox (`/api/v1/dev/vnpay-sandbox`): Chỉ mount khi `VNPAY_ENABLE_MOCK=true && NODE_ENV !== 'production'`, mô phỏng thanh toán thành công (`00`), hủy (`24`), thất bại (`51`) và gọi trực tiếp luồng IPN trước khi redirect về `/payment/vnpay-return`.
    - Chi tiết kiến trúc & runbook vận hành: [docs/adr/0004-vnpay-online-payment-and-reconciliation.md](adr/0004-vnpay-online-payment-and-reconciliation.md).
  - **CWB-105 (Xuất lịch `.ics` & Google Calendar):**
    - `GET /api/v1/bookings/:id/calendar.ics` (`CUSTOMER` chủ đơn): kiểm tra quyền sở hữu (`404 BOOKING_NOT_FOUND` nếu không thuộc user hoặc là đơn khách vãng lai), chỉ cho phép tải khi `status === 'CONFIRMED'` (`409 BOOKING_STATE_CONFLICT` với trạng thái khác), trả về `200 text/calendar; charset=utf-8`, `Content-Disposition: attachment; filename="<bookingCode>.ics"`, `Cache-Control: no-store`.
    - Nội dung tuân thủ RFC 5545 (`METHOD:PUBLISH`, `VTIMEZONE`/`TZID=Asia/Ho_Chi_Minh`, `UID:booking-<bookingId>@co-space.local`, `SEQUENCE` lấy từ số lần `BOOKING_RESCHEDULED` trong `AuditEvent`, escape ký tự đặc biệt & lọc control char chống CRLF injection, gập dòng ≤ 75 UTF-8 octets). Gồm tên phòng, mã đơn, địa chỉ từ `ENV.CONTACT.address`; **không** đưa `booking.note` vào lịch.
    - Trên `/booking-confirmation` (khi có booking hợp lệ ở trạng thái `CONFIRMED`) và `/bookings/:id` (khi `CONFIRMED`), hiển thị menu `"Thêm vào lịch"` gồm liên kết **Google Calendar** (`ctz=Asia/Ho_Chi_Minh`, địa chỉ từ `useSiteConfig()`) và tùy chọn **"Tải file .ics"** (tải blob kèm header `Authorization` khi có `booking.id`).
- **Giao diện Lịch sử đặt phòng (`/bookings`)**:
  - Đồng bộ trạng thái URL (`?view=...&page=...`), reload giữ nguyên tab đang chọn, tự động chuẩn hóa query không hợp lệ.
  - 4 tab chọn bộ lọc ("Tất cả", "Sắp tới", "Đã kết thúc", "Đã hủy") với thuộc tính `aria-pressed`. Đổi bộ lọc tự động quay về trang 1.
  - Trình bày thông tin rõ ràng trên từng dòng `BookingHistoryRow`: mã đơn, tên phòng, ngày giờ (Việt Nam `Asia/Ho_Chi_Minh`), tổng tiền (`formatCurrency`), nhãn trạng thái và badge màu riêng biệt. Đơn `CONFIRMED` đang diễn ra (`isOngoing = true`) hiển thị thêm huy hiệu `"Đang diễn ra"` (`booking-ongoing-badge`); đơn `CONFIRMED` bị gián đoạn hiển thị huy hiệu `"Phòng gián đoạn"` (`booking-unavailable-badge`) kèm lý do; đơn `CANCELLED` có trạng thái `REFUNDED` hoặc `PARTIALLY_REFUNDED` hiển thị thêm huy hiệu hoàn tiền (`booking-refund-badge`).
  - Cung cấp nút _"Xem chi tiết →"_ cho từng đơn.
  - Chỉ báo bên hủy đơn (`booking-cancellation-indicator`): Đối với đơn `CANCELLED`, hiển thị "Đã hủy bởi Co-Space" (khi `cancelledBy = ADMIN` hoặc có `cancellationReason`) hoặc "Bạn đã hủy" (khi `cancelledBy = CUSTOMER`).
  - Cơ chế chống stale response và hủy request bằng `AbortController` khi chuyển trang/bộ lọc hoặc đăng xuất.
- **Giao diện Chi tiết đặt phòng (`/bookings/:id`)**:
  - Tải dữ liệu độc lập từ API server theo UUID trên URL; hoạt động ổn định khi truy cập trực tiếp, refresh trình duyệt hoặc qua deep link.
  - Xử lý đầy đủ các trạng thái loading (skeleton), lỗi mạng (kèm nút thử lại), và lỗi không tìm thấy (404/IDOR) với các liên kết quay lại lịch sử và danh sách phòng.
  - Hiển thị banner chi tiết hủy (`cancellation-info-banner`): Khi đơn ở trạng thái `CANCELLED`, hiển thị banner notice tông lỗi (`tone="error"`) ghi rõ bên hủy ("Đã hủy bởi Co-Space" / "Bạn đã hủy"), thời điểm hủy theo giờ Việt Nam, và lý do hủy nếu do Co-Space hủy (nội dung lý do được render dạng text an toàn chống XSS, hỗ trợ ngắt dòng text dài).
  - Hiển thị banner cảnh báo gián đoạn (`room-unavailable-banner`, CWB-91): Khi đơn `CONFIRMED` có `roomUnavailable = true`, hiển thị banner cảnh báo nêu rõ nguyên nhân (đóng cửa / bảo trì / lưu trữ) kèm hướng dẫn đổi sang phòng/khung giờ khác trên `RescheduleBookingDialog` (nếu `UNPAID`) hoặc liên hệ quầy lễ tân (nếu `PAID`).
- **Đổi lịch đặt phòng (`PATCH /api/v1/bookings/:id`, CWB-81, CWB-120)**: Chủ đơn có thể đổi phòng, khung giờ hoặc ghi chú từ trang chi tiết (`/bookings/:id`) qua `RescheduleBookingDialog`; xem đặc tả API đầy đủ tại mục **6. Chính Sách & Quy Trình Đổi Lịch Đặt Phòng Phía Khách Hàng**.

### 5. Chính Sách & Quy Trình Hủy Đặt Phòng Phía Khách Hàng (CWB-26)

Hệ thống cho phép khách hàng (`CUSTOMER`) chủ động tự hủy đơn đặt phòng của mình với các quy tắc nghiệp vụ và ràng buộc toàn vẹn dữ liệu:

- **API Hủy đặt phòng (`PATCH /api/v1/bookings/:id/cancel`)**:
  - Yêu cầu xác thực JWT với vai trò `CUSTOMER`. Thiếu token trả về `401 UNAUTHORIZED`; vai trò `ADMIN` trả về `403 FORBIDDEN`.
  - Quyền sở hữu được kiểm tra nghiêm ngặt tại cơ sở dữ liệu (`userId = req.user.sub`). Khách hàng không thể hủy đơn của người khác; nếu ID không tồn tại hoặc thuộc người khác, trả về `404 BOOKING_NOT_FOUND` để chống IDOR.
  - Tham số `:id` được kiểm tra định dạng UUID. Nghiêm cấm nhận body hoặc query lạ (`400 VALIDATION_ERROR`).
- **Quy tắc thời gian hủy (1-Hour Policy)**:
  - Khách hàng chỉ được tự hủy đơn nếu thời gian bắt đầu còn **ít nhất 1 giờ** (`startTime - serverNow >= 60 phút`). Giờ server là nguồn thẩm quyền duy nhất, không phụ thuộc vào đồng hồ thiết bị client.
  - Nếu yêu cầu hủy được gửi sát giờ (< 1 giờ hoặc giờ bắt đầu đã qua), hệ thống từ chối và trả về lỗi `400 CANCELLATION_POLICY_VIOLATION` kèm thông báo giải thích chính sách: _"Chỉ được hủy đặt phòng trước thời gian bắt đầu ít nhất 1 giờ"_.
- **Tính nguyên tử & Khóa dữ liệu (Transaction & Row-Locking)**:
  - Thao tác kiểm tra trạng thái, kiểm tra thời gian và cập nhật trạng thái diễn ra trong một MySQL transaction có khóa dòng bằng `FOR UPDATE`.
  - Chỉ đơn ở trạng thái `CONFIRMED` mới được phép hủy. Đơn ở trạng thái khác (`COMPLETED`, `NO_SHOW`) trả về `409 BOOKING_STATE_CONFLICT`.
  - Cơ chế Idempotent: Đơn đã ở trạng thái `CANCELLED` khi gọi lại sẽ trả về thành công `200 OK` với dữ liệu hiện tại, không gây lỗi và không tạo side effect lặp.
  - Khi đơn chuyển sang `CANCELLED`, khung giờ đặt phòng được giải phóng ngay lập tức khỏi availability để người dùng khác có thể đặt chỗ.
  - Khi khách hàng hủy đơn thành công, hệ thống cập nhật `status = CANCELLED`, đồng thời ghi nhận `cancelledAt` bằng thời điểm server hiện tại và `cancelledBy = 'CUSTOMER'`. Response DTO phản hồi trả về đầy đủ các trường này.
- **Trải nghiệm người dùng (Frontend Cancellation UI)**:
  - Tại trang chi tiết đặt phòng (`/bookings/:id`), hiển thị nút _"Hủy đặt phòng"_ cùng thông tin chính sách hủy trước 1 giờ dành cho đơn `CONFIRMED`.
  - Hộp thoại xác nhận thao tác rõ ràng để tránh người dùng bấm nhầm.
  - Khóa nút và hiển thị trạng thái đang xử lý (`isCancelling`), cập nhật trực tiếp huy hiệu trạng thái sang _"Đã hủy"_ khi thành công mà không cần tải lại toàn trang, đồng thời hiển thị banner thông báo chi tiết hủy (`cancellation-info-banner`).
  - Hiển thị banner thông báo lỗi chính sách (`role="alert"`) hoặc lỗi xung đột trạng thái (kèm nút tải lại dữ liệu).

#### Doanh thu khi hủy booking (CWB-40) và Ghi nhận hoàn tiền (CWB-83)

Khi hủy booking của CUSTOMER hoặc ADMIN, `paymentStatus`, `paymentMethod`, `totalAmount` ban đầu được giữ nguyên (CWB-40). Hệ thống hỗ trợ Admin ghi nhận hoàn tiền cho các booking đã thanh toán bị hủy (`CANCELLED` + `PAID`/`PARTIALLY_REFUNDED`) qua endpoint `POST /api/v1/admin/bookings/:id/refund` (CWB-83):

- **Quy tắc hoàn tiền (`POST /api/v1/admin/bookings/:id/refund`)**:
  - Yêu cầu xác thực JWT với vai trò `ADMIN`. Thiếu token → `401 UNAUTHORIZED`; vai trò `CUSTOMER` → `403 FORBIDDEN`.
  - Body: `{ amount: number | string, method: "CASH" | "QR" | "VNPAY", reason: string }` (lý do 1–500 ký tự).
  - Khóa dòng booking bằng `SELECT ... FOR UPDATE` trong transaction.
  - Điều kiện: booking phải ở trạng thái `CANCELLED` và `paymentStatus` khác `UNPAID` (ngược lại → `409 BOOKING_STATE_CONFLICT`).
  - Booking đã hoàn đủ 100% (`refundedAmount >= totalAmount`) → `409 BOOKING_ALREADY_FULLY_REFUNDED`.
  - Số tiền hoàn phải lớn hơn 0 và không vượt quá số dư có thể hoàn (`amount <= totalAmount - refundedAmount`); nếu vượt → `400 REFUND_AMOUNT_EXCEEDED`.
  - Cập nhật `refundedAmount = refundedAmount + amount`. Nếu hoàn đủ 100% → `paymentStatus = REFUNDED`, nếu hoàn một phần → `paymentStatus = PARTIALLY_REFUNDED`.
  - Tạo bản ghi trong bảng `Refund` và lưu `AuditEvent` (`action = 'BOOKING_REFUNDED'`) trong cùng transaction.

Revenue API (`GET /api/v1/admin/revenue`, alias `/admin/bookings/revenue`) và KPI
(`/admin/dashboard/kpi`) dùng chung quy tắc tính tiền bằng Decimal:

- `actualRevenue`: tổng doanh thu thực tế từ mọi booking đã thanh toán (`PAID`, `PARTIALLY_REFUNDED`, `REFUNDED`), tính bằng `totalAmount - refundedAmount`.
- `unpaidRevenue`: tổng tiền booking `UNPAID` chưa bị hủy; đơn `CANCELLED + UNPAID` không đóng góp.
- `potentialRevenue = actualRevenue + unpaidRevenue`.
- `paidBookings`/`paidBookingsCount` đếm mọi booking đã thanh toán có doanh thu thực > 0 (`totalAmount - refundedAmount > 0`); booking đã hoàn 100% (`REFUNDED`) không tính vào `paidBookings`. `unpaidBookings`/`unpaidBookingsCount`
  chỉ đếm UNPAID chưa bị hủy. Số đơn hủy đếm độc lập và có thể đồng thời thuộc nhóm PAID;
  không cộng các nhóm này để suy ra tổng số booking.
- Tiền và số lượng được tổng hợp ngay trong MySQL bằng `groupBy (status, paymentStatus)` với
  `SUM(total_amount)`/`COUNT(*)`, nên chỉ tối đa 8 dòng được trả về Node dù dữ liệu lớn đến đâu
  (CWB-57). KPI chỉ tải khoảng thời gian của booking `CONFIRMED`/`COMPLETED` để tính lấp đầy.
  Cả hai báo cáo dùng chung một hàm quy tắc (`summarizeRevenueGroups`).
- **Kỳ báo cáo luôn có giới hạn (CWB-57)**: `GET /admin/revenue` không bao giờ quét toàn bảng. Ngày tính theo giờ Việt Nam, lọc theo `startTime`:
  - không gửi `startDate`/`endDate` → **90 ngày gần nhất** đến hôm nay;
  - chỉ gửi `startDate` → đến hôm nay (hoặc đúng ngày đó nếu là ngày tương lai);
  - chỉ gửi `endDate` → 90 ngày kết thúc tại `endDate`;
  - kỳ dài hơn **366 ngày** (tính cả hai đầu) → `400 VALIDATION_ERROR`.
  - Response `period.startDate`/`period.endDate` luôn là kỳ đã áp dụng (không còn `null`). Màn quản trị đặt phòng hiển thị dòng "Doanh thu từ … đến …".
- **Lịch phòng phân trang (CWB-57)**: `GET /admin/dashboard/schedule?date=&page=&limit=`:
  - `page` ≥ 1 (mặc định 1), `limit` 1–50 (mặc định 20); sai → `400`.
  - Phòng sắp theo `status, name, id` nên các trang không trùng hoặc sót phòng.
  - Response thêm `pagination { page, limit, total, totalPages }` và `summary { totalRooms, availableRooms, maintenanceRooms }` (đếm trên toàn bộ phòng, dùng cho thẻ KPI số phòng).
  - Các slot lịch giữ nguyên thứ tự ưu tiên `BOOKED` trước `CLOSED` và bảo toàn `reason` của `Closure` chồng lấn để `RoomOverviewGrid` hiển thị trong tooltip; khi một trang chỉ gồm các phòng `MAINTENANCE` (`slots: []`), `RoomOverviewGrid` tự sinh trục 30 phút `07:00–22:00` (giờ Việt Nam) từ prop `date` để giữ nguyên cấu trúc bảng (CWB-116).
  - Dashboard có thanh phân trang dưới lưới lịch phòng.

**Xuất CSV (CWB-69):** `GET /api/v1/admin/reports/bookings.csv` và `GET /api/v1/admin/reports/revenue.csv` (chỉ ADMIN; thiếu token `401`, CUSTOMER `403`).

- Query bắt buộc `startDate`, `endDate` (`YYYY-MM-DD`, theo ngày bắt đầu giờ Việt Nam, kỳ tối đa 92 ngày); tùy chọn `roomId`, `paymentStatus` (thuộc enum `PaymentStatus`: `UNPAID`, `PAID`, `PARTIALLY_REFUNDED`, `REFUNDED`). Query khác hoặc kỳ sai trả `400 VALIDATION_ERROR`. Hơn 10.000 đơn trả `400 EXPORT_TOO_LARGE` (cần thu hẹp kỳ).
- File UTF-8 có BOM (Excel đọc đúng tiếng Việt), dòng CRLF, `Content-Disposition: attachment`, `Cache-Control: no-store`. Thời gian theo giờ Việt Nam. Ô bắt đầu bằng `=`, `+`, `-`, `@` hoặc tab được thêm `'` để chống CSV/formula injection; giá trị có dấu phẩy/ngoặc kép/xuống dòng được bọc ngoặc kép theo RFC 4180.
- `bookings.csv`: mã đơn, phòng, tên khách, loại khách (tài khoản/vãng lai), bắt đầu/kết thúc, trạng thái, thanh toán, phương thức, số tiền. Không xuất email, mật khẩu, token hay dữ liệu ngoài quyền ADMIN.
- `revenue.csv`: theo ngày và dòng `Tổng`, dùng cùng quy tắc doanh thu với API (`actual` chỉ tính PAID; CANCELLED + UNPAID không đóng góp). Trước khi xuất chạy lazy no-show evaluation trong phạm vi kỳ/phòng được xuất (CWB-57).
- Client: khối "Xuất báo cáo CSV" trên trang quản lý đặt phòng (chọn kỳ và trạng thái thanh toán, hiển thị lỗi từ server).

Booking đã hủy không đóng góp thời gian sử dụng phòng dù đã PAID. Ví dụ PAID `100.00`
sau hủy vẫn đóng góp `100.00` vào actual và potential, `0.00` vào unpaid.
Booking PAID đã hủy trong lịch sử cũng được tính lại khi đọc báo cáo; không cần migration.

Bộ lọc kỳ thống nhất cho `/admin/dashboard/kpi`, `/admin/dashboard/trends`, `/admin/revenue` và `revenue.csv`: đều lọc và gom doanh thu/số đơn theo `startTime` trong `[startDate, endDate)` (giờ Việt Nam, kỳ tối đa 92 ngày cho dashboard), tính `NO_SHOW`/`CANCELLED` đã thanh toán và trừ `refundedAmount`. Riêng `occupancyRate` trên dashboard vẫn tính theo khoảng giao với `AVAILABLE` room-time (CWB-42).

- **Báo cáo xu hướng Dashboard (CWB-103)**: `GET /api/v1/admin/dashboard/kpi` và `GET /api/v1/admin/dashboard/trends` (chỉ ADMIN; thiếu token `401`, CUSTOMER `403`):
  - Query hợp lệ: `period = day | week | month | custom` (mặc định `day`), `date` (`YYYY-MM-DD`, dùng cho `day`/`week`/`month`), `startDate` & `endDate` (`YYYY-MM-DD`, bắt buộc khi `period=custom` và cấm truyền ở các kỳ khác; `startDate <= endDate`; tối đa **92 ngày** inclusive, vượt quá trả `400 VALIDATION_ERROR`).
  - `GET /admin/dashboard/trends` aggregate trực tiếp trong MySQL bằng `$queryRaw` parameterized với `DATE_ADD(start_time, INTERVAL 7 HOUR)` trong snapshot `RepeatableRead` sau `evaluateNoShowBookings` theo phạm vi kỳ, trả về:
    - `summary`: `totalBookings`, `actualRevenue`, `potentialRevenue`, `unpaidRevenue`, `occupancyRate`, `totalRoomMinutes`, `bookedMinutes`, `confirmed`, `completed`, `cancelled`, `noShow`, `cancelRate`, `noShowRate` (`cancelled/noShow` trên `totalBookings`, làm tròn 1 chữ số thập phân).
    - `dailySeries`: đủ các ngày trong kỳ (điền 0 cho ngày trống), gồm `actualRevenue`, `bookings`, `occupancyRate`, `bookedMinutes`, `totalRoomMinutes`, `cancelled`, `noShow`.
    - `roomBreakdown`: toàn bộ phòng `AVAILABLE`/`MAINTENANCE` (kể cả 0 đơn) và phòng `ARCHIVED` có booking hoặc `AVAILABLE` room-time trong kỳ.
    - `peakHours`: ma trận `7 thứ (1=Thứ 2..7=CN) × 30 khung 30 phút (07:00–22:00 VN)`, đếm số lượt đặt `CONFIRMED` + `COMPLETED` chiếm từng khung.
  - Giao diện `/admin/dashboard` đồng bộ `period`, `date`, `startDate`, `endDate` lên URL query params, hiển thị 2 biểu đồ SVG 0-dep (Cột doanh thu ngày & Đường lấp đầy %) kèm bảng `sr-only` và nút bật/tắt bảng số liệu, bảng phân tích phòng có sort & badge trạng thái (card trên mobile), heatmap giờ cao điểm và giữ Time-grid 1 ngày ở bên dưới.

```bash
npm run test --workspace=apps/server -- src/__tests__/booking-revenue.test.ts src/__tests__/revenue.repository.test.ts src/__tests__/admin-dashboard.test.ts
npm run test:integration --workspace=apps/server -- src/__tests__/revenue-cancellation.integration.test.ts src/__tests__/admin-dashboard.integration.test.ts
```

#### Tỷ lệ sử dụng phòng theo thời gian (CWB-42)

`GET /api/v1/admin/dashboard/kpi` hỗ trợ `period = day | week | month | custom` (tối đa 92 ngày) theo Asia/Ho_Chi_Minh.
`totalRoomMinutes` là tổng thời gian trạng thái `AVAILABLE` của từng phòng giao với kỳ báo cáo,
không sớm hơn `createdAt`. Giữ cơ sở thời gian toàn ngày 24 giờ của dashboard hiện có;
đây không phải tỷ lệ trên giờ mở cửa. Phòng mới chỉ đóng góp từ lúc được tạo.

`bookedMinutes` chỉ gồm `CONFIRMED`/`COMPLETED`, lấy phần thời gian booking giao với chính các
khoảng khả dụng trên. Khoảng bảo trì không đóng góp vào cả tử và mẫu, kể cả còn booking đã được
ADMIN chấp nhận giữ lại. Booking không bị hủy hay đổi trạng thái do phép tính này.
Revenue, số lượt booking và status breakdown vẫn tính độc lập theo quy tắc hiện hành.

Các khoảng dùng `[start, end)`: trạng thái mới hiệu lực ngay tại mốc chuyển; phút lẻ được giữ lại
để không làm tròn từng khoảng gây sai số. `occupancyRate = bookedMinutes / totalRoomMinutes * 100`,
làm tròn một chữ số thập phân; mẫu bằng 0 trả 0. Không clamp để che lỗi dữ liệu.
API tiếp tục trả `bookedMinutes` và `totalRoomMinutes` dạng số thực chính xác (không làm tròn thành số nguyên phút ở server để tránh sai số làm tròn kép); giao diện `/admin/dashboard` quy đổi sang giờ và định dạng theo `vi-VN` tối đa 1 chữ số thập phân (`"Đã đặt X giờ / Y giờ khả dụng"`, CWB-93).
Đọc booking và inventory trong cùng snapshot MySQL Repeatable Read.

Lịch sử `room_status_history` được ghi trong giao dịch tạo phòng/đổi trạng thái, sau khóa dòng phòng.
Cập nhật cùng trạng thái không thêm sự kiện; hai thay đổi quá sát nhau được xếp cách nhau tối thiểu 1 ms.
Seed cũng ghi lịch sử. Không sửa trạng thái trực tiếp bằng SQL/script bỏ qua lịch sử.

Backfill dùng trạng thái hiện tại từ ngày tạo phòng, vì lịch sử trước nâng cấp chưa tồn tại.
Đây là giả định dữ liệu, không phải khôi phục lịch sử chính xác. Nếu có hồ sơ bảo trì bên ngoài,
cần đối soát và chuẩn bị migration hiệu chỉnh riêng trước khi dựa vào báo cáo cũ.
Quy trình triển khai xem README, kế hoạch chi tiết xem `docs/plans/cwb-42-dashboard-occupancy.md`.

```bash
npm run test --workspace=apps/server -- src/__tests__/admin-dashboard.repository.test.ts src/__tests__/admin-dashboard.service.test.ts src/__tests__/admin-dashboard.test.ts src/__tests__/room-repository.test.ts
npm run test:integration --workspace=apps/server -- src/__tests__/admin-dashboard.integration.test.ts src/__tests__/admin-room.integration.test.ts
```

#### Kiểm thử Lịch sử, Chi tiết & Hủy đặt phòng (CWB-25, CWB-26)

```bash
# Unit & API tests (mocked DB, query validation, RBAC, time boundary 1h)
npm run test --workspace=apps/server -- src/__tests__/booking-history.test.ts src/__tests__/booking-cancellation.test.ts src/__tests__/booking-time.test.ts

# Integration tests (MySQL thật, cách ly dữ liệu giữa 2 Customer, 4 bộ lọc, locking và concurrency hủy phòng)
npm run test:integration --workspace=apps/server -- src/__tests__/booking-history.integration.test.ts src/__tests__/booking-cancellation.integration.test.ts

# Frontend tests (Lịch sử đặt phòng, Chi tiết đặt phòng, Quy trình hủy phòng và Guard)
npm run test --workspace=apps/client -- src/__tests__/BookingHistoryPage.test.tsx src/__tests__/BookingDetailPage.test.tsx
```

---

### 6. Chính Sách & Quy Trình Đổi Lịch Đặt Phòng Phía Khách Hàng (CWB-81, cập nhật CWB-120)

Hệ thống cho phép khách hàng (`CUSTOMER`) tự đổi phòng, khung giờ hoặc ghi chú cho đơn đặt phòng của chính mình qua `PATCH /api/v1/bookings/:id` với đầy đủ khóa đồng thời và ràng buộc nghiệp vụ:

- **Quyền truy cập & Rate Limit**:
  - Yêu cầu xác thực JWT với vai trò `CUSTOMER`. Thiếu, sai hoặc đã thu hồi token trả `401 UNAUTHORIZED`; vai trò `ADMIN` trả `403 FORBIDDEN`.
  - **Dùng chung rate limit với tạo booking (`createBookingRateLimiter`)**: giới hạn **20 request / 15 phút cho mỗi tài khoản đã xác thực** (theo `sub` của JWT, không theo IP), tính gộp cả `POST /api/v1/bookings` và `PATCH /api/v1/bookings/:id` cho mọi request (kể cả lỗi validation); vượt ngưỡng trả `429 TOO_MANY_REQUESTS` kèm header `RateLimit-*`.
  - **Không hỗ trợ `Idempotency-Key`** và **không kiểm tra lại `ACTIVE_BOOKING_LIMIT`** (vì đổi lịch cập nhật đơn hiện có, không tạo đơn mới).
- **Tham số & Payload Request (`application/json`)**:
  - Path param `:id` (bắt buộc): UUID hợp lệ của đơn đặt phòng.
  - Query params: không chấp nhận tham số truy vấn (`.strict()`, có query lạ → `400 VALIDATION_ERROR`).
  - Body (`.strict()`, chặn mass assignment mọi trường hệ thống như `status`, `totalAmount`, `paymentStatus`, `bookingCode`, `userId`):
    - `startTime` (bắt buộc): Chuỗi ISO 8601 có offset (ví dụ: `2026-11-08T06:00:00.000Z`).
    - `endTime` (bắt buộc): Chuỗi ISO 8601 có offset.
    - `roomId` (tùy chọn): UUID phòng đích; nếu bỏ qua, giữ nguyên phòng hiện tại của đơn.
    - `note` (tùy chọn): Chuỗi ≤ 500 ký tự (sau trim) hoặc `null`; chuỗi rỗng hoặc chỉ khoảng trắng chuẩn hóa thành `null`; nếu bỏ qua (`undefined`), giữ nguyên `note` hiện tại.
  ```json
  {
    "roomId": "22222222-2222-4222-8222-222222222222",
    "startTime": "2026-11-08T06:00:00.000Z",
    "endTime": "2026-11-08T08:00:00.000Z",
    "note": "Đổi sang giờ chiều"
  }
  ```
- **Thứ tự khóa dữ liệu, Kiểm tra nghiệp vụ & Thứ tự lỗi (`booking.repository.ts:rescheduleBooking`)**:
  - Toàn bộ thao tác chạy trong `prisma.$transaction` với thứ tự khóa hàng cố định **`users → bookings → rooms`** (`SELECT ... FOR UPDATE`) để tránh deadlock:
    1. **Khóa `users` (`lockBookableCustomer`)**: tài khoản không tồn tại hoặc đã xóa (`deleted_at IS NOT NULL`) → `401 UNAUTHORIZED`; tài khoản bị khóa (`locked_at IS NOT NULL`) → `403 ACCOUNT_LOCKED`; chưa xác thực email (`email_verified_at IS NULL`) → `403 EMAIL_NOT_VERIFIED`.
    2. **Khóa `bookings` theo `(id, user_id)`**: không tồn tại hoặc thuộc khách hàng khác → `404 BOOKING_NOT_FOUND` (chống IDOR); `status !== CONFIRMED` → `409 BOOKING_STATE_CONFLICT`; `payment_status === PAID` → `409 PAID_BOOKING_CANNOT_RESCHEDULE` (các trạng thái hoàn tiền chỉ tồn tại ở đơn `CANCELLED` nên bị chặn ở bước `CONFIRMED`).
    3. **Khóa phòng đích `rooms` (`lockRoomRow`, `input.roomId ?? lockedBooking.room_id`)**: phòng không tồn tại → `404 ROOM_NOT_FOUND`. Ngay **sau** khi giữ khóa phòng đích, server mới đọc mốc giờ `now` (`evaluationTime`, cùng nguyên tắc `CWB-51`) để thời gian chờ khóa không che khuất hạn đổi lịch 1 giờ hoặc hạn đặt trước 30 phút.
    4. **Chính sách 1 giờ trên giờ bắt đầu cũ (`validateCustomerRescheduleTime`)**: yêu cầu `existingStartTime - now >= 60 phút` (`RESCHEDULE_MIN_LEAD_MINUTES = 60`). Đúng 60 phút hợp lệ; dưới 60 phút trả `400 RESCHEDULE_POLICY_VIOLATION`.
    5. **Trạng thái phòng đích & Policy thời gian mới**: phòng đích phải `AVAILABLE` (`MAINTENANCE`/`ARCHIVED` → `409 ROOM_NOT_AVAILABLE`); khung giờ mới phải đạt toàn bộ quy tắc `validateBookingTime` (slot 30 phút, 1–8 giờ, không quá khứ, đặt trước ≥ 30 phút, trong `BOOKING_MAX_ADVANCE_DAYS`, giờ hoạt động 07:00–22:00 giờ VN); và không giao `Closure` của phòng đích hoặc toàn cơ sở (`409 ROOM_CLOSED` kèm `details: { reason }`).
  - **Nhánh No-op / chỉ đổi `note` (CWB-120)**: Khi `roomId`, `startTime` và `endTime` không đổi, các bước kiểm tra phòng đích, policy thời gian và `Closure` ở trên vẫn chạy để không bao giờ trả `200` trên slot đang `CLOSED` hoặc phòng `MAINTENANCE`/`ARCHIVED`. Nếu hợp lệ, server chỉ cập nhật `note` (khi đổi) và **bỏ qua** kiểm tra overlap, tính lại giá, ghi `AuditEvent` `BOOKING_RESCHEDULED`, chạm `BOOKING_REMINDER` và xếp hàng/kích hoạt email.
  - **Overlap, Tính lại giá & Giữ nguyên `bookingCode`**:
    - Kiểm tra trùng lịch trên phòng đích với booking `CONFIRMED` thỏa `existing.startTime < newEndTime AND existing.endTime > newStartTime`, **loại trừ chính đơn hiện tại** (`id != booking.id`); trùng trả `409 BOOKING_CONFLICT`.
    - Tính lại `totalAmount` theo đơn giá `price_per_hour` hiện hành của **phòng đích** × thời lượng mới (`Prisma.Decimal`, làm tròn `ROUND_HALF_UP` 2 chữ số thập phân).
    - **Giữ nguyên `bookingCode`** ban đầu (kể cả phần ngày `YYYYMMDD` gốc dù đổi sang ngày khác).
  - **Audit & Email Outbox (khi lịch thực sự đổi)**:
    - Ghi `AuditEvent` (`action = BOOKING_RESCHEDULED`, `entityType = BOOKING`, `actor = CUSTOMER`, `before`/`after` chứa `bookingCode`, `roomId`, `startTime`, `endTime`, `totalAmount`) trong cùng transaction.
    - Đồng bộ `BOOKING_REMINDER` của booking theo giờ bắt đầu mới (nếu còn `<= BOOKING_REMINDER_HOURS` thì `upsert` `SKIPPED` với `last_error = SHORT_NOTICE_RESCHEDULE` để tránh gửi kép; nếu xa hơn thì xóa bản ghi cũ để worker quét lại theo lịch mới), đồng thời `upsert` `EmailOutbox` (`kind = BOOKING_RESCHEDULED`, `eventKey = ''`) reset về `QUEUED`, `attempts = 0`, `lastError = null`, `sentAt = null` (đổi lịch nhiều lần mỗi lần gửi lại 1 email mới); sau commit gọi `emailOutbox.kick()`. Lỗi SMTP không làm rollback thao tác đổi lịch.
- **Phản hồi `200 OK`**:
  - Trả về `BookingResponseDto` đầy đủ kèm `paymentInstructions` (tính theo `totalAmount` mới nếu đã cấu hình tài khoản ngân hàng); cờ nội bộ `isRescheduled` không xuất ra JSON.
  ```json
  {
    "success": true,
    "message": "Đổi lịch đặt phòng thành công",
    "data": {
      "id": "11111111-1111-4111-8111-111111111111",
      "bookingCode": "CS-20261108-ABCD",
      "room": {
        "id": "22222222-2222-4222-8222-222222222222",
        "name": "Creative Studio"
      },
      "startTime": "2026-11-08T06:00:00.000Z",
      "endTime": "2026-11-08T08:00:00.000Z",
      "checkedInAt": null,
      "attendanceTrackingEnabled": true,
      "totalAmount": "600000.00",
      "note": "Đổi sang giờ chiều",
      "status": "CONFIRMED",
      "paymentStatus": "UNPAID",
      "paymentMethod": null,
      "paidAt": null,
      "cancellationReason": null,
      "cancelledAt": null,
      "cancelledBy": null,
      "refundedAmount": "0.00",
      "roomUnavailable": false,
      "roomUnavailableReason": null,
      "roomUnavailableCause": null,
      "isOngoing": false,
      "paymentInstructions": null
    }
  }
  ```
- **Bảng mã lỗi**:

  | HTTP  | Code                             | Điều kiện kích hoạt                                                                         |
  | ----- | -------------------------------- | ------------------------------------------------------------------------------------------- |
  | `401` | `UNAUTHORIZED`                   | Thiếu, sai, hết hạn/thu hồi JWT, hoặc tài khoản không tồn tại / đã bị xóa                   |
  | `403` | `FORBIDDEN`                      | Vai trò không phải `CUSTOMER` (ví dụ `ADMIN`)                                               |
  | `429` | `TOO_MANY_REQUESTS`              | Vượt 20 request / 15 phút theo tài khoản (dùng chung với `POST /api/v1/bookings`)           |
  | `400` | `VALIDATION_ERROR`               | `:id` không phải UUID, có query param lạ, sai ISO 8601, có field lạ hoặc `note > 500` ký tự |
  | `403` | `ACCOUNT_LOCKED`                 | Tài khoản khách hàng đang bị khóa (`locked_at IS NOT NULL`)                                 |
  | `403` | `EMAIL_NOT_VERIFIED`             | Tài khoản khách hàng chưa xác thực email (`email_verified_at IS NULL`)                      |
  | `404` | `BOOKING_NOT_FOUND`              | Đơn không tồn tại hoặc thuộc khách hàng khác (IDOR)                                         |
  | `409` | `BOOKING_STATE_CONFLICT`         | Đơn không ở trạng thái `CONFIRMED` (`CANCELLED`, `COMPLETED`, `NO_SHOW`)                    |
  | `409` | `PAID_BOOKING_CANNOT_RESCHEDULE` | Đơn đã thanh toán (`paymentStatus = PAID`), cần liên hệ quầy lễ tân                         |
  | `404` | `ROOM_NOT_FOUND`                 | Phòng đích `roomId` không tồn tại                                                           |
  | `400` | `RESCHEDULE_POLICY_VIOLATION`    | Thời gian bắt đầu **cũ** còn ít hơn 1 giờ (`< 60` phút) hoặc đã qua                         |
  | `409` | `ROOM_NOT_AVAILABLE`             | Phòng đích ở trạng thái `MAINTENANCE` hoặc `ARCHIVED`                                       |
  | `400` | `INVALID_SLOT`                   | Khung giờ mới không đúng mốc 30 phút (`:00`/`:30`, giây/ms = 0) hoặc `endTime <= startTime` |
  | `400` | `MIN_DURATION`                   | Thời lượng mới nhỏ hơn 1 giờ (60 phút)                                                      |
  | `400` | `MAX_DURATION`                   | Thời lượng mới lớn hơn 8 giờ (480 phút)                                                     |
  | `400` | `PAST_TIME`                      | Giờ bắt đầu mới ở trong quá khứ (`newStartTime <= now`)                                     |
  | `400` | `ADVANCE_NOTICE`                 | Giờ bắt đầu mới cách hiện tại dưới 30 phút                                                  |
  | `400` | `BOOKING_HORIZON`                | Giờ bắt đầu mới vượt quá `BOOKING_MAX_ADVANCE_DAYS` ngày                                    |
  | `400` | `OUTSIDE_OPERATING_HOURS`        | Khung giờ mới ngoài 07:00–22:00 hoặc không cùng một ngày (giờ VN)                           |
  | `409` | `ROOM_CLOSED`                    | Khung giờ mới giao với `Closure` của phòng đích hoặc toàn cơ sở (`details.reason`)          |
  | `409` | `BOOKING_CONFLICT`               | Khung giờ mới trùng với booking `CONFIRMED` khác trên phòng đích                            |
  | `500` | `INTERNAL_SERVER_ERROR`          | Lỗi hạ tầng ngoài dự kiến                                                                   |

- **Giao diện Đổi lịch phía Client (`RescheduleBookingDialog`)**:
  - Mở từ `/bookings/:id` khi đơn `CONFIRMED` + `UNPAID` (đơn `PAID` không tự đổi trực tuyến, hướng dẫn liên hệ quầy lễ tân). Cho chọn phòng `AVAILABLE`, ngày xem lịch và slot trên `TimeGrid` (giờ VN), hiển thị tạm tính giá mới, gửi `PATCH /api/v1/bookings/:id` với `AbortController` và hiển thị thông báo lỗi server trong `Notice` (`role="alert"`).

#### Kiểm thử Đổi lịch đặt phòng (CWB-81, CWB-120)

```bash
# Unit & API tests (RBAC, strict validation, error mapping, outbox kick, no-op & paymentInstructions)
npm run test --workspace=apps/server -- src/__tests__/booking-reschedule.test.ts src/__tests__/booking-notification.test.ts

# Integration tests (MySQL thật, khóa users->bookings->rooms, biên 1h, tính lại giá, giữ bookingCode, closure & email outbox)
npm run test:integration --workspace=apps/server -- src/__tests__/booking-reschedule.integration.test.ts src/__tests__/closure.integration.test.ts src/__tests__/email-outbox.integration.test.ts

# Frontend & E2E tests (RescheduleBookingDialog, cảnh báo gián đoạn & luồng đổi lịch trên trình duyệt)
npm run test --workspace=apps/client -- src/__tests__/BookingDetailPage.test.tsx
npm run test:e2e:headed -- e2e/closure.spec.ts
```

---

### 6b. Đặt Lịch Định Kỳ Hằng Tuần / 2 Tuần (`BookingSeries`, CWB-107)

- **Dữ liệu (`booking_series` & `bookings.series_id/series_index`)**: `BookingSeries` lưu `userId` (nullable với khách vãng lai), `guestName`/`guestPhone`, `roomId`, `intervalWeeks` (`1 | 2`), `requestedOccurrences` (`2..8`), `anchorStartTime`/`anchorEndTime`, và khóa `Idempotency-Key` (`@@unique([idempotencyScope, idempotencyKey])`). Mỗi buổi tạo thành một `Booking` (`status = CONFIRMED`, `paymentStatus = UNPAID`) có mã `CS-YYYYMMDD-XXXX` riêng, gắn `seriesId` và `seriesIndex` (`1..N`).
- **Endpoints Customer (`/api/v1/bookings/series/*`, mount trước `/:id`)**:
  - `POST /api/v1/bookings/series/preview`: kiểm tra trước từng buổi (`AVAILABLE`, `BOOKING_CONFLICT`, `ROOM_CLOSED`, `OUT_OF_HORIZON`) trong `BOOKING_MAX_ADVANCE_DAYS` (60 ngày).
  - `POST /api/v1/bookings/series`: tạo chuỗi trong 1 transaction dưới khóa `users -> rooms -> booking_series` (`conflictMode`: `ALL_OR_NOTHING` mặc định hoặc `SKIP_CONFLICTS` khi còn `>= 2` buổi khả dụng; `< 2` buổi trả `409 SERIES_INSUFFICIENT_OCCURRENCES`; ngoài horizon trả `400 BOOKING_HORIZON`), hỗ trợ `Idempotency-Key` (đọc không khóa sau khóa phòng để tránh gap-lock deadlock), rate limit `createBookingRateLimiter` (20 req / 15m).
  - `GET /api/v1/bookings/series/:seriesId` & `GET /api/v1/bookings/series/:seriesId/calendar.ics`: xem chi tiết chuỗi (tự đánh giá lazy no-show) và tải `.ics` (`METHOD:PUBLISH`, `RRULE:FREQ=WEEKLY;INTERVAL=1|2;COUNT=N`, `EXDATE` cho buổi bị bỏ qua/đã hủy, `RECURRENCE-ID` cho buổi bị dời lẻ).
  - `PATCH /api/v1/bookings/series/:seriesId/cancel`: hủy mọi buổi `CONFIRMED` còn `>= 1` giờ (`CANCELLATION_MIN_LEAD_MINUTES`), tự đóng `PaymentIntent` `PENDING`, giữ nguyên & báo rõ các buổi đã qua hoặc `< 1` giờ (`skippedBookings[]`; trả `409 SERIES_NO_ELIGIBLE_BOOKINGS` nếu không còn buổi nào đủ điều kiện).
  - `PATCH /api/v1/bookings/series/:seriesId`: dời đồng thời `dayOffset` (`-30..30`), `startTimeOfDay`/`endTimeOfDay` (`HH:mm` mốc 30p), `roomId` (tùy chọn), `note` (tùy chọn) theo chế độ `ALL_OR_NOTHING` trên mọi buổi `CONFIRMED + UNPAID` còn `>= 1` giờ không có `PaymentIntent` `PENDING` (các buổi đã thanh toán, `< 1` giờ hoặc đang có `PaymentIntent` `PENDING` còn hạn được giữ nguyên và báo rõ trong `skippedBookings[]`; kiểm tra xung đột phòng/closure/horizon và loại trừ lẫn nhau các buổi đang được dời cùng lúc).
- **Endpoints Admin (`/api/v1/admin/bookings/series/*` & `/api/v1/admin/bookings/guest/series`, mount trước `/bookings/:id`)**:
  - `POST /api/v1/admin/bookings/series/preview`, `POST /api/v1/admin/bookings/series` (đặt hộ khách có tài khoản, áp dụng quota), `POST /api/v1/admin/bookings/guest/series` (khách vãng lai, miễn quota và không gửi email), `GET /api/v1/admin/bookings/series/:seriesId`, `GET /api/v1/admin/bookings/series/:seriesId/calendar.ics`, `PATCH /api/v1/admin/bookings/series/:seriesId/cancel` (bắt buộc `reason`), `PATCH /api/v1/admin/bookings/series/:seriesId` (bắt buộc `reason`, hỗ trợ `acknowledgePriceDelta: true` cho buổi `PAID` chênh lệch giá).
- **Email & Lịch sử**: Thao tác tạo/hủy/đổi lịch cấp chuỗi xếp hàng **1** email tóm tắt (`BOOKING_SERIES_CONFIRMATION`, `BOOKING_SERIES_CANCELLATION`, `BOOKING_SERIES_RESCHEDULED`) đính kèm `.ics` `RRULE`; nhắc lịch (`BOOKING_REMINDER`), biên lai (`PAYMENT_RECEIPT`) và thao tác sửa 1 buổi lẻ giữ nguyên ở mức từng `Booking`. Lịch sử `/bookings` & `/admin/bookings` giữ phân trang phẳng với huy hiệu `Định kỳ · Buổi k/N`, còn `BookingDetailPage` & Admin modal nhúng Thẻ Chuỗi Định Kỳ.

---

### 7. Quản Trị Đặt Chỗ & Đặt Phòng Cho Khách Vãng Lai (CWB-27)

Hệ thống cung cấp năng lực quản trị tập trung toàn bộ đơn đặt phòng và hỗ trợ nhân viên/quản trị viên (`ADMIN`) tạo đơn trực tiếp tại quầy cho khách vãng lai mà không cần đăng ký tài khoản trước:

- **API Tra cứu & Danh sách Đặt phòng Quản trị (`GET /api/v1/admin/bookings`)**:
  - Yêu cầu xác thực JWT với vai trò `ADMIN`. Không có token trả về `401 UNAUTHORIZED`; vai trò `CUSTOMER` trả về `403 FORBIDDEN`.
  - Phân trang giới hạn (Bounded Pagination): `page` (mặc định 1), `limit` (mặc định 10, tối đa 100). Sắp xếp mặc định: `startTime desc, id desc`.
  - **Bộ lọc nghiệp vụ (kết hợp logic AND chặt chẽ)**:
    - `bookingCode` (tùy chọn, cập nhật CWB-100): Khớp một phần (`contains`), không phân biệt hoa thường, tự động loại bỏ khoảng trắng (`\s+`) và viết hoa; tối thiểu **4 ký tự** sau chuẩn hóa (`< 4` ký tự trả `400 VALIDATION_ERROR`) và escape wildcard SQL (`\`, `%`, `_`) qua `escapeMysqlLike`.
    - `date` (tùy chọn, tương thích ngược): Ngày bắt đầu sử dụng phòng (`YYYY-MM-DD`) theo múi giờ Việt Nam `Asia/Ho_Chi_Minh` (`+07:00`), tính trọn vẹn trong khoảng `[dayStart, dayEnd)`. Không được dùng chung với `from`/`to` (`400 VALIDATION_ERROR`).
    - `from` & `to` (tùy chọn, CWB-100): Khoảng ngày bắt đầu (`YYYY-MM-DD`, giờ VN `+07:00`, `[dayStart(from), dayEnd(to))`), bắt buộc truyền đủ cả cặp, `from <= to`, tối đa `92` ngày inclusive.
    - `roomId` (tùy chọn, CWB-100): UUID phòng làm việc.
    - `status` (tùy chọn): Enum trạng thái (`CONFIRMED`, `COMPLETED`, `CANCELLED`, `NO_SHOW`).
    - `paymentStatus` (tùy chọn, CWB-100): Enum thanh toán (`UNPAID`, `PAID`, `PARTIALLY_REFUNDED`, `REFUNDED`). Bảng `bookings` có composite index `bookings_payment_status_start_time_id_idx (payment_status, start_time, id)`.
    - `customer` (tùy chọn, CWB-79 / CWB-94, tối đa 191 ký tự, tự trim): chuỗi con không phân biệt hoa thường của email/họ tên/SĐT tài khoản **hoặc** tên/SĐT khách vãng lai (`guestName`, `guestPhone`); các ký tự `%`, `_`, `\` được escape để khớp literal thay vì làm wildcard `LIKE`.
    - `needsAttention` (tùy chọn, CWB-91, `'true' | 'false'`): khi `true`, lọc các đơn `CONFIRMED` đang bị gián đoạn (phòng không ở trạng thái `AVAILABLE` hoặc giao với bất kỳ `Closure` nào của phòng/toàn cơ sở).
    - `needsRefund` (tùy chọn, CWB-100, `'true' | 'false'`): khi `true`, lọc các đơn cần hoàn tiền (`status = CANCELLED` AND `paymentStatus IN (PAID, PARTIALLY_REFUNDED)`), ghép bằng `AND` với các filter khác.
    - Nghiêm cấm tham số truy vấn ngoài allowlist (`400 VALIDATION_ERROR`).
  - **Dữ liệu trả về (Data Projection)**:
    - Danh sách `items` kèm đối tượng `customer`, dùng chung cho phản hồi các thao tác quản trị booking:
      - `USER`: đúng các trường `kind`, `name`, `phone`, `email`, `id`; `id` là mã tài khoản khách hàng, không phải mã booking. `phone` có thể là `null`.
      - `GUEST`: chỉ có `kind`, `name`, `phone`; không có khóa `email` hoặc `id`. Không yêu cầu tài khoản/email và không liên kết User theo số điện thoại trùng nhau.
      - Kiểu dùng chung ở server/client giữ `email?: string | null`, `id?: string | null` để tương thích; dấu `?` cho phép phản hồi GUEST bỏ hai trường này.
      - Ví dụ USER: `{"kind":"USER","name":"Nguyễn An","phone":null,"email":"an@example.com","id":"customer-uuid"}`.
      - Ví dụ GUEST: `{"kind":"GUEST","name":"Trần Bình","phone":"0901234567"}`.
      - Chỉ ADMIN được nhận projection này. Không trả bản ghi User đầy đủ, `passwordHash`, token hoặc thông tin tài khoản nội bộ; CUSTOMER chỉ được xem/thao tác booking của chính mình qua API cá nhân.
    - Phòng: `room` (`id`, `name`).
    - Thời gian: `startTime`, `endTime`.
    - Tài chính & Trạng thái: `totalAmount`, `status`, `paymentStatus`, `paymentMethod`, `note`, cùng `roomUnavailable`, `roomUnavailableReason`, `roomUnavailableCause` (CWB-91).
- **API Đặt phòng Hộ Khách Có Tài Khoản (`POST /api/v1/admin/bookings`, CWB-99)**:
  - Yêu cầu xác thực JWT với vai trò `ADMIN`. Hỗ trợ `Idempotency-Key` phạm vi `admin:<adminId>` (băm kèm `customerId`).
  - Payload (`application/json`, `.strict()`): `customerId` (UUID), `roomId` (UUID), `startTime`, `endTime` (ISO 8601), `note` (tùy chọn $\le 500$ ký tự).
  - Khóa dòng theo thứ tự `users -> rooms -> bookings`, xác thực phía server: không tồn tại hoặc đã xóa mềm $\rightarrow$ `404 CUSTOMER_NOT_FOUND`, vai trò khác `CUSTOMER` $\rightarrow$ `400 INVALID_CUSTOMER_ROLE`, bị khóa $\rightarrow$ `403 ACCOUNT_LOCKED`, chưa xác thực email $\rightarrow$ `403 EMAIL_NOT_VERIFIED`.
  - Áp dụng đầy đủ policy thời gian, đóng cửa phòng/cơ sở, kiểm tra trùng lịch (`409 BOOKING_CONFLICT`), tính giá `Prisma.Decimal` và giới hạn `5` booking sắp tới (`409 ACTIVE_BOOKING_LIMIT`).
  - Gắn `userId = customerId` (`guestName/guestPhone = null`), ghi `AuditEvent` `BOOKING_CREATED_BY_ADMIN` (`actorRole = ADMIN`, lưu `customerId` trong `after`), xếp hàng `EmailOutbox` `BOOKING_CONFIRMATION` và trả projection `AdminBookingResponseDto` (`customer.kind = 'USER'`).
  - `GET /api/v1/admin/users` (CWB-79) trả thêm `emailVerified: boolean` để form tại `/admin/bookings` tìm và vô hiệu hóa tài khoản bị khóa hoặc chưa xác thực email.
- **API Đặt phòng Khách vãng lai (`POST /api/v1/admin/bookings/guest`)**:
  - Yêu cầu xác thực JWT với vai trò `ADMIN`.
  - Payload (`application/json`):
    - `guestName` (bắt buộc): Chuỗi ký tự từ 1 đến 191 ký tự (được trim khoảng trắng).
    - `guestPhone` (bắt buộc): Chuỗi ký tự số điện thoại từ 1 đến 191 ký tự (được trim khoảng trắng).
    - `roomId` (bắt buộc): UUID phòng làm việc.
    - `startTime`, `endTime` (bắt buộc): Khung giờ chuẩn ISO 8601, căn chỉnh slot 30 phút, thời lượng 1h - 8h, không trong quá khứ và cách hiện tại $\ge 30$ phút.
    - `note` (tùy chọn): Ghi chú $\le 500$ ký tự.
    - Chặn Mass Assignment bằng `.strict()`.
  - **Bảo toàn Bất biến Nghiệp vụ & Toàn vẹn Dữ liệu**:
    - **Không tạo User giả lập**: Bản ghi lưu trực tiếp `userId: null`, `guestName`, `guestPhone` trên bảng `bookings`.
    - **Tính tiền phía máy chủ**: Đọc `price_per_hour` từ database, tính theo thời lượng thực tế với Decimal `ROUND_HALF_UP` 2 chữ số thập phân.
    - **Mã đặt phòng**: Tạo mã duy nhất `CS-YYYYMMDD-XXXX` (giờ VN) với cơ chế retry tối đa 5 lần.
    - **Transaction & MySQL Row-Locking**: Sử dụng `prisma.$transaction` và khóa dòng `SELECT ... FOR UPDATE` đồng nhất với luồng khách hàng. Chống hoàn toàn tình trạng double-booking giữa khách vãng lai và khách hàng trực tuyến.
    - **Cách ly dữ liệu khách hàng**: Khách hàng thông thường (`CUSTOMER`) tuyệt đối không thể truy cập, xem hoặc thao tác trên đơn của khách vãng lai qua các API cá nhân.
- **Check-in / Hoàn tất / Không đến (CWB-39)**:
  - `PATCH /api/v1/admin/bookings/:id/check-in` yêu cầu `ADMIN`, UUID hợp lệ và body rỗng `{}` (hoặc không có body). Không nhận timestamp, trạng thái hay thông tin thanh toán từ client.
  - Chỉ check-in đơn `CONFIRMED` trong khoảng `startTime <= now < endTime`. Server lấy giờ sau khi khóa dòng booking; lưu `checkedInAt` đúng một lần, không đổi `paymentStatus`. Gọi lại đơn đã check-in ở trạng thái `CONFIRMED` hoặc `COMPLETED` trả `200` cùng timestamp; đơn không tồn tại trả `404`, sai thời gian/trạng thái trả `409 BOOKING_STATE_CONFLICT`.
  - DTO booking admin/customer có `checkedInAt` (ISO UTC hoặc `null`) và `attendanceTrackingEnabled` (boolean). Khách đã check-in vẫn giữ `CONFIRMED` cho đến khi ADMIN hoàn tất.
  - `PATCH /api/v1/admin/bookings/:id/complete` và `PATCH /api/v1/admin/bookings/:id/no-show` yêu cầu vai trò `ADMIN`, chỉ chuyển từ `CONFIRMED` khi `now >= endTime`. Không hỗ trợ trả phòng sớm; thanh toán vẫn là trạng thái riêng.
  - **Đổi giờ / Đổi phòng cho booking bởi Admin (`PATCH /api/v1/admin/bookings/:id`, CWB-98)**:
    - Yêu cầu `ADMIN` (thiếu token `401`, `CUSTOMER` trả `403`) và không nhận query parameter. Body strict: `{ startTime, endTime, roomId?, reason, note?, acknowledgePriceDelta? }`, trong đó `reason` bắt buộc (1–500 ký tự), `note` tùy chọn (≤ 500 ký tự hoặc `null`).
    - Áp dụng cho đơn `CONFIRMED`, chưa check-in (`checkedInAt = null`), chưa kết thúc (`now < oldEnd`), thanh toán `UNPAID` hoặc `PAID`, bao gồm cả đơn khách vãng lai (`GUEST`) và đơn của tài khoản khách hàng đang bị khóa (`lockedAt != null`).
    - Bỏ qua lead time 60 phút của giờ cũ và 30 phút `ADVANCE_NOTICE` của giờ mới (`skipAdvanceNotice: true`), nhưng vẫn yêu cầu `newStartTime > now`, căn mốc 30 phút, thời lượng 1–8 giờ, 07:00–22:00 cùng ngày VN và horizon tối đa `BOOKING_MAX_ADVANCE_DAYS`. Phải thay đổi phòng hoặc khung giờ (`400 NO_SCHEDULE_CHANGE` nếu giữ nguyên cả phòng và giờ).
    - Khóa dòng theo thứ tự `bookings -> rooms` bằng `SELECT ... FOR UPDATE`, kiểm tra phòng đích `AVAILABLE` (`409 ROOM_NOT_AVAILABLE`), không giao `Closure` (`409 ROOM_CLOSED`) và không overlap với booking `CONFIRMED` khác ngoại trừ chính đơn này (`409 BOOKING_CONFLICT`).
    - Giữ nguyên `bookingCode` và `paymentStatus`. Tính lại `totalAmount` (`Prisma.Decimal`) theo phòng đích; nếu đơn là `PAID` và tổng tiền mới khác tổng tiền cũ mà thiếu `acknowledgePriceDelta: true`, trả `409 PAID_BOOKING_PRICE_MISMATCH` kèm `details: { previousTotal, newTotal, difference }`. Khi gửi `acknowledgePriceDelta: true`, cập nhật `totalAmount` mới và ghi nhận chênh lệch vào `AuditEvent` (`BOOKING_RESCHEDULED`, `actorRole = ADMIN`, `reason`, `priceDelta`).
    - Với đơn có tài khoản (`userId != null`), đồng bộ `BOOKING_REMINDER` (đánh dấu `SKIPPED` `SHORT_NOTICE_RESCHEDULE` nếu giờ bắt đầu mới `<= BOOKING_REMINDER_HOURS`, ngược lại xóa bản ghi cũ) và xếp hàng `BOOKING_RESCHEDULED` trong cùng transaction (khách vãng lai không xếp hàng email).
  - Các endpoint thao tác booking của admin (`reschedule`, `payment`, `cancel`, `check-in`, `complete`, `no-show`) không nhận query parameter. `complete`/`no-show` chỉ nhận body rỗng `{}` (hoặc không có body). Mọi field hoặc query dư bị từ chối `400 VALIDATION_ERROR` trước khi chạm dữ liệu (CWB-53). Thiếu token vẫn trả `401`, `CUSTOMER` vẫn trả `403` trước bước validate.
  - Server đọc `end_time` bằng `SELECT ... FOR UPDATE` trong transaction và lấy thời gian đánh giá sau khi đã lấy khóa. Trước giờ kết thúc trả `409 BOOKING_STATE_CONFLICT`, không đổi trạng thái hay giải phóng phòng.
  - Gọi lại cùng trạng thái đích trả `200` với bản ghi hiện tại. Trạng thái kết thúc khác trả `409 BOOKING_STATE_CONFLICT`; không tìm thấy trả `404 BOOKING_NOT_FOUND`.
  - Tạo booking vẫn khóa phòng, kiểm tra overlap `existing.start < requested.end AND existing.end > requested.start` với `CONFIRMED`; yêu cầu đặt trùng trả `409 BOOKING_CONFLICT`.
  - Đơn bật theo dõi check-in phải có `checkedInAt` mới được hoàn tất. Không cho đánh dấu `NO_SHOW` đối với đơn đã check-in. Đơn lịch sử không bật theo dõi vẫn được ADMIN giải quyết thủ công sau `endTime`.
  - Customer detail/list, admin list, dashboard KPI/lịch và revenue dùng chung lazy evaluator: chỉ tự chuyển `CONFIRMED` có `attendanceTrackingEnabled = true`, `checkedInAt = null`, `endTime <= now` sang `NO_SHOW`, không phụ thuộc `PAID/UNPAID`. Evaluator xử lý theo batch, khóa và kiểm tra lại dòng booking; chạy lặp không đổi lịch sử. Detail chỉ đánh giá booking thuộc người gọi.
  - **Phạm vi theo cửa sổ đọc (CWB-57):** các báo cáo có kỳ chỉ đánh giá booking **giao** với khoảng thời gian chúng trả về (`startTime < cuối kỳ` và `endTime > đầu kỳ`, kèm `roomId` nếu lọc), không quét cả bảng. Cụ thể: revenue theo kỳ đã áp dụng, KPI theo kỳ ngày/tuần và ngày hôm nay, lịch phòng theo ngày được chọn, CSV theo kỳ xuất. Danh sách admin (`GET /api/v1/admin/bookings`) giới hạn lazy no-show theo `date`, `from`–`to` và/hoặc `roomId` khi có bộ lọc (chỉ đánh giá toàn cục khi không lọc kỳ/phòng); lịch sử customer vẫn đánh giá không giới hạn kỳ vì hiển thị mọi ngày. Booking ngoài cửa sổ giữ trạng thái đã lưu cho tới khi một lần đọc bao phủ nó đánh giá.
- **Giao diện Quản trị Đặt phòng Phía Client (`/admin/bookings`)**:
  - Tích hợp điều hướng từ menu Quản trị (`/admin`).
  - Thanh tìm kiếm và bộ lọc nhanh (CWB-100): Ô nhập mã đơn (khớp một phần tối thiểu 4 ký tự), khách hàng, dropdown Phòng (tải qua `adminRoomApi.getAdminRooms` gồm cả phòng bảo trì/ngừng kinh doanh), dropdown trạng thái đặt phòng, dropdown trạng thái thanh toán, cặp chọn khoảng ngày `Từ ngày`/`Đến ngày` (giờ Việt Nam UTC+7, tối đa 92 ngày; tự quy đổi URL `?date=X` cũ sang `?from=X&to=X`), checkbox `Chỉ hiện đơn cần xử lý` & `Chỉ hiện đơn cần hoàn tiền`, nút Tìm kiếm, Xóa bộ lọc và Làm mới dữ liệu. Đồng bộ trạng thái URL search params và cập nhật `RevenueSummary` theo `from`/`to` + `roomId`.
  - Bảng danh sách trực quan:
    - Huy hiệu nhận diện loại khách hàng: Tag tông slate cho **Khách vãng lai (Guest)** kèm SĐT; Tag trung tính cho **Tài khoản (User)**.
    - Trạng thái đơn dùng `StatusBadge` theo tông trạng thái của hệ thiết kế (`CONFIRMED` xanh dương, `COMPLETED` xanh lá, `CANCELLED` đỏ, `NO_SHOW` cam đất), luôn kèm nhãn chữ.
    - Phân trang đầy đủ kèm trạng thái trống/rỗng thân thiện.
    - Hiện “Check-in” trong giờ đặt phòng khi chưa ghi nhận khách đến; hiển thị thời gian check-in theo giờ Việt Nam, hoặc “Chưa check-in” / “Chưa có dữ liệu check-in” cho dữ liệu lịch sử. Sau `endTime`, hiện “Hoàn tất” khi đã check-in hoặc thuộc dữ liệu lịch sử; “Không đến” chỉ khi chưa check-in. Cập nhật tại cả `startTime`, `endTime` và khi focus; server quyết định điều kiện thời gian.
    - Lỗi thao tác hiển thị riêng, không thay thế bảng danh sách. Khi complete/no-show trả `409`, giữ bảng trong lúc tải lại dữ liệu và không báo thành công.
    - Hoàn tất / Không đến phải xác nhận qua `alertdialog` có tên (CWB-55). Trong lúc request đang chạy, nút của booking đó và nút xác nhận bị khóa, Escape không đóng dialog, bấm lặp chỉ gửi một request. Dialog đóng khi có kết quả; lỗi hiển thị trên trang và có thể thử lại. Server vẫn là nơi quyết định trạng thái hợp lệ.
    - Dialog thanh toán, đổi lịch (CWB-98), hủy đơn và xác nhận lifecycle giữ focus trong dialog (Tab trap) và trả focus về nút đã mở dialog khi đóng. Nút "Đổi lịch" hiển thị cho đơn `CONFIRMED` chưa check-in và chưa kết thúc, dùng lại `RescheduleBookingDialog` + `TimeGrid` (cho phép chọn mọi slot tương lai chưa quá giờ), bắt buộc lý do và yêu cầu xác nhận chênh lệch thanh toán tại quầy nếu đơn `PAID` thay đổi tổng tiền.
  - **Form Đặt phòng Hộ (`AdminGuestBookingForm`, cập nhật CWB-99)**:
    - Mặc định mở ở chế độ **"Khách vãng lai"** (nhập họ tên và số điện thoại); cho phép chuyển sang **"Khách có tài khoản"** (tìm kiếm khách `role=CUSTOMER` theo CWB-79, vô hiệu hóa tài khoản bị khóa/chưa xác thực email kèm badge lý do + cảnh báo số đơn sắp tới) mà vẫn giữ nguyên phòng, ngày/giờ và ghi chú đang chọn.
    - Danh sách chọn phòng làm việc kèm trạng thái và giá. Chặn chọn phòng đang bảo trì (`MAINTENANCE`).
    - Danh sách phòng phân trang chỉ nhận response mới nhất của phiên hiện tại (`AbortController` + kiểm tra phiên). Phòng đã chọn được giữ khi chuyển sang trang không chứa nó và được cập nhật khi trang mới có dữ liệu mới hơn. Đổi tài khoản sẽ xóa danh sách và tải lại từ trang 1 (CWB-54).
    - Lưới TimeGrid 48 slot trực quan (giờ Việt Nam) hiển thị chính xác slot trống/bận.
    - Tự động hiển thị thời lượng và tổng tiền tạm tính.
    - Preflight availability refresh chống TOCTOU và xung đột đặt phòng đồng thời.
    - Thẻ tóm tắt `BookingSummary` thông báo thành công sau khi đặt phòng xong (hiển thị email + thông báo xếp hàng gửi mail xác nhận cho khách có tài khoản, an toàn khi `phone === null`).

#### Kiểm thử Quản trị đặt phòng & Khách vãng lai (CWB-27)

```bash
# Unit & API tests (Mocked DB, RBAC 401/403, validation 400, mã hóa đơn, slot time)
npm run test --workspace=apps/server -- src/__tests__/admin-booking.test.ts

# Integration tests (MySQL thật, tra cứu mã đơn một phần >= 4 ký tự + escape wildcard, lọc roomId/paymentStatus/from-to/needsRefund, locking concurrency vãng lai vs online)
npm run test:integration --workspace=apps/server -- src/__tests__/admin-booking.integration.test.ts

# Lifecycle: endTime ± 1ms, chờ khóa, complete/no-show cạnh tranh với customer/guest create
npm run test:integration --workspace=apps/server -- src/__tests__/booking-lifecycle.integration.test.ts

# Check-in: PAID/UNPAID, start/end ± 1ms, dữ liệu cũ, idempotency và khóa MySQL
npm run test --workspace=apps/server -- src/__tests__/booking-check-in.test.ts
npm run test:integration --workspace=apps/server -- src/__tests__/booking-check-in.integration.test.ts

# Frontend tests (Giao diện bảng admin bookings, form đặt phòng khách vãng lai, route guard)
npm run test --workspace=apps/client -- src/__tests__/AdminBookingsPage.test.tsx src/__tests__/AdminGuestBookingForm.test.tsx src/__tests__/AdminPage.test.tsx src/__tests__/RouteGuard.test.tsx
```

### 8. Nhật Ký Thao Tác Quản Trị (Audit Log, CWB-67)

- **Ghi nhận**: bảng `audit_events` (append-only, không FK để sự kiện vẫn còn khi bản ghi gốc bị xóa). Mỗi sự kiện được ghi **trong cùng transaction** với thay đổi nghiệp vụ: rollback thì không có sự kiện.
- **Các thao tác được ghi**: `BOOKING_GUEST_CREATED`, `BOOKING_CREATED_BY_ADMIN`, `BOOKING_PAYMENT_CONFIRMED`, `BOOKING_PAYMENT_CONFIRMED_ONLINE`, `BOOKING_PAYMENT_LATE_WEBHOOK_ON_CANCELLED`, `BOOKING_PAYMENT_DUPLICATE_CHANNEL`, `BOOKING_PAYMENT_AMOUNT_MISMATCH`, `BOOKING_CANCELLED_BY_ADMIN`, `BOOKING_CHECKED_IN`, `BOOKING_COMPLETED`, `BOOKING_MARKED_NO_SHOW`, `BOOKING_RESCHEDULED`, `BOOKING_REFUNDED`, `BOOKING_SERIES_CREATED_BY_ADMIN`, `BOOKING_SERIES_GUEST_CREATED`, `BOOKING_SERIES_CANCELLED_BY_ADMIN`, `BOOKING_SERIES_RESCHEDULED` (`entityType = BOOKING_SERIES`), `ROOM_STATUS_CHANGED` (chỉ khi trạng thái phòng thực sự đổi, bao gồm lưu trữ/khôi phục), `USER_LOCKED`, `USER_UNLOCKED` (CWB-79, `entityType = USER`, `after` chứa trạng thái mới và lý do), `CLOSURE_CREATED`, `CLOSURE_UPDATED`, `CLOSURE_DELETED` (CWB-86, `entityType = CLOSURE`, lưu `roomId`, `startTime`, `endTime`, `reason` và `acknowledgeConflictingBookings`).
- **Người thực hiện** lấy từ JWT đã xác thực (`sub`, `role`), không bao giờ lấy từ body.
- **Không ghi trùng**: retry idempotent (đã PAID, đã CANCELLED, đã check-in, replay `Idempotency-Key`), cập nhật không làm thay đổi trường nào và request bị từ chối (`400/401/403/404/409`) không tạo sự kiện. Các xác nhận thanh toán đồng thời chỉ tạo 1 sự kiện nhờ khóa dòng.
- **Dữ liệu**: `before`/`after` chỉ chứa trường trạng thái (mã đơn, status, paymentStatus, paymentMethod, checkedInAt, cancellationReason; với đổi lịch `BOOKING_RESCHEDULED` (`CUSTOMER`) là `bookingCode`, `roomId`, `startTime`, `endTime`, `totalAmount`; với phòng là status; với khung đóng cửa là roomId, startTime, endTime, reason). Sự kiện tạo đơn khách vãng lai **không** lưu tên/SĐT khách.
- **Thứ tự**: cột `sequence` (AUTO_INCREMENT) quyết định thứ tự đọc, tránh trùng mili-giây của `created_at`.
- **Đọc**: `GET /api/v1/admin/audit-events?page=&limit=&entityType=&entityId=&action=` (chỉ ADMIN; thiếu token `401`, CUSTOMER `403`). `limit` 1–100 (mặc định 20), `entityType` ∈ `BOOKING|BOOKING_SERIES|ROOM|USER|CLOSURE`, `action` thuộc danh sách trên, trường lạ → `400`. Trả `{ items, pagination }`, mới nhất trước.
- **Lưu trữ (retention)**: chưa có job tự xóa. Đề xuất vận hành định kỳ xóa sự kiện cũ hơn khoảng thời gian chính sách quy định (ví dụ 12 tháng) bằng `DELETE FROM audit_events WHERE created_at < ?` (có index `created_at`).

```bash
npm run test:integration --workspace=apps/server -- src/__tests__/audit-log.integration.test.ts
npm run test --workspace=apps/client -- src/__tests__/AdminAuditPage.test.tsx
```

### 9. Hàng Đợi Email Bền Vững (Email Outbox, CWB-68)

- **Ghi hàng đợi**: tạo booking của CUSTOMER, admin đặt hộ tài khoản đã đăng ký (`POST /api/v1/admin/bookings`), đổi lịch, khách tự hủy và admin hủy booking của tài khoản đã đăng ký ghi một dòng `email_outbox` **trong cùng transaction** với thay đổi booking. Rollback booking thì không có email; email lỗi không bao giờ hoàn tác booking/hủy/đổi lịch booking. Booking khách vãng lai không có email nên không ghi hàng đợi.
- **Không gửi lặp theo sự kiện**: khóa duy nhất `(kind, booking_id, event_key)` (mặc định `event_key = ''`, riêng cảnh báo gián đoạn CWB-91 dùng `closure:<closureId>` hoặc `room_status:<STATUS>:<effectiveAt>`) nên mỗi sự kiện chỉ tạo tối đa 1 hàng đợi cho mỗi booking; hủy lặp lại (khách/admin) hoặc retry `Idempotency-Key` không tạo email mới.
- **Không lưu dữ liệu nhạy cảm**: hàng đợi chỉ lưu loại email, `booking_id` và `event_key`; người nhận và nội dung được dựng từ booking lúc gửi. Email đặt lại mật khẩu vẫn gửi trực tiếp, token không bao giờ vào hàng đợi. Log chỉ ghi mã booking và mã lỗi an toàn.
- **Worker**: chạy trong backend (`server.ts`), quét mỗi 15 giây và ngay sau mỗi booking/hủy/đổi lịch/đóng cửa/bảo trì. Mỗi lượt lấy tối đa 5 email đến hạn bằng `SELECT ... FOR UPDATE SKIP LOCKED` rồi đẩy hạn thử tiếp (lease 2 phút, đủ cho ước lượng thời gian gửi cả lô) trước khi gửi, nên nhiều worker/instance không lấy trùng một email. Kết quả gửi chỉ được ghi khi dòng vẫn thuộc đúng lượt claim (`attempts` và hạn lease khớp), nên đổi lịch lần 2 hoặc worker khác nhận lại sau khi hết lease trong lúc đang gửi sẽ không bị ghi đè hay nuốt mất email mới (nếu lô gửi vượt quá lease thì chỉ có thể gửi lặp theo cam kết at-least-once, không mất hay ghi đè trạng thái).
- **Retry có giới hạn**: lỗi SMTP → thử lại sau 30s, 60s, 120s, ... (tối đa 1 giờ), quá 5 lần → `FAILED`. Worker chết giữa chừng thì email được lấy lại khi hết lease.
- **Trạng thái**: `QUEUED` (chờ gửi/đang chờ thử lại), `SENT`, `FAILED`, `SKIPPED` (`last_error`: `SMTP_DISABLED` khi chưa cấu hình SMTP, `NO_RECIPIENT`, `BOOKING_CANCELLED`, `BOOKING_NOT_ACTIVE`, `REMINDER_EXPIRED`, `SHORT_NOTICE_RESCHEDULE`, `ROOM_UNAVAILABLE`, `BOOKING_NOT_AFFECTED`, `BOOKING_NOT_PAID`, `ALREADY_VERIFIED`, `ACCOUNT_DELETED`, `ACCOUNT_LOCKED`).
- **Cam kết giao nhận**: at-least-once, **không** exactly-once. Nếu SMTP đã nhận thư nhưng tiến trình dừng trước khi ghi `SENT`, email có thể được gửi lại sau khi hết lease.
- **API ADMIN** (thiếu token `401`, CUSTOMER `403`):
  - `GET /api/v1/admin/email-outbox?page=&limit=&kind=&status=&bookingId=`: `limit` 1–100 (mặc định 20), `kind` thuộc `EmailOutboxKind`, `status` thuộc 4 trạng thái trên, `bookingId` là UUID, trường lạ → `400`. Không trả địa chỉ người nhận.
  - `POST /api/v1/admin/email-outbox/:id/retry`: chỉ email `FAILED`/`SKIPPED` (trừ nhắc lịch `SKIPPED` với `last_error = SHORT_NOTICE_RESCHEDULE`) → về `QUEUED` với lượt thử mới; trạng thái khác hoặc `SHORT_NOTICE_RESCHEDULE` → `409 EMAIL_NOT_RETRYABLE`; không tồn tại → `404 EMAIL_NOT_FOUND`.
- **Giao diện**: `/admin/emails` ("Email thông báo") lọc theo loại email (`kind`) và trạng thái (`status`), phân trang, nút "Gửi lại" (ẩn với nhắc lịch bị bỏ qua do `SHORT_NOTICE_RESCHEDULE`).
- **Email biên nhận thanh toán (CWB-89)**: loại `PAYMENT_RECEIPT`. `PATCH /admin/bookings/:id/payment` (lần đầu chuyển `UNPAID → PAID`) ghi `paid_at = now` và xếp hàng biên nhận trong cùng transaction, chỉ cho booking của tài khoản đã đăng ký (khách vãng lai không có email); gọi lại khi đã `PAID` là idempotent (không đổi `paid_at`, không thêm email nhờ khóa duy nhất `(kind, booking_id, event_key)`). Nội dung: mã đơn, phòng, thời gian, số tiền, phương thức (`Tiền mặt`/`Chuyển khoản / QR`), thời điểm thanh toán; mọi giá trị được escape HTML. Mỗi lần gửi đều kiểm tra lại: booking không còn `PAID` → `SKIPPED` `BOOKING_NOT_PAID`. Lỗi SMTP chỉ retry dòng outbox, không đổi trạng thái thanh toán. Booking đã `PAID` trước CWB-89 có `paid_at = NULL`.
- **Email nhắc lịch (CWB-80, cập nhật CWB-91, CWB-113)**: loại `BOOKING_REMINDER`. Mỗi lượt worker (15 giây) trước khi gửi sẽ quét booking `CONFIRMED` của tài khoản đã đăng ký có giờ bắt đầu trong `(now, now + BOOKING_REMINDER_HOURS]` (env 1–48, mặc định **2** giờ) trong transaction với khóa `FOR UPDATE OF b SKIP LOCKED`, lọc điều kiện đặt trước `created_at <= start_time - BOOKING_REMINDER_HOURS` và `NOT EXISTS (BOOKING_REMINDER)` trực tiếp trong SQL trước `LIMIT 200` (tránh nghẽn hàng đợi khi có >200 đơn đặt sát giờ và tránh race với đổi lịch ra xa đồng thời; không lọc theo `updated_at` để các cập nhật ghi chú/thanh toán trong cửa sổ nhắc không làm mất nhắc lịch), rồi ghi hàng đợi bằng `createMany skipDuplicates` trên khóa duy nhất `(kind, booking_id, event_key)`. Booking tạo hoặc đổi lịch khi giờ bắt đầu mới đã ở trong cửa sổ nhắc (`<= BOOKING_REMINDER_HOURS`) không được nhắc vì email xác nhận/đổi lịch vừa gửi. Booking khách vãng lai không có email nên không được nhắc. Trước khi giao từng email trong lô, worker xác nhận lại claim còn khớp `(status = QUEUED, attempts, nextAttemptAt)` để không gửi nhắc lịch cũ nếu đơn vừa đổi lịch giữa lô. Mỗi lần gửi (kể cả gửi lại thủ công) đều kiểm tra lại: booking đã hủy → `SKIPPED` `BOOKING_CANCELLED`; trạng thái khác `CONFIRMED` → `SKIPPED` `BOOKING_NOT_ACTIVE`; đã qua giờ bắt đầu → `SKIPPED` `REMINDER_EXPIRED`; phòng không khả dụng hoặc giao `Closure` → `SKIPPED` `ROOM_UNAVAILABLE` (đánh giá trước `SMTP_DISABLED`). Nội dung gồm mã đơn, phòng, giờ theo `Asia/Ho_Chi_Minh`, hướng dẫn check-in và thanh toán tại quầy; mọi dữ liệu người dùng được escape HTML. Lỗi SMTP chỉ ảnh hưởng dòng outbox (retry/`FAILED`), không đổi trạng thái booking.
- **Email cảnh báo phòng không khả dụng (CWB-91)**: loại `BOOKING_ROOM_UNAVAILABLE`. Khi Admin tạo/sửa `Closure` kèm `acknowledgeConflictingBookings: true` hoặc chuyển phòng sang `MAINTENANCE`/`ARCHIVED` kèm `acknowledgeFutureBookings: true`, server xếp hàng `BOOKING_ROOM_UNAVAILABLE` trong cùng transaction cho các booking `CONFIRMED` bị ảnh hưởng của tài khoản đã đăng ký (`userId != null`) với `eventKey` theo đợt sự kiện (`closure:<id>` hoặc `room_status:<STATUS>:<effectiveAt>`). Khi gửi, nếu phòng đã trở lại `AVAILABLE` và không còn giao khung đóng cửa nào → `SKIPPED` `BOOKING_NOT_AFFECTED`. Nội dung nêu lý do gián đoạn và hướng dẫn đổi lịch/phòng (nếu `UNPAID`) hoặc liên hệ quầy lễ tân (nếu `PAID`).
- **Email xác nhận đổi lịch (CWB-81, cập nhật CWB-98, CWB-110, CWB-113, CWB-120)**: loại `BOOKING_RESCHEDULED`. Khi `PATCH /api/v1/bookings/:id` hoặc `PATCH /api/v1/admin/bookings/:id` thay đổi phòng hoặc khung giờ, transaction đồng bộ `BOOKING_REMINDER` của đơn (nếu giờ bắt đầu mới nằm trong cửa sổ nhắc `<= BOOKING_REMINDER_HOURS` thì `upsert` `BOOKING_REMINDER` ở trạng thái `SKIPPED` với `last_error = SHORT_NOTICE_RESCHEDULE` để tránh gửi kép kèm email đổi lịch; nếu xa hơn cửa sổ nhắc thì xóa bản ghi `BOOKING_REMINDER` cũ để nhận nhắc lịch mới) và `upsert` `BOOKING_RESCHEDULED` (`eventKey = ''`, reset `status = QUEUED`, `attempts = 0`, `lastError = null`, `sentAt = null`) để mỗi lần đổi lịch gửi lại email mới; no-op hoặc chỉ đổi `note` ở luồng customer không chạm reminder và không xếp hàng lại. Khi giao thư cho lần đổi lịch bởi `ADMIN`, worker đọc `AuditEvent` `BOOKING_RESCHEDULED` mới nhất để đính kèm lý do đổi lịch vào email. Khi gửi, nếu không có email (`NO_RECIPIENT`), tài khoản đã xóa (`ACCOUNT_DELETED`), đơn đã hủy (`BOOKING_CANCELLED`) hoặc chưa bật SMTP (`SMTP_DISABLED`) thì chuyển `SKIPPED`.
- **Đính kèm lịch `.ics` trong email giao dịch (CWB-105)**: `NotificationService` đính kèm `icalEvent` (RFC 5545/5546, múi giờ `Asia/Ho_Chi_Minh`, `UID:booking-<bookingId>@co-space.local`, kèm `ORGANIZER`/`ATTENDEE;RSVP=FALSE`) cho 3 loại email: `BOOKING_CONFIRMATION` (`METHOD:REQUEST`, `SEQUENCE = số lần BOOKING_RESCHEDULED` — `0` với đơn mới, tăng tương ứng nếu gửi bù/retry sau khi đổi lịch), `BOOKING_RESCHEDULED` (`METHOD:REQUEST`, `SEQUENCE = max(1, số lần BOOKING_RESCHEDULED)`), và `BOOKING_CANCELLATION` (`METHOD:CANCEL`, `SEQUENCE = số lần BOOKING_RESCHEDULED + 1`, `STATUS:CANCELLED`). Không đính kèm `.ics` cho nhắc lịch, biên nhận hay cảnh báo phòng gián đoạn. Nếu bước sinh `.ics` gặp lỗi, hệ thống log an toàn và vẫn gửi email HTML/text bình thường (không làm hỏng email hay trạng thái booking).

```bash
npm run test:integration --workspace=apps/server -- src/__tests__/email-outbox.integration.test.ts
npm run test --workspace=apps/client -- src/__tests__/AdminEmailsPage.test.tsx
```

### 10. Quản Lý Khách Hàng (CWB-79, cập nhật CWB-112)

- **Dữ liệu**: `users.locked_at` (`NULL` = đang hoạt động) và `users.lock_reason` (tối đa 500 ký tự), migration `20261106100000_cwb79_user_lock` chỉ thêm cột nullable nên tài khoản hiện có vẫn hoạt động. Các tài khoản đã xóa/ẩn danh (`deleted_at IS NOT NULL`) được loại trừ khỏi danh sách và thao tác khóa/mở khóa.
- **API ADMIN** (thiếu token `401`, CUSTOMER `403`):
  - `GET /api/v1/admin/users?page=&limit=&q=&role=&status=`: chỉ truy vấn các tài khoản chưa xóa (`deleted_at IS NULL`), `limit` 1–100 (mặc định 20), `q` tìm chuỗi con (không phân biệt hoa thường; escape literal `%`, `_`, `\` theo CWB-94) trong email/họ tên/SĐT, `role` ∈ `CUSTOMER|ADMIN`, `status` ∈ `ACTIVE|LOCKED`, trường lạ → `400`. Mỗi tài khoản gồm `id, email, fullName, phoneNumber, role, status, emailVerified, lockedAt, lockReason, createdAt` và `bookingCount` (mọi trạng thái), `noShowCount` (đánh giá lazy no-show theo tập `userIds` trên trang trước khi đếm booking `NO_SHOW`), `upcomingBookingCount` (số slot sắp tới đang giữ theo CWB-78/CWB-107: đơn lẻ `CONFIRMED` bắt đầu ≥ hiện tại + số chuỗi `CONFIRMED` có ≥ 1 buổi bắt đầu ≥ hiện tại), `lastBookingAt` (thời điểm tạo booking gần nhất). Không bao giờ trả `passwordHash` hay `tokenVersion`. Sắp xếp mới tạo trước.
  - `PATCH /api/v1/admin/users/:id/status` với body `{ status: "LOCKED" | "ACTIVE", reason }` (`reason` bắt buộc, trim, 1–500 ký tự). Chỉ áp dụng cho tài khoản `CUSTOMER` chưa xóa: khóa/mở khóa chính mình hoặc ADMIN khác → `403 ADMIN_ACCOUNT_PROTECTED`; không tồn tại hoặc đã xóa (`deleted_at IS NOT NULL`) → `404 USER_NOT_FOUND` (không ghi audit event); đã ở trạng thái yêu cầu → `409 USER_STATUS_UNCHANGED`. Thao tác khóa dòng `users` (`FOR UPDATE`), ghi audit event trong cùng transaction và trả `{ user, affectedBookings }` (với `noShowCount` đã đánh giá lazy no-show).
- **Hiệu lực khi khóa**: tăng `token_version` nên mọi JWT đã cấp bị từ chối ngay (`401`, CWB-77); kiểm tra phiên cũng từ chối tài khoản đang khóa; đăng nhập trả `403 ACCOUNT_LOCKED`. Các transaction tạo booking, đổi lịch booking, cập nhật hồ sơ/đổi mật khẩu (`/me`) và xóa tài khoản đều kiểm tra lại dưới khóa dòng `users` (`FOR UPDATE`) và trả `403 ACCOUNT_LOCKED` (riêng `GET /me` và `POST /me/logout-all` từ chối với `401` và không tăng `token_version`), nên request đã qua xác thực ngay trước lúc khóa cũng không thực hiện được.
- **Booking tương lai không tự hủy**: `affectedBookings` liệt kê các booking `CONFIRMED` sắp tới (mã, phòng, giờ) để admin liên hệ khách hoặc hủy thủ công qua luồng hủy của admin. Mở khóa không khôi phục token cũ; khách đăng nhập lại.
- **Giao diện**: `/admin/users` ("Khách hàng") tìm kiếm, lọc vai trò/trạng thái, phân trang, có trạng thái loading/empty/error; hộp thoại khóa/mở khóa bắt buộc lý do, cảnh báo số booking sắp tới và hiển thị danh sách booking bị ảnh hưởng sau khi khóa. Trang quản lý đặt phòng có thêm ô lọc "Khách hàng".

```bash
npm run test:integration --workspace=apps/server -- src/__tests__/admin-users.integration.test.ts
npm run test --workspace=apps/client -- src/__tests__/AdminUsersPage.test.tsx
```

### 11. Quản Lý Ngày Nghỉ Lễ & Khung Đóng Cửa (Closures, CWB-86)

- **Dữ liệu**: bảng `closures` (`id`, `room_id` nullable FK tới `rooms`, `start_time`, `end_time`, `reason` tối đa 500 ký tự, `created_by` FK tới `users`, `created_at`, `updated_at`), có index `(room_id, start_time, end_time)` và `(start_time, end_time)`. `room_id = NULL` biểu thị đóng cửa **toàn bộ cơ sở**.
- **API ADMIN** (`/api/v1/admin/closures`, yêu cầu `ADMIN`; thiếu token → `401`, `CUSTOMER` → `403`):
  - `GET /api/v1/admin/closures?page=&limit=&roomId=&from=&to=&upcoming=`: phân trang có giới hạn (`page >= 1`, `limit` 1–100, kiểm tra tràn offset MySQL `INT`), `roomId` là UUID phòng (lọc các khung đóng cửa của phòng đó **kèm** các khung đóng cửa toàn cơ sở `roomId = null`), `from`/`to` là chuỗi ISO 8601 (`from < to`), `upcoming=true|false` lọc các khung có `endTime >= now` (kết hợp an toàn với `from` theo mốc lớn hơn).
  - `GET /api/v1/admin/closures/:id`: lấy chi tiết khung đóng cửa theo UUID; không tồn tại → `404 CLOSURE_NOT_FOUND`.
  - `POST /api/v1/admin/closures`: body `{ roomId?: string | null, startTime, endTime, reason, acknowledgeConflictingBookings?: boolean }`. Kiểm tra `endTime > startTime`, cả hai mốc đúng slot 30 phút (`isSlotAligned`, giây/ms = `0`; từ chối `400 VALIDATION_ERROR` kèm `details` theo trường, không tự làm tròn), `endTime > now` sau khi khóa hàng phòng (`endTime <= now` → `400 CLOSURE_ENDED` kèm `details` cho `endTime`; cho phép khung đang diễn ra `startTime <= now < endTime`), `reason` 1–500 ký tự (sau trim), phòng tồn tại và chưa bị `ARCHIVED`.
  - `PATCH /api/v1/admin/closures/:id`: cập nhật một phần (`roomId`, `startTime`, `endTime`, `reason`, `acknowledgeConflictingBookings`); từ chối body rỗng `{}` với `400 VALIDATION_ERROR`. Khóa dòng `closures` (`SELECT ... FOR UPDATE`) trước; nếu dữ liệu thực tế không đổi thì không ghi audit event thừa. Nếu chỉ cập nhật `reason` (không đổi lịch hay `roomId`), cho phép sửa cả khung lịch sử đã kết thúc hoặc dữ liệu cũ lệch phút/trên phòng `ARCHIVED` và giữ nguyên `startTime`/`endTime` gốc. Nếu đổi lịch hoặc đổi `roomId`, khóa các dòng `rooms` liên quan rồi kiểm tra `targetEndTime > targetStartTime`, cả hai biên hiệu lực đúng mốc 30 phút (`400 VALIDATION_ERROR`), và `targetEndTime > now` (`400 CLOSURE_ENDED` trước kiểm tra xung đột).
  - `DELETE /api/v1/admin/closures/:id`: khóa dòng `closures` bằng `SELECT ... FOR UPDATE`, xóa khung đóng cửa (`deleteMany`) và ghi `AuditEvent` `CLOSURE_DELETED` trong cùng transaction; nếu khung đóng cửa không tồn tại hoặc bị xóa đồng thời thì trả `404 CLOSURE_NOT_FOUND`.
- **Cảnh báo xung đột & Bảo toàn booking**:
  - Khi tạo/sửa `Closure`, hệ thống khóa dòng phòng mục tiêu (hoặc tất cả phòng chưa lưu trữ theo thứ tự `PRIMARY` bằng `FORCE INDEX (PRIMARY) ... ORDER BY id ASC FOR UPDATE` nếu `roomId = null` để bảo toàn thứ tự khóa `PRIMARY -> secondary`, tránh deadlock `1213` với luồng cập nhật phòng) rồi kiểm tra các booking `CONFIRMED` giao với `[startTime, endTime)`.
  - Nếu có booking trùng và `acknowledgeConflictingBookings !== true`, trả về `409 CLOSURE_HAS_CONFLICTING_BOOKINGS` kèm `{ conflictingBookingCount, bookings }`.
  - Khi `acknowledgeConflictingBookings === true`, lưu `Closure` thành công, giữ nguyên trạng thái `CONFIRMED` của các booking hiện có và ghi nhận cờ xác nhận vào `AuditEvent` (`CLOSURE_CREATED` / `CLOSURE_UPDATED`).
- **Giao diện**:
  - `/admin/closures`: bảng danh sách khung đóng cửa, lọc theo phòng và khung sắp tới, modal tạo/sửa (hỗ trợ cả phòng đã lưu trữ khi sửa, input giờ VN bước 30 phút `step=1800` neo từ `:00`, kiểm tra `isSlotAligned` và `endTime > now` khi tạo hoặc khi đổi lịch/phạm vi, hiển thị lỗi theo từng `Field` qua ARIA, gửi `PATCH` tối thiểu chỉ gồm trường thay đổi, cho phép sửa riêng `reason` cho khung lịch sử), hộp thoại cảnh báo danh sách booking trùng khi nhận `409 CLOSURE_HAS_CONFLICTING_BOOKINGS`, và hộp thoại xác nhận xóa.
  - `TimeGrid` (đặt phòng khách hàng, đặt phòng khách vãng lai, hộp thoại dời lịch) và `RoomOverviewGrid` trên Dashboard hiển thị rõ các slot `CLOSED` kèm lý do đóng cửa.

```bash
npm run test --workspace=apps/server -- src/__tests__/admin-closure.validator.test.ts
npm run test:integration --workspace=apps/server -- src/__tests__/closure.integration.test.ts
npm run test --workspace=apps/client -- src/__tests__/AdminClosuresPage.test.tsx src/__tests__/bookingTime.test.ts
```

---

## 📁 Cấu Trúc Thư Mục Backend (Clean Architecture)

```text
apps/server/src/
├── config/          # Cấu hình môi trường, hằng số hệ thống
├── controllers/     # HTTP Request Handlers (Nhận request và phản hồi)
├── middlewares/     # JWT Authentication, RBAC, Validate input, Error handling
├── repositories/    # Data Access Layer (Prisma ORM query & khóa dòng)
├── routes/          # Định tuyến API (/api/v1/...)
├── scripts/         # Script tiện ích nội bộ phía server
├── services/        # Business Logic & Use Cases (Quy tắc đặt phòng, tính tiền, overlap)
├── types/           # Kiểu TypeScript nội bộ & hợp đồng DTO
├── utils/           # Response formatters, logger, helper functions
├── validators/      # Zod schemas kiểm tra đầu vào query/params/body
└── __tests__/       # Unit & MySQL integration tests
```
