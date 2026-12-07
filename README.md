# Co-Space Working

Ứng dụng tìm kiếm và đặt phòng làm việc, hỗ trợ quản lý phòng, thanh toán, check-in và báo cáo doanh thu.

- **Khách hàng:** tìm phòng, xem lịch trống, đặt phòng, xem lịch sử và hủy đặt chỗ.
- **Quản trị viên:** quản lý phòng/ảnh, đặt phòng cho khách vãng lai, xác nhận thanh toán và theo dõi doanh thu.
- **Công nghệ:** React + TypeScript + Vite; Node.js + Express; MySQL 8 + Prisma; JWT, Cloudinary và Nodemailer.

## Chạy tại máy

Yêu cầu Node.js **24.22.1**, npm **11.11.0** và MySQL 8. `.nvmrc` là phiên bản Node chuẩn cho local và CI. Root package khai báo engines Node `>=24.22.1 <25` và npm `11.11.0`; `.npmrc` bật `engine-strict` để từ chối toolchain không tương thích. Chạy các lệnh tại thư mục gốc.

Với nvm trên macOS/Linux:

```bash
nvm install
nvm use
npm install --global npm@11.11.0
```

Với nvm-windows (chỉ định phiên bản vì không tự đọc `.nvmrc`):

```powershell
nvm install 24.22.1
nvm use 24.22.1
npm install --global npm@11.11.0
```

Cài dependencies theo lockfile đã commit và tạo cấu hình backend:

```bash
npm ci
cp apps/server/.env.example apps/server/.env
```

Root `package-lock.json` là lockfile chuẩn duy nhất cho toàn bộ npm workspaces. `pnpm-lock.yaml` và lockfile riêng `apps/client/package-lock.json` đã được loại bỏ; không tạo lại hoặc dùng package manager khác. Cài mới/CI dùng `npm ci` từ gốc. Khi chủ động đổi dependency, chạy `npm install <package>` tại gốc hoặc `npm install <package> --workspace=apps/client` (tương tự `apps/server`), commit manifest và root lockfile cùng nhau, rồi chạy lint, typecheck, test và build bên dưới.

Khi nâng toolchain, cập nhật đồng bộ `.nvmrc`, `engines` và `packageManager` trong root package, metadata root `package-lock.json`, Node base image/npm trong Dockerfiles, phiên bản npm và kiểm tra runtime trong CI, cùng hướng dẫn này. Dùng phiên bản mới để cập nhật lockfile và chạy lại `npm ci`, các kiểm tra và Docker build trước khi merge.

### Bản vá dependency và kiểm thử tooling

Các dependency trực tiếp khai báo minimum version đã vá; root lockfile khóa cả dependency gián tiếp. Chạy `npm audit --omit=dev` (0 lỗi bắt buộc ở runtime) và `node scripts/audit-dependencies.cjs` để kiểm tra toàn bộ cây dependency kể cả công cụ development. CI chạy cả hai bước cùng `npm run test:tooling` sau `npm ci`; không dùng `npm audit fix --force` để nâng major tự động.

`vite`, `vitest` và `typescript-eslint` phụ thuộc gián tiếp vào `picomatch` 4.0.7 đang có advisory [ReDoS trên single-branch repeated extglob (GHSA-fc5q-39xc-vjpf / CVE-2026-112366)](https://github.com/advisories/GHSA-fc5q-39xc-vjpf) chưa có bản vá phát hành trên npm (`first_patched_version: null`, chỉ nằm ở devDependencies). `scripts/audit-dependencies.cjs` giữ nguyên kiểm tra `npm audit --omit=dev` bằng 0 và chỉ cho qua đúng mã `GHSA-fc5q-39xc-vjpf` trên `picomatch` trong full audit (fail-closed với mọi lỗi mạng hoặc advisory khác). Gỡ mục tạm này ngay khi `picomatch` phát hành bản vá trên npm và cập nhật lockfile/override.

Prisma 6.19.3 dùng `deepmerge-ts` 7 bị [stack exhaustion với cấu trúc đệ quy (GHSA-ggr8-5vv4-36mx)](https://github.com/advisories/GHSA-ggr8-5vv4-36mx) và `effect` 3.21.0 bị [ReDoS trong `Schema.TemplateLiteral` (GHSA-7589-6fvf-x4pw)](https://github.com/advisories/GHSA-7589-6fvf-x4pw). Root `overrides` chỉ thay hai dependency này trong `@prisma/config` bằng bản vá `deepmerge-ts` 8.0.0 và `effect` 3.22.5, giữ nguyên Prisma 6 và hợp đồng database. `test:tooling` kiểm tra đầu vào đệ quy, quét tuyến tính `Schema.TemplateLiteral` và việc Prisma thực sự nạp cấu hình với các gói đã vá. Chỉ bỏ override sau khi Prisma đã tự phụ thuộc bản an toàn và các kiểm tra này vẫn pass.

ESLint 9 và `typescript-eslint` phụ thuộc `minimatch` 3.x/10.x bị [DoS do khuếch đại globparts (GHSA-g3hv-75wg-m249)](https://github.com/advisories/GHSA-g3hv-75wg-m249) cùng các advisory `<= 11.0.7` (`GHSA-cf2h-pxjq-68xw`, `GHSA-c859-jr93-m5j4`, `GHSA-hqmv-qgp3-jx75`). Root `overrides` ép `minimatch` lên bản vá 11.0.10 (chỉ là devDependency, không vào runtime). `test:tooling` kiểm tra ESLint nạp đúng bản đã vá và vẫn khớp glob cấu hình. Chỉ bỏ override khi ESLint tự phụ thuộc bản an toàn.

Vitest frontend giới hạn hai worker để giảm tranh chấp tài nguyên giữa các môi trường jsdom trên máy bận. `npm test` chạy regression tooling trước các workspace tests; không cần đặt biến môi trường riêng và không tăng timeout hay bỏ assertion.

Trong `apps/server/.env`, cấu hình `DATABASE_URL`, `JWT_SECRET` (ít nhất 32 ký tự), `CLOUDINARY_*` và `CLIENT_URL` (mặc định `http://localhost:5173`). Cấu hình `SMTP_*` nếu cần gửi email; xem các biến và chú thích trong [file mẫu](apps/server/.env.example).

Sau khi tạo database MySQL và điền cấu hình:

```bash
npm run db:generate --workspace=apps/server
npm exec --workspace=apps/server -- prisma migrate deploy
npm run dev
```

Frontend: <http://localhost:5173> · Backend: <http://localhost:5000> · Health: <http://localhost:5000/api/v1/health>.

Có thể chạy riêng bằng `npm run dev:client` hoặc `npm run dev:server`.

### Dữ liệu demo và tài khoản admin (CWB-59)

Migration, dữ liệu demo và tài khoản admin là ba bước riêng; triển khai chỉ tự chạy migration (`db:deploy`), không bao giờ tự chạy seed demo.

- **Seed demo (chỉ dev/test):** `npm run db:seed --workspace=apps/server` tạo phòng, tiện ích và 3 tài khoản mẫu trên miền dành riêng `.example` (`admin@cospace.example`, `nguyenvana@cospace.example`, `tranthib@cospace.example`) với mật khẩu demo dùng chung ghi trong `apps/server/prisma/seed.ts`. Seed có thể chạy lặp lại. Seed bị từ chối khi `NODE_ENV=production`; chỉ chạy với database MySQL trên máy (`localhost`, `127.0.0.1`, `::1`). Host khác phải xác nhận rõ bằng `DEMO_SEED_CONFIRM_DATABASE=<tên database>` sau khi kiểm tra đó là database dev/test dùng một lần. Thông báo lỗi không in connection string.
- **Admin production:** sau `db:deploy` và `build`, cung cấp `ADMIN_BOOTSTRAP_EMAIL`, `ADMIN_BOOTSTRAP_PASSWORD`, `ADMIN_BOOTSTRAP_FULL_NAME` (và tùy chọn `ADMIN_BOOTSTRAP_PHONE`) qua biến môi trường hoặc secret store, rồi chạy `npm run admin:bootstrap --workspace=apps/server` (trong container, thư mục làm việc đã là `apps/server` nên **không** thêm `--workspace`; `-e TÊN` không kèm giá trị chuyển biến từ shell host vào container mà không ghi mật khẩu lên dòng lệnh: `docker compose exec -e ADMIN_BOOTSTRAP_EMAIL -e ADMIN_BOOTSTRAP_PASSWORD -e ADMIN_BOOTSTRAP_FULL_NAME server npm run admin:bootstrap`). Mật khẩu theo quy tắc đăng ký (8–72 byte), được hash bằng bcrypt với `BCRYPT_SALT_ROUNDS`, không bao giờ được in ra. Chạy lại với tài khoản ADMIN đã có sẽ không thay đổi gì (không đặt lại mật khẩu); email đã thuộc tài khoản CUSTOMER bị từ chối, không tự nâng quyền. Xóa các biến `ADMIN_BOOTSTRAP_*` khỏi môi trường sau khi tạo; không ghi chúng vào file được commit.

### Cấu hình email (CWB-44)

Email xác nhận/hủy đặt phòng mã hóa mọi dữ liệu động khi chèn vào HTML (CWB-45), để ký tự đặc biệt và mã định dạng hiển thị nguyên văn, không tạo thẻ HTML hoặc liên kết. Bản văn bản thuần và dữ liệu booking giữ nguyên; lỗi gửi email không hoàn tác booking đã lưu.

Email xác nhận/hủy được ghi vào hàng đợi bền vững `email_outbox` trong cùng transaction với booking/hủy booking, rồi worker trong backend gửi bất đồng bộ (thử lại có giới hạn, xem [tài liệu API](docs/application-reference.md) mục CWB-68). Response đặt/hủy phòng không chứa trạng thái gửi email. Giao diện chỉ xác nhận booking đã được lưu (kèm mã đặt phòng) và không khẳng định email đã gửi (CWB-56). Thiếu SMTP, gửi lỗi hoặc gửi chậm đều không đổi kết quả thành công của booking/hủy booking.

Backend đọc sáu biến SMTP sau; biến môi trường của tiến trình ưu tiên hơn giá trị trong dotenv:

| Biến          | Mặc định / ý nghĩa                                                         |
| ------------- | -------------------------------------------------------------------------- |
| `SMTP_HOST`   | `smtp.gmail.com` — máy chủ SMTP                                            |
| `SMTP_PORT`   | `587` — cổng SMTP                                                          |
| `SMTP_SECURE` | `false` — kết nối ban đầu không dùng TLS trực tiếp, nâng cấp bằng STARTTLS |
| `SMTP_USER`   | Tài khoản xác thực SMTP                                                    |
| `SMTP_PASS`   | Mật khẩu SMTP; với Gmail, dùng App Password                                |
| `SMTP_FROM`   | `"Co-Space Working" <no-reply@co-space.local>` — địa chỉ người gửi         |

`SMTP_*` là cấu hình chính. Các tên cũ `GMAIL_USER`, `GMAIL_APP_PASSWORD`, `EMAIL_FROM` chỉ được dùng làm fallback tương ứng khi không có `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`. Không có tài khoản/mật khẩu thì email bị tắt. Cấu hình SMTP không hợp lệ cũng tắt email và ghi cảnh báo an toàn; backend vẫn khởi động và xử lý booking/hủy booking. Lỗi gửi email không hoàn tác giao dịch đã lưu. Sửa cấu hình rồi khởi động lại backend để áp dụng.

Với Gmail, bật xác minh hai bước và tạo App Password cho `SMTP_PASS`; không dùng mật khẩu đăng nhập thông thường. Đặt `SMTP_FROM` thành tài khoản Gmail đã xác thực hoặc địa chỉ gửi được tài khoản đó cho phép. Giá trị mặc định `no-reply@co-space.local` chỉ là mẫu cho môi trường local. Dùng cổng `587` với `SMTP_SECURE=false` (STARTTLS), hoặc cổng `465` với `SMTP_SECURE=true` (TLS trực tiếp).

Chạy production trực tiếp bằng Node: sao chép `apps/server/.env.production.example` thành `apps/server/.env`, điền cấu hình, rồi chạy từ thư mục gốc:

```bash
npm run build --workspace=apps/server
npm run db:deploy --workspace=apps/server
npm run start --workspace=apps/server
```

Backend tự đọc `apps/server/.env`; không tự đọc `.env.production`. Với Docker Compose, dùng file `.env` ở gốc theo hướng dẫn bên dưới; Compose chuyển các biến SMTP vào container. Không đưa thông tin xác thực thật vào Git.

**Bảo vệ file env (CWB-60):** `.gitignore` bỏ qua mọi file `.env` và `.env.*` ở mọi thư mục (`.env.production`, `.env.test`, `apps/*/.env`...); chỉ các template `*.example` chứa placeholder được track. Muốn thêm template mới, đặt tên kết thúc bằng `.example` và chỉ ghi giá trị mẫu. `.dockerignore` loại mọi file `.env*` khỏi build context, trừ các template và `apps/client/.env.production`; file này chỉ chứa cấu hình build công khai `VITE_*` được nhúng vào bundle, không đặt secret ở đó. `npm run test:tooling` kiểm tra quy tắc ignore bằng `git check-ignore`. Job CI `secret-scan` quét toàn bộ lịch sử Git bằng gitleaks theo `.gitleaks.toml` và ẩn giá trị trong log (`--redact`); allowlist chỉ gồm template, fixture test và mật khẩu MySQL dùng một lần của CI (`ci-disposable-*`, `e2e-disposable-*`). Nếu CI phát hiện secret thật: thu hồi/đổi secret đó ngay (rotation) như một việc riêng, không dán giá trị vào issue hay log; xóa khỏi code hiện tại chưa đủ vì secret vẫn nằm trong lịch sử.

## Chạy bằng Docker

```bash
cp .env.production.example .env
# Điền cấu hình và thay các giá trị mẫu trong .env trước khi chạy.
# Nếu DB_PASSWORD / DB_ROOT_PASSWORD chứa #, $ hoặc khoảng trắng, hãy bọc trong dấu nháy đơn ('...').
docker compose up -d --build
```

Compose truyền các biến `DB_HOST`, `DB_PORT` (`3306` nội bộ), `DB_NAME`, `DB_USER`, `DB_PASSWORD` vào `server` và tự động mã hóa URL thành `DATABASE_URL` cho cả migration, runtime lẫn các lệnh `docker compose exec` (hỗ trợ an toàn mật khẩu chứa `@`, `#`, `:`, `/`, `?`, `%`).

Truy cập `http://localhost` (hoặc cổng `CLIENT_PORT` đã cấu hình). API ở `/api/v1`; liveness ở `/health`, readiness (kiểm tra DB, trả `503` khi DB mất kết nối hoặc đang dừng) ở `/api/v1/health` và được dùng cho healthcheck của container. Backend không công khai cổng `5000`; MySQL chỉ bind `127.0.0.1`. Khi dừng (`SIGTERM`), backend dừng worker email, chờ request và tác vụ nền đang chạy (email, xóa ảnh Cloudinary) trong `SHUTDOWN_TIMEOUT_MS` (mặc định 20000) rồi ngắt kết nối DB. Quy trình HTTPS, sao lưu trước migration, rollback/khôi phục và bằng chứng phát hành: [docs/release-runbook.md](docs/release-runbook.md). Migrations được áp dụng tự động khi container backend khởi động qua `npm run db:deploy`, dùng Prisma CLI trong `dependencies` của `@cospace/server`; cuối stage `builder`, `apps/server/Dockerfile` thay `node_modules` bằng `npm ci --omit=dev --omit=peer --omit=optional --workspace=@cospace/server --include-workspace-root=false` rồi chạy `db:generate` để image runtime không mang theo `devDependencies`, `typescript` hay gói frontend, không tự tải Prisma mới khi chạy.

**Reverse proxy:** chạy trực tiếp giữ `TRUST_PROXY=false`, kể cả production. Compose đặt `true` để tin đúng một Nginx; Nginx ghi đè header chuyển tiếp bằng IP kết nối. Chỉ bật khi đã chặn truy cập trực tiếp backend; cần đánh giá lại nếu thêm CDN/load balancer.

**Giới hạn đăng nhập:** chỉ tính lần đăng nhập sai (lỗi validation không tính), cửa sổ 15 phút, vượt ngưỡng trả `429`: (1) 10 lần sai liên tiếp theo cặp IP + email — đăng nhập thành công chỉ reset đúng cặp đó, không xóa bộ đếm của tài khoản khác cùng IP; (2) 20 lần sai theo email trên mọi IP (chống rải nhiều IP; thành công của chính tài khoản đó reset); (3) 50 lần sai theo IP, không bao giờ reset khi đăng nhập thành công. IPv6 cùng `/56` dùng chung giới hạn IP. Đánh đổi: kẻ tấn công có thể cố ý khiến một email bị khóa đăng nhập tối đa 15 phút. Hash giả chống dò email (`DUMMY_HASH`) dùng cùng `BCRYPT_SALT_ROUNDS` với mật khẩu thật.

## Kiểm tra

```bash
npm run lint
npm test
npm run build
```

Các lệnh bổ sung:

```bash
npm run typecheck --workspace=apps/client
npm run typecheck:tests --workspace=apps/server
npm run format:check
```

Test tích hợp MySQL chạy bằng `npm run test:integration --workspace=apps/server`, yêu cầu `TEST_DATABASE_URL` trỏ tới database riêng có tên kết thúc bằng `_test`.

### Kiểm tra tự động trên GitHub (CWB-48)

Workflow **CI**, job **quality**, chạy trên mọi push, pull request và khi chọn Run workflow trong GitHub Actions. Ubuntu 24.04 đọc Node 24.22.1 từ `.nvmrc`, cài npm 11.11.0, in và kiểm tra phiên bản Node/npm trước `npm ci` theo root `package-lock.json`; **browser-e2e** và **docker-smoke** dùng cùng quy trình. MySQL 8 được tạo mới cho mỗi job với database `cospace_ci_test`. Thông tin đăng nhập trong workflow chỉ dành cho service tạm, không truy cập hạ tầng thật. Không cần secrets SMTP/Cloudinary hay database production. Không truyền thông tin xác thực thật vào workflow này; các workflow khác nếu cần secrets phải lấy từ GitHub Actions secrets.

Để chạy quy trình tương đương tại máy, tạo database MySQL 8 riêng kết thúc bằng `_test`, cấp quyền migration/CRUD và tạo bảng tạm cho tài khoản test. Đặt `TEST_DATABASE_URL` trong môi trường shell hoặc `apps/server/.env`; giữ `DATABASE_URL` development riêng, không đặt nó bằng URL test. Chạy tại thư mục gốc:

```bash
npm ci
npm run db:generate --workspace=apps/server
npm exec --workspace=apps/server -- prisma validate
npm run db:deploy:test --workspace=apps/server
npm run format:check
npm run lint
npm run typecheck
npm run test --workspace=apps/client
npm run test --workspace=apps/server
npm run test:integration --workspace=apps/server
npm run build
```

`db:deploy:test` kiểm tra URL bằng cùng database guard của integration trước khi gọi `prisma migrate deploy`; chỉ tiến trình Prisma con nhận `DATABASE_URL` test. Guard từ chối URL thiếu/sai, database không kết thúc `_test`, hoặc trùng tên database development kể cả khác host/user. Không dùng lệnh `db:deploy` thông thường để chuẩn bị database test. Integration chạy MySQL thật, tuần tự giữa các file, gồm overlap và hai request đặt cùng phòng/giờ. SMTP bị tắt; Cloudinary dùng cấu hình giả, upload phải được mock rõ ràng và xóa ảnh được thay bằng mock không gọi mạng. Hai bộ smoke test Docker (Nginx upload và Compose/Mailpit email) chạy tự động ở job **docker-smoke** sau **quality** và lưu JUnit XML vào artifact **smoke-test-results** trong 14 ngày.

CI xuất console và JUnit XML cho từng bộ frontend/backend/integration, lưu artifact **test-results** trong 14 ngày, kể cả khi test thất bại. Mở Actions → lượt chạy → bước đỏ để xem lỗi; tải artifact để xem báo cáo. Nếu lỗi xảy ra trước khi test bắt đầu, báo cáo tương ứng chưa tồn tại. Mọi bước lỗi đều làm job thất bại; sửa nguyên nhân và chạy lại, không bỏ qua check. Có thể đặt **quality** thành required status check trong GitHub branch protection để chặn merge khi thất bại; workflow không tự thay đổi cấu hình bảo vệ nhánh hoặc triển khai ứng dụng.

### Kiểm tra Docker và toolchain (CWB-50)

Job **docker-build** chạy sau **quality** trên Ubuntu 24.04, timeout 30 phút. Job build cả hai production images bằng `--pull --no-cache`, kiểm tra Node 24.22.1/npm 11.11.0 trong server runner và `index.html` trong client runner. Các lệnh override entrypoint nên không khởi động ứng dụng, chạy migrations hoặc cần database/secrets. Job chỉ build và kiểm tra, không push image hay triển khai.

Sau khi chuẩn bị toolchain ở trên, có thể chạy tương đương tại gốc với Docker daemon đang hoạt động:

```bash
docker build --pull --no-cache -f apps/server/Dockerfile -t cospace-server:cwb-50 .
docker build --pull --no-cache -f apps/client/Dockerfile -t cospace-client:cwb-50 .
docker run --rm --entrypoint node cospace-server:cwb-50 --version
docker run --rm --entrypoint npm cospace-server:cwb-50 --version
docker run --rm --entrypoint sh cospace-client:cwb-50 -c 'test -s /usr/share/nginx/html/index.html'
```

Hai lệnh phiên bản phải in lần lượt `v24.22.1` và `11.11.0`; lệnh cuối phải thoát thành công. CI tự so sánh các phiên bản và thất bại nếu không khớp.

### Kiểm thử trình duyệt Customer/Admin (CWB-49)

Bộ Playwright chạy React, Express và MySQL 8 thật, gồm 15 kịch bản trên desktop
1440×900 và mobile giả lập 390×844 (Chromium, múi giờ Việt Nam). Đây không phải
kiểm thử trên điện thoại vật lý. Bộ test độc lập với Vitest.

Chuẩn bị MySQL riêng với database kết thúc `_test`, khác database development;
tài khoản test cần quyền migration và CRUD. Đặt `TEST_DATABASE_URL` trong môi
trường shell hoặc `apps/server/.env`, giữ nguyên `DATABASE_URL` development.
Không dùng database có dữ liệu thật. Chạy tại thư mục gốc:

```bash
npm ci
npm run db:generate --workspace=apps/server
npx playwright install chromium
npm run lint:e2e
npm run typecheck:e2e
npm run test:e2e
# Xem trình duyệt trong lúc chạy:
npm run test:e2e:headed
# Kiểm tra cạnh tranh nhiều lần:
npm run test:e2e -- --grep "two customer browsers race" --project=desktop --repeat-each=10
```

Runner kiểm tra database guard, áp dụng migrations, tự mở backend `127.0.0.1:5001`
và frontend `127.0.0.1:5174`, chờ health rồi chạy; tự dừng các tiến trình khi kết
thúc. Hai cổng phải trống; runner từ chối dùng lại server đang chạy. Không chạy
hai lượt E2E đồng thời trên cùng hai cổng. Nếu Prisma chưa được generate, chạy
lệnh `db:generate` ở trên; nếu kết nối MySQL lỗi, kiểm tra service và URL test.

Mỗi ca/retry tạo tài khoản, phòng và booking riêng, rồi xóa theo ID của chính ca
đó; không reset database. Booking check-in và hoàn tất được chuẩn bị ở các thời
điểm phù hợp, không chờ nhiều giờ hay đổi luật nghiệp vụ. SMTP và cả cấu hình
fallback bị vô hiệu hóa; không dùng tài khoản email/Cloudinary thật. Các luồng
chính không giả lập API; chỉ ca lỗi mạng chủ động chặn request để kiểm tra phục hồi.

Xem báo cáo bằng `npx playwright show-report`; JUnit ở `reports/e2e.xml`, screenshot
và trace lỗi ở `test-results/`. Trace chứa dữ liệu đăng nhập test, chỉ chia sẻ
trong phạm vi kiểm thử. Git bỏ qua toàn bộ báo cáo và artifact sinh ra.

CI có job **browser-e2e** sau **quality**, MySQL riêng và Chromium; chạy toàn bộ
kịch bản và lặp ca cạnh tranh 10 lần. Tối đa một retry trong CI, nhưng ca flaky
vẫn làm job thất bại. Artifact **browser-e2e-results** được giữ 14 ngày cả khi lỗi.
Job này không triển khai ứng dụng hoặc tự thay đổi branch protection.

### Kiểm tra email qua SMTP local (CWB-44, CWB-121)

```bash
npm run test:smoke:email
# hoặc: npm run test:smoke:email --workspace=apps/server
```

Yêu cầu đã cài dependencies, Docker CLI có Docker Compose và Docker daemon đang chạy; lần đầu cần tải image MySQL/Mailpit. Test dựng MySQL và Mailpit riêng biệt, chỉ dùng tài khoản/dữ liệu giả, gửi tới SMTP local để kiểm tra: tài khoản mới chưa xác thực bị chặn đặt phòng (`403 EMAIL_NOT_VERIFIED`), nhận thư xác thực qua Mailpit và kích hoạt qua `POST /api/v1/auth/verify-email`, gửi email xác nhận/hủy booking, và bảo toàn đặt/hủy phòng khi SMTP mất kết nối. Không cần tài khoản Gmail và không gửi email qua SMTP thật. Test tự dọn tài nguyên đã tạo khi kết thúc, báo thất bại nếu Docker/Compose không sẵn sàng; không nằm trong bộ unit test thông thường nhưng chạy tự động trên CI tại job **docker-smoke**.

### Kiểm tra upload ảnh và cấu hình Nginx (CWB-43, CWB-118)

Ảnh phòng hỗ trợ JPEG, PNG, WebP, tối đa **10 ảnh/lần và tổng tối đa 10 ảnh/phòng**, mỗi ảnh tối đa **5 MiB** (5 × 1024 × 1024 byte). Nginx giới hạn chung `location /api/` ở **1 MiB** và tách riêng route upload `POST /api/v1/admin/rooms/:id/images` ở **55 MiB** (đủ cho 50 MiB ảnh cộng phần đóng gói multipart), đồng thời giữ đủ 3 security headers (`X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`) trên cả static assets và đặt `Cache-Control: no-cache` cho `index.html`. Backend tiếp tục kiểm tra từng ảnh, số lượng, MIME và chữ ký ảnh; giới hạn proxy không thay thế các kiểm tra này. Khi đổi policy ảnh, cần điều chỉnh giới hạn proxy tương ứng.

```bash
npm run test:smoke:upload
# hoặc: npm run test:smoke:upload --workspace=apps/server
```

Yêu cầu Docker CLI, Docker daemon đang chạy và cổng host `5000` đang trống (dừng backend dev trước). Lần đầu Docker cần tải `nginx:1.27-alpine`; cho phép Docker truy cập backend test trên host qua `server:host-gateway`. Smoke test dùng cấu hình Nginx production nguyên bản, cổng proxy tự cấp, Express và JWT thật; repository và Cloudinary được mock nên không cần MySQL, tài khoản Cloudinary hoặc dữ liệu thật. Test tự dọn container/server khi kết thúc và báo thất bại nếu Docker không sẵn sàng; không chạy cùng bộ unit test thông thường nhưng chạy tự động trên CI tại job **docker-smoke**.

Smoke test kiểm tra security headers & caching trên `.js`/`.css` (`200` & `404`), `Cache-Control: no-cache` trên `/`, `/index.html` & SPA fallback, chặn `413` ở `> 1 MiB` cho các route `/api/` khác, ảnh 1/3/5 MiB, batch 10 × 5 MiB, giới hạn từng file/số lượng/định dạng, quyền truy cập, anti-spoofing header chuyển tiếp và request trên 55 MiB bị proxy chặn trước Express. Để kiểm chứng test bắt được lỗi cấu hình cũ, đặt biến môi trường `SMOKE_NGINX_CONFIG` thành đường dẫn tuyệt đối tới bản sao `nginx.conf` đã bỏ `client_max_body_size 55m;` trên route upload, rồi chạy lại cùng lệnh: các upload hợp lệ trên giới hạn `1 MiB` phải thất bại. Bỏ biến này để kiểm tra cấu hình production. Không sửa cấu hình production chỉ để chạy đối chứng.

## Nâng cấp check-in (CWB-39)

Dừng tất cả backend cũ trước khi chạy migration và khởi động backend mới; không chạy song song bản cũ vì lazy evaluator cũ có thể ghi `NO_SHOW` sai. Với Docker Compose, dừng service backend trước khi rebuild/khởi động lại.

Migration lấy một mốc UTC cố định: booking đã bắt đầu tại mốc đó giữ dữ liệu lịch sử (`attendanceTrackingEnabled = false`), không tự chuyển `NO_SHOW`; ADMIN giải quyết thủ công sau giờ kết thúc. Booking chưa bắt đầu và booking mới bật theo dõi check-in. Migration không đổi trạng thái, không tạo timestamp check-in và không suy ra khách đã đến từ `PAID`. Các trạng thái lịch sử đã ghi sai trước nâng cấp cần đối soát thủ công, không được tự sửa.

Trước nâng cấp, sao lưu database theo quy trình triển khai. Chạy `npm exec --workspace=apps/server -- prisma migrate deploy`, khởi động bản mới, rồi kiểm tra luồng ADMIN check-in và detail/list/KPI. Không hạ backend về bản evaluator cũ trên database đang hoạt động.

## Nâng cấp lịch sử phòng (CWB-42)

Dừng các backend/seed cũ trước khi migration để không bỏ sót lịch sử trạng thái.
Sao lưu database theo quy trình triển khai, chạy `npm exec --workspace=apps/server -- prisma migrate deploy`
và `npm run db:generate --workspace=apps/server`, rồi khởi động backend mới. Không chạy bản cũ song song:
mọi thao tác tạo/đổi trạng thái phòng phải ghi lịch sử cùng giao dịch.

Migration bổ sung `room_status_history` và giả định trạng thái hiện tại của mỗi phòng đã áp dụng từ ngày tạo.
Những lần bảo trì trước nâng cấp chưa từng được lưu không thể khôi phục tự động; báo cáo cũ có thể thay đổi
một lần khi áp dụng định nghĩa mới. Từ nâng cấp trở đi, đổi trạng thái phòng không viết lại lịch sử đã ghi.
Xem [kế hoạch và định nghĩa CWB-42](docs/plans/cwb-42-dashboard-occupancy.md).

## Cấu trúc và tài liệu

- `apps/client/`: giao diện React, routes, hooks và API client.
- `apps/server/`: REST API, services, repositories và Prisma migrations.
- [Quy tắc nghiệp vụ đặt phòng](docs/business-rules.md): nguồn chuẩn cho policy thời gian (slot 30 phút, 1–8 giờ, đặt trước 30 phút, hủy trước ≥ 1 giờ), vòng đời booking/thanh toán, bằng chứng test và QA checklist. Policy cũ 4 giờ/2 giờ trong Jira CWB-19/CWB-26 đã bị thay thế.
- [API và luồng nghiệp vụ](docs/application-reference.md): xác thực, phân quyền, phòng, đặt chỗ và các lệnh test theo tính năng.
- [Quy tắc giao diện](apps/client/DESIGN.md) · [Thuật ngữ](GLOSSARY.md) · [Quyết định kiến trúc](docs/adr/).
