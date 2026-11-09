# Đồng bộ mẫu chiến dịch với External Portal — 02/11/2026

## Nguyên nhân và trạng thái thực tế

Chiến dịch TEST, SSID MARKETING, site default gắn Mẫu 2 đã xuất bản. Controller hiện tại là kết nối UniFi mặc định, phiên bản 10.6.109. Site mới có `portal_enabled=true`, `auth=none`, chưa đặt `custom_ip`. AP T2 - 202 trả chuyển hướng về cổng 8880 của portal tích hợp UniFi.

Worker cũ chỉ kiểm tra portal đã được cấu hình External Portal hay chưa, không tự khởi tạo cấu hình trên site mới. Ngoài ra, MARKETING đã có `is_guest=true` thủ công, trong khi worker cũ bỏ qua SSID guest chưa có ownership. Vì vậy chọn mẫu và lưu chiến dịch không hoàn tất kết nối portal ứng dụng.

## Thay đổi

- Khi có chiến dịch hiệu lực, mẫu đã xuất bản và SSID mở khớp, worker khởi tạo External Portal của site: `auth=custom`, `custom_ip=192.168.1.253`, cùng ngoại lệ truy cập địa chỉ portal nội bộ và tên miền ứng dụng. Dải IPv4 DNS công khai được đồng bộ bởi cơ chế walled-garden hiện có.
- Đọc lại cấu hình trước khi coi portal sẵn sàng. Mọi ghi cấu hình nằm trong Redis lease hiện có.
- Không thay portal do dịch vụ khác quản lý hoặc thay portal toàn site khi có SSID guest không thuộc chiến dịch/quyền quản lý.
- Tiếp nhận SSID đã bật guest khi đúng chiến dịch lựa chọn và site đã được xác minh thuộc External Portal ứng dụng. Khi chiến dịch hết hiệu lực/xóa, SSID này trở về truy cập trực tiếp theo chính sách quản lý chiến dịch.
- API tạo/sửa chiến dịch yêu cầu chạy đồng bộ sau khi lưu. Phản hồi phân biệt lưu dữ liệu với portal đã sẵn sàng (`portalSync`); giao diện cảnh báo nếu portal còn chờ, tránh báo thành công như thể toàn bộ thiết lập đã hoàn tất.
- Giữ nguyên lựa chọn mẫu; không thay layout, gate hoặc redirect của chiến dịch.

## Xác minh đã thực hiện

127 kiểm thử chức năng liên quan đạt. Các kiểm thử trình duyệt ban đầu cho tạo chiến dịch (ready/pending), Reset và luồng kết nối đạt 10/10.

Sau triển khai lần đầu:

- Site default: `auth=custom`, `custom_ip=192.168.1.253`, portal enabled, domain và hai A record của portal được cho phép trước xác thực.
- Cấu hình WLAN trước/sau giữ nguyên. Chỉ ghi guest-access của site và ownership ứng dụng.
- AP T2 - 202 đổi chuyển hướng từ cổng 8880 sang cổng 80, đường `/guest/s/default/`.
- Ứng dụng có ownership đúng WLAN MARKETING.
- API nội bộ và công khai đều trả HTTP 200, đúng template ID, campaign ID và published revision của Mẫu 2.
- Trình duyệt mở portal production hiển thị Mẫu 2, màn đầu là video_gate theo mẫu đã xuất bản, không có trang UniFi Guest Hotspot, không có lỗi JavaScript. Đây là kiểm tra render với MAC kiểm thử chưa liên kết; không gọi cấp quyền và không thay thế thử nghiệm kết nối WiFi vật lý.

Có ownership/ledger lịch sử của site cũ còn được giữ lại, nên trạng thái tổng thể có thể vẫn needs-attention; riêng site default đã ready, unreadySites và portalSetupFailures bằng 0. Không xóa các bản ghi lịch sử hoặc đụng cấu hình site cũ trong lượt xử lý này.

Image triển khai: `wifimarketing:campaign-portal-auto-20261102`. Không sửa MikroTik, PPPoE, bridge hoặc DHCP; không Reset các thiết bị đang dùng WiFi để thử.

## Bản build cuối và nghiệm thu ứng dụng

- 11/11 kiểm thử trình duyệt trên build cuối đạt, bổ sung trường hợp sửa chiến dịch báo portal chưa đồng bộ.
- Đã triển khai lại backend/frontend bằng image cuối; SHA-256 của cả bảy file thay đổi khớp với workspace, gồm các đường dẫn động tạo/sửa chiến dịch.
- Xác minh lại API nội bộ và công khai trả đúng revision Mẫu 2 sau lần triển khai cuối.
- Kiểm thử render chỉ đọc, dùng MAC kiểm thử chưa liên kết. Chưa có xác nhận mới từ điện thoại qua WiFi MARKETING sau thay đổi này.
