# Trạng thái tải và kết nối captive portal — 02/11/2026

Portal có màn hình chung với thanh trạng thái và dòng **Powered by NXBCTQGST**, dùng cho:

- Fallback ban đầu và khi đọc mẫu chiến dịch từ API. Việc tải bắt đầu ngay, không thêm thời gian chờ để chạy thanh.
- Ngay sau thao tác **Kết nối ngay**, trong lúc điều hướng tới API xác thực. Hủy polling portal nền để tránh thay màn hình kết nối bằng lỗi cũ.
- Phản hồi HTTP 202 khi điểm phát chưa xác nhận quyền Internet. HTML và CSS hoạt động cả khi không có JavaScript; giữ kiểm tra lại bằng meta refresh và giới hạn chờ hiện hành.

Thanh trạng thái biểu thị đang xử lý, không hiển thị phần trăm hoặc xác nhận thành công giả. Sau 12 giây, màn hình React bổ sung thông tin chờ lâu; ở bước kết nối có liên kết mở lại portal. Khi hết hạn xác minh, phản hồi HTTP 408 dừng thanh trạng thái và hiển thị hướng dẫn phục hồi. Chỉ sau xác nhận quyền truy cập, API trả HTTP 302 trực tiếp tới URL đích đã cấu hình.

Giao diện không phụ thuộc hình ảnh, font hoặc thư viện từ bên ngoài. Chuyển động dùng transform, hỗ trợ prefers-reduced-motion. Trình đọc màn hình có trạng thái aria-live và progressbar không gán phần trăm giả.

Phạm vi: giao diện portal và trang chờ HTTP. Không thay đổi DHCP, PPPoE, bridge, interface, cấu hình WLAN hoặc quyền truy cập Internet.

## Kiểm chứng

- Unit: portal-progress, portal-success, campaign-hotspot-portal, renderer-runtime, renderer.
- Trình duyệt: portal-connect và portal-pending; gồm tải landing có độ trễ, kết nối một lần, chuyển hướng trực tiếp, chờ xác thực không có JavaScript, giảm chuyển động, lỗi tạm thời và giới hạn chờ.

## Kết quả triển khai

- 65 unit tests và 12 kiểm thử trình duyệt đều đạt; build production hoàn tất và 4 file nguồn trong image khớp SHA-256 với workspace.
- Frontend và backend đã chạy image `wifimarketing:portal-progress-20261102` lúc khoảng 16:24 ngày 02/11/2026 (UTC+7).
- Kiểm tra HTTP cả cổng 3000, 3001 và domain công khai đều trả 200, chứa branding trong HTML ban đầu.
- Kiểm tra trình duyệt công khai ở 390 × 844: thấy thanh trạng thái, sau đó hiển thị mẫu chiến dịch hiện hành (Mẫu 2, bước video_gate); không có lỗi JavaScript, không hiện portal UniFi mặc định. Không gửi yêu cầu cấp quyền hay ngắt thiết bị để kiểm thử này.
- Việc bấm xác thực và chuyển hướng được kiểm tra tự động với controller/API mô phỏng. Chưa thực hiện lại một phiên xác thực trên điện thoại thật sau bản cập nhật giao diện này.
