# Tạo SSID có Portal và domain WiFi — 03/11/2026

## Production

Đã triển khai lúc khoảng **14:06 ngày 03/11/2026, giờ Việt Nam**.

- Quản trị: https://wifi.nxbctqg.net/admin
- Portal/callback: https://wifi.nxbctqg.net; DNS A `103.238.68.47`.
- Image: `wifimarketing:ssid-portal-domain-20261103`.
- Digest: `sha256:867f007cffdd1d854b6e2b3f43f203c35b79ff20cd6dadc97dbf1b3a349c41b9`.
- Tài khoản dùng cùng DB; cần đăng nhập trên hostname mới. Domain cũ còn hoạt động khi chuyển đổi.

## Cách dùng

1. **UniFi → SSID / WiFi → Tạo SSID mới**.
2. Nhập tên, tích **Sử dụng Portal của web**.
3. Chọn **Mẫu Portal** đã xuất bản và **URL sau khi kết nối**.
4. Bấm **Tạo SSID**; sau khi hoàn tất có thể mở chiến dịch được tạo kèm để chỉnh lịch, thời hạn phiên hoặc tắt Portal.

Portal dùng SSID mở, nên bật tùy chọn sẽ khóa bảo mật về Open. Không chọn Portal thì tạo WiFi thông thường. Các SSID có mật khẩu hiện tại không được chuyển thành WiFi marketing. Tạo mới có Portal hỗ trợ controller/site mặc định đang quản lý xác thực. Chiến dịch tạo kèm hoạt động liên tục tới khi chỉnh lịch hoặc tắt; thời hạn từng phiên được quản lý riêng.

## Luồng cấu hình

Trước đây nút Guest Network chỉ gửi `is_guest` tới UniFi, chưa tạo chiến dịch hoặc chọn mẫu, chưa kiểm tra external portal/DNS/HTTPS cùng một thao tác. Luồng mới:

- Kiểm tra quyền, tên SSID 1–32 byte, bảo mật Open, published revision, URL đích, site và trường cấu hình.
- Giữ khóa chung với worker Hotspot, lưu thao tác bền vững trong SystemSetting và audit trước thay đổi.
- Tạo WLAN đang tắt, tạo chiến dịch gắn đúng WLAN ID/site/mẫu/URL.
- Chuẩn bị external portal `auth=custom`, server `192.168.1.253`, hostname và IP trong danh sách truy cập trước xác thực.
- HTTPS health của origin cấu hình máy chủ phải trả HTTP200 JSON `status:ok,mode:backend`, không redirect, hạn 5 giây. Không truy cập URL đích do người dùng nhập.
- Lưu quyền quản lý, bật guest policy, đọc lại rồi mới bật WLAN. Không thay DHCP, PPPoE, bridge hoặc địa chỉ cấp phát.
- Lỗi giữ WLAN mới tắt và trả ID để tiếp tục; thử lại không tạo SSID/chiến dịch trùng. Thử lại thao tác đã hoàn tất không ngắt người dùng; lỗi DNS/HTTPS tạm thời trả pending và giữ phát sóng nếu cấu hình WLAN vẫn đúng.
- Chặn bật thủ công WLAN đang tạo Portal lỗi; chặn sửa tên/bảo mật/guest flag làm mất liên kết chiến dịch. Sửa mẫu/URL qua Chiến dịch.
- Không tự ghi đè Portal dùng chung của SSID khách ngoài quyền quản lý. Checkbox phục vụ tạo SSID mới; SSID đã tồn tại được gắn mẫu qua chiến dịch.

## Domain và mạng

Người dùng đã xác nhận riêng ba quy tắc: TCP443 public chuyển tới `192.168.1.253:443`, hairpin LAN `192.168.0.0/22` chỉ tới HTTPS này, và forward accept trước deny cuối. Mỗi comment có đúng một rule. Không sửa DHCP/PPPoE/interface/bridge. Chi tiết và rollback: [tài liệu routing](wifi-domain-routing-2026-11-03.md).

Caddy có chứng chỉ Let’s Encrypt hợp lệ, dùng TLS-ALPN qua443 và volume lưu chứng chỉ để tự gia hạn; không chiếm cổng80. UniFi entry vẫn ở `192.168.1.253:80` nhưng chuyển tới `https://wifi.nxbctqg.net/guest/s/...`.

UniFi đã thêm hostname mới và `103.238.68.47/32`, giữ ngoại lệ cũ. Dữ liệu sở hữu IP cũ được archive; dữ liệu hoạt động theo hostname mới. AP **T2 - 202** phát MARKETING xác nhận IP mới có trong `guest_pre_allow`, qua SSH kiểm tra host key và MAC.

`.env` dùng `APP_DOMAIN=wifi.nxbctqg.net`; `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_API_URL`, `PORTAL_PUBLIC_URL` cùng origin mới. Hai compose entry đọc `PORTAL_PUBLIC_URL` để không quay về hostname cũ khi recreate.

## Kiểm chứng và giới hạn

- Build production, TypeScript, diff checks đạt; SHA-256 đủ 6 nguồn trong image khớp workspace.
- **782 passed, 7 skipped**; **46/46 Playwright passed** trên image cuối. Loại riêng 5 suite có 9 lỗi baseline đã tái hiện trên production cũ ở đợt trước; không tuyên bố toàn repo xanh.
- Trình duyệt thật trên domain mới mở form tạo SSID, đọc 2 mẫu xuất bản từ DB, chọn Portal/URL và kiểm tra khóa Open; không lỗi JavaScript và không gửi yêu cầu tạo WLAN trong phép thử giao diện.
- API thật từ chối mẫu không tồn tại bằng HTTP400 trước tạo WLAN; cấu hình/số lượng 2 WLAN trước/sau không đổi.
- Health/admin domain mới HTTP200 với chứng chỉ tin cậy; readiness helper thực tế xác nhận đúng origin mới.
- UniFi đọc lại `auth=custom`, đúng server/hostname/IP; worker báo default site ready, không lỗi DNS/setup. Cảnh báo blockedOwnership thuộc kết nối/site cũ được giữ để kiểm tra, không xóa ngoài phạm vi.
- ACME xác thực từ ngoài Internet tới443. Công cụ web từ xa không tải được domain trong lần thử; HTTP và trình duyệt production tại đây đi qua IP public với hairpin, không phải phép đo trên mọi mạng bên ngoài.
- Chưa tạo WLAN phát thử trên toàn bộ AP hoặc ngắt thiết bị thật lần này. Kiểm thử tạo/khôi phục dùng controller fixture; radio thực tế cần khách kết nối SSID người quản trị tạo.

## Vận hành và phục hồi

Để compose nhận cả proxy:

```bash
docker compose -f docker-compose.yml -f compose.wifi-domain.yml up -d
```

Giữ volume chứng chỉ khi cập nhật. `.env` trước deploy được lưu riêng trong thư mục kiểm chứng hạn chế quyền. Phục hồi domain phải đồng bộ origin ứng dụng, entry redirect và dữ liệu sở hữu IP, không chỉ đổi `.env`. Chỉ xóa ba rule mạng theo comment trong tài liệu routing; không import lại toàn bộ router để rollback ứng dụng.
