# WiFi phòng họp tầng 11 — 11/11/2026

## Chính sách được chốt

Một phiên READY/ACTIVE quản lý hai AP phòng họp; phiên nháp không tác động WiFi. Bật luồng WiFi ngay khi tạo phiên mở, cho đăng ký sớm nhưng chỉ tính thời lượng từ giờ họp đã đặt. Kết thúc thủ công hoặc hết giờ phải chốt điểm danh, khôi phục NXBST-2026 trên HL-T11/Trưng Bày, tắt WIFI PHÒNG HỌP và dọn quyền của buổi họp. Không thay lịch 13:30/00:59 hoặc cấu hình các tầng khác.

## Phạm vi và phục hồi

- Room APs: a4:f8:ff:32:c5:58, a4:f8:ff:32:b4:b7.
- AP tạm ngừng NXBST-2026: a4:f8:ff:32:d0:b0, 70:a7:41:eb:a1:49.
- Dùng AP groups do hệ thống quản lý, không tắt NXBST-2026 toàn site. Các SSID khác và thành viên ngoài phạm vi được giữ nguyên.
- Ownership v2 lưu snapshot trước mọi chuyển đổi, có prepared/active/restoring, lịch sử consentOwners và giới hạn ba lần thử kích hoạt sau rollback. Không dùng snapshot v1 để ghi cấu hình v2.
- Bật WiFi họp và đọc VAP có dấu thời gian mới trước khi loại mạng thường ngày. Khôi phục mạng thường ngày và đọc VAP trước khi tắt mạng họp. Lỗi chứng cứ trong buổi họp đang hoạt động chỉ làm trạng thái mất xác nhận; không tự tắt WiFi của buổi họp.
- Portal được kiểm tra tại ranh giới kích hoạt, kể cả sau rollback/restart. Recovery không phụ thuộc Portal còn sẵn sàng.
- Durable cleanup queue được lưu trước khi xóa ownership; cleanup khóa theo site/MAC, xác minh phiên đã kết thúc và native grant đã thu hồi, không chạm ledger đã đổi sang chiến dịch thường ngày. Không kick/block/pulse máy khách.
- Gia hạn có chứng cứ AP/native cho consent hợp lệ sắp hết hạn trong cuộc họp dài, giữ authorizedAt/epoch, giới hạn từng lượt 4 MAC và tối đa 240 phút tới hạn họp.

## RF đã áp dụng ngoài phiên họp

AP phòng họp 1: kênh 36; AP phòng họp 2: kênh 44. Cả hai 5 GHz / 20 MHz / 12 dBm, tắt Minimum RSSI trên cả hai radio. Đọc VAP thực xác nhận Management/WFH đang RUN trên kênh mới và không còn VAP WIFI PHÒNG HỌP lúc không có phiên. RF snapshot riêng được lưu trong .tmp/meeting-t11-20261111/rf-before.json (không công khai thông tin quản trị).

Không đổi RF theo mỗi lần họp. Mục tiêu khảo sát hiện trường RSSI khoảng -67 dBm trở lên/SNR >=25 dB cần đo bằng máy tại cửa và các vị trí ghế; không xem cấu hình Controller là bằng chứng phủ sóng.

## Báo cáo và giao diện

Filename có tên buổi họp tiếng Việt, ngày bắt đầu theo Việt Nam, header UTF-8 và ASCII fallback; frontend không ghi đè bằng ID. Bốn trang: Điểm danh, Chi tiết kỹ thuật, Lịch sử ra vào, Nhật ký. Giữ các phép tính thời gian, giải lao, trạng thái chưa xác định và bảo vệ công thức.

API bổ sung wifiStatus có chủ sở hữu và độ mới; giao diện chờ AP xác nhận và cảnh báo người đang bám NXBST tầng 11 cần kết nối lại khi bắt đầu họp. READY có thể kết thúc trực tiếp. Không cho xóa phiên còn sở hữu WiFi/cleanup/native grant.

## Nghiệm thu

Kết quả build, unit/integration, ba vòng canary và lượt thử thiết bị thật sẽ được ghi vào outputs/meeting-wifi-t11-2026-11-11-verification.json. Phân biệt rõ kiểm chứng Controller/VAP với thử Portal/Internet/roaming đầu cuối.

## Triển khai và kiểm chứng ngày 11/11

- Build production `wifimarketing:meeting-t11-final-20261111` đã chạy ở frontend/backend; `/portal` trả HTTP 200. Reset chiều 13:30 và reset đêm 00:59 được giữ nguyên.
- Sau lần canary đầu, worker mới đọc lại snapshot JSONB theo thứ tự khóa ổn định, tự khôi phục NXBST-2026 trên HL-T11/Trưng Bày, tắt WIFI PHÒNG HỌP và dọn ownership. Không còn cleanup queue chờ.
- Đã tạo canary thứ hai. Trạng thái `ACTIVE`; Controller xác nhận `WIFI PHÒNG HỌP` VAP RUN trên cả hai AP phòng họp. WLAN NXBST-2026 vẫn bật toàn site và không phát tại đúng hai AP tạm ngưng. Mẫu 4 đã xuất bản, form điểm danh có sẵn.
- 26 file kiểm thử liên quan chạy đạt 345 test; `tsc --noEmit` và production build đạt.
- Lượt thử thiết bị thật — Portal tự mở, điểm danh, Internet và roaming — đang chờ người vận hành thử trực tiếp trên T11. Kết quả RSSI/SNR tại cửa và các vị trí ghế cũng cần đo tại chỗ.

Bằng chứng theo từng AP, phiên canary và thời điểm được ghi trong `outputs/meeting-wifi-t11-2026-11-11-verification.json`.
