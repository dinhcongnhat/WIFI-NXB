# Phân quyền RBAC, rate limit, SafeLine WAF — 09/12/2026

Trạng thái: **đã triển khai production ngày 09/12/2026** (image `wifimarketing:rbac-safeline-20261209`, router cutover đã áp dụng). Hướng dẫn cho người dùng: `docs/HUONG-DAN-phan-quyen-ratelimit-safeline.pdf` (nguồn `docs/huong-dan/guide.html`).

## 1. Phân quyền theo vai trò + tính năng

| Vai trò | Quyền |
|---|---|
| Superadmin | Toàn quyền: mọi tính năng, tài khoản, cài đặt hệ thống, kết nối mạng, API nâng cao (raw), lệnh khởi động lại/nâng cấp/backup thiết bị, thiết bị miễn xác thực |
| Giám sát/vận hành | Chỉ các tính năng được tích |
| Biên tập | Chỉ các tính năng được tích |

Mỗi tính năng có 2 ô: **Xem** và **Chỉnh sửa**. Vai trò chỉ là mẫu gợi ý (tự tích sẵn), Superadmin tích/bỏ tùy ý:

- Giám sát/vận hành: Tổng quan (xem), Giám sát hệ thống, UniFi, MikroTik
- Biên tập: Tổng quan (xem), Điểm danh họp, Mẫu hiển thị, Chiến dịch, Thư viện, Báo cáo (xem)

Tính năng: Tổng quan, Giám sát hệ thống, Điểm danh họp, Mẫu hiển thị, Chiến dịch, Thư viện, Báo cáo, UniFi, MikroTik.

Thực thi:
- Server: `withPermission` tra bảng `API_FEATURE_RULES` (`src/lib/permissions.ts`) theo đường dẫn API. Route chưa khai báo → chỉ Superadmin (đóng mặc định). Test `tests/admin-rbac-routes.test.ts` buộc mọi route mới phải được phân loại.
- Quyền đọc lại từ DB ở **mỗi request**: đổi quyền, vô hiệu hóa, xóa tài khoản có hiệu lực ngay, không cần đăng nhập lại.
- Tài khoản chỉ có quyền Xem UniFi/MikroTik nhận dữ liệu đã che mật khẩu (như VIEWER cũ).
- Giao diện: sidebar chỉ hiện tab được cấp; mở URL không được cấp → báo "chưa được cấp quyền"; tài khoản không có Tổng quan được chuyển tới tab đầu tiên được cấp. "Xác thực hai bước" chuyển lên thanh tiêu đề (biểu tượng khiên) với tài khoản không phải Superadmin.
- Trang Tài khoản quản trị: thêm / sửa / **xóa**; không tự xóa, tự hạ quyền hay tự vô hiệu hóa; luôn giữ ít nhất 1 Superadmin đang hoạt động; mọi thao tác ghi audit log.

Migration `20261209120000_admin_feature_rbac` (thêm cột `admins.permissions`):

| Trước | Sau |
|---|---|
| `admin` (ADMIN) | SUPERADMIN |
| itnxb, letrunghieu (ADMIN) | Giám sát/vận hành, mọi tính năng = Chỉnh sửa (mất: tài khoản, cài đặt hệ thống, kết nối mạng, API raw, khởi động lại/nâng cấp thiết bị, thiết bị miễn xác thực) |
| dinhcongnhat (VIEWER, đang vô hiệu) | Giám sát/vận hành, chỉ Giám sát hệ thống (xem) |

Nếu không có tài khoản tên `admin`, mọi ADMIN cũ thành SUPERADMIN (tránh khóa hệ thống).

## 2. Rate limit trong ứng dụng

Đăng nhập quản trị (Redis, theo cặp tài khoản + IP):
- Sai 5 lần → khóa **3 phút**; mỗi 5 lần sai tiếp theo khóa gấp đôi: 6, 12, 24, 48, tối đa **60 phút**.
- Từ lần sai thứ 2 hiện "Còn N lần thử trước khi bị tạm khóa". Mã MFA sai cũng tính. Đăng nhập đúng xóa bộ đếm; bộ đếm tự quên sau 24 giờ.
- Lưới an toàn: 30 lần thử/tài khoản/15 phút (mọi IP), 60 lần thử/IP/15 phút (mọi tài khoản).
- Redis lỗi → từ chối đăng nhập (503), không cho đoán mật khẩu không giới hạn.

API (cửa sổ 1 phút, Redis lỗi → cho qua để không làm sập Portal):

| Nhóm | Giới hạn | Khóa theo |
|---|---|---|
| API quản trị (mọi route `withPermission`) | 600/phút | tài khoản |
| Portal đọc: `/api/portal`, `/api/connect` GET, `/api/connect/status`, `/api/captive` | 240/phút | IP khách (Caddy niêm phong) |
| Portal ghi: `/api/connect` POST, `/api/login`, điểm danh submit/skip, video start/complete | 30/phút | IP khách |

Đo thực tế từ log Caddy: cao nhất 43 req/phút (đọc) và 4 req/phút (ghi) cho một IP → ngưỡng dư 5–7 lần. Tắt khẩn cấp: env `REQUEST_RATE_LIMIT_ENABLED=false` (backend).

## 3. SafeLine WAF

Đã dựng **chế độ chờ** (chưa nhận lưu lượng thật): SafeLine Community 9.4.7, thư mục `/home/nxb/safeline` (compose + `.env` 0600), quản trị `https://192.168.1.253:9444` (chỉ LAN; 9443 đã thuộc Greenbone). Tài khoản: `/home/nxb/safeline/admin-credentials.txt` — **đổi mật khẩu ở lần đăng nhập đầu**.

Luồng sau cutover: Internet → router dst-nat (chỉ `pppoe-out1`) → SafeLine `192.168.1.253:8445` (TLS bằng chứng chỉ wildcard hiện hành) → Caddy `192.168.1.253:8446` (HTTP, chỉ nhận kết nối từ chính host) → app. Khách WiFi và LAN vẫn vào thẳng Caddy :443 như cũ.

Caddy (`deploy/Caddyfile.wifi-domain.safeline`): listener 8446 tin `X-Forwarded-For` duy nhất từ 192.168.1.253 (strict, phải→trái) nên client không giả IP được; app vẫn nhận đúng IP thật để khóa đăng nhập/rate limit. Cổng 443 không đổi hành vi.

Cấu hình SafeLine (cân bằng, không gắt):
- Phát hiện tấn công ngữ nghĩa: mức mặc định (balanced), site ở chế độ Phòng thủ.
- Giới hạn truy cập: 300 request/10 giây/IP → chặn 5 phút.
- Giới hạn tấn công: 10 lần/60 giây/IP → chặn 30 phút.
- Giới hạn lỗi 403/404: 60 lần/60 giây/IP → chặn 10 phút.
- Không dùng challenge JS (sẽ làm hỏng API/fetch). Rule riêng cho `/api/auth/login` cần bản trả phí → đã có khóa tăng dần trong app.

Đã kiểm chứng (site thử nghiệm qua Caddy tạm cổng 8447): Portal 200 (0,1 s); SQLi/XSS → 403; 60 request liên tục không bị chặn; IP gửi 15 payload tấn công bị chặn 30 phút (429), IP khác không ảnh hưởng; header XFF/X-Real-IP giả bị bỏ qua; phần upload 8 MB đi qua bình thường.

## 4. Các bước production (chỉ chạy khi được duyệt)

Điều kiện: không có buổi họp READY/ACTIVE có đăng ký.

1. Backup: `pg_dump` → `/home/nxb/wifimarketing-backups/`; router `/export file=router1-before-safeline-20261209`.
2. Build image: `bash ./scripts/build-app-image.sh rbac-safeline-20261209`.
3. Migration: `prisma migrate deploy` (đổi vai trò) rồi ngay lập tức deploy backend, sau đó frontend bằng `deploy-app-container.sh`. Giữa 2 bước, tài khoản quản trị có thể bị 401 vài giây; Portal khách không ảnh hưởng.
4. Kiểm tra: đăng nhập `admin` thấy đủ menu; tạo tài khoản thử chỉ có Giám sát → chỉ thấy 1 tab; sai mật khẩu 5 lần → thông báo 3 phút.
5. Caddy: `cp deploy/Caddyfile.wifi-domain.safeline deploy/Caddyfile.wifi-domain` rồi `docker compose -f compose.wifi-domain.yml up -d --force-recreate` (gián đoạn HTTPS ~1–2 giây). Kiểm tra Portal LAN 200.
6. SafeLine: đổi upstream site 1 từ `http://192.168.1.253:8447` sang `http://192.168.1.253:8446`; xóa Caddy tạm `docker rm -f safeline-test-caddy`.
7. Router: chạy `deploy/safeline/router-cutover.rsc`. Kiểm tra từ 4G: `https://wifi.nxbctqg.net/admin` mở được, nhật ký SafeLine có IP 4G.

## 5. Rollback

- WAF: chạy `deploy/safeline/router-rollback.rsc` (tức thì, Internet về thẳng Caddy :443). SafeLine có thể để chạy hoặc `docker compose down` trong `/home/nxb/safeline`.
- Caddy: `git checkout deploy/Caddyfile.wifi-domain` + recreate container.
- App: deploy lại image cũ (`*-prev`) **và** chạy `deploy/rbac/rollback-admin-feature-rbac.sql` (image cũ chỉ hiểu ADMIN/OPERATOR/VIEWER; không chạy thì mọi tài khoản bị 401).
- Tắt riêng rate limit API: `REQUEST_RATE_LIMIT_ENABLED=false` trong env backend rồi deploy lại container.
