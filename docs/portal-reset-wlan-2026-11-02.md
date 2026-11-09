# Lỗi xác thực WLAN sau Reset và cập nhật giao diện — 02/11/2026

## Bằng chứng và nguyên nhân

Controller hiện tại gán WLAN MARKETING ID `6ae84d437fbffde43fb9b435`. AP T2 - 202 trả VAP `id: "3"`, BSSID `a6:f8:ff:10:63:6b`. Bản ghi controller chứa cả `id: "3"` và `wlanconf_id` bằng ID WLAN trên.

Mã cũ so trực tiếp `vap.id` với ID WLAN. Vì thế chứng thực mới bằng AP bị từ chối với `Live AP association does not match the campaign WLAN`; đường reconnect và chọn AP để xóa quyền guest cũng có thể bỏ qua sai WLAN vì ưu tiên id nội bộ.

## Sửa đổi

- Phân biệt slot radio với ID WLAN. Ánh xạ chứng cứ AP mới qua BSSID, SSID và guest WLAN trong controller; không cho phép chỉ khớp tên SSID để cấp quyền. Giữ từ chối sai AP, WLAN khác, BSSID khác, radio dừng và nhiều kết nối không rõ định danh.
- Áp dụng cùng cách nhận diện cho xác thực, phục hồi SSID từ callback, chọn AP để xóa quyền và ngắt radio sau Reset/hết thời gian phiên.
- GET `/api/connect` trả trang phục hồi HTML tiếng Việt khi từ chối quyền; giữ HTTP lỗi và nút mở portal, không biến lỗi thành cấp mạng.
- Loading có thẻ trạng thái, bước xử lý, % ước tính và thương hiệu. % dưới 100 khi còn chờ; không trì hoãn tải hay chuyển hướng để chạy animation. Phản hồi 202 dùng cùng thiết kế và tính lại % qua lần kiểm tra kế tiếp, hoạt động khi không có JavaScript.
- Video gate giữ autoplay phù hợp trình duyệt, có nút phát có tiếng: đặt muted/volume và gọi play ngay trong thao tác chạm; có điều khiển video, tiến trình xem, lỗi tải và phục hồi khi autoplay bị chặn.

Safari/iOS yêu cầu thao tác trực tiếp để bật âm thanh: https://webkit.org/blog/6784/new-video-policies-for-ios/ . Không hứa tự phát tiếng khi chưa chạm. Video mẫu hiện có track audio AAC trong tệp MP4.

Không đổi cấu hình MikroTik, DHCP, bridge, interface hay các SSID khác. Không Reset hàng loạt để thử nghiệm.

## Kết quả kiểm chứng và triển khai

- Tái hiện bằng kiểm thử dữ liệu dạng thật: VAP `id: "3"` kèm `wlanconf_id` toàn cục. Trước sửa, xác thực ném lỗi và reconnect trả `skipped`; sau sửa, cả hai kiểm thử đạt. Bổ sung trường hợp callback thiếu SSID và chọn AP để xóa quyền.
- 125 unit tests / 9 suite đạt; 19 kiểm thử trình duyệt đạt, gồm Reset UI, chuyển hướng, chờ grant không JavaScript, % loading, mobile video có tiếng sau chạm, yêu cầu autoplay bị từ chối và video lỗi.
- Build production thành công. SHA-256 của 10 file thay đổi khớp image.
- Kiểm tra chỉ đọc từ AP T2 - 202 bằng bản sửa: slot `3` ánh xạ đúng WLAN chiến dịch; tại thời điểm kiểm tra có 0 station MARKETING nên chưa thể xác nhận Reset trên điện thoại thật.
- Frontend và backend chạy image `wifimarketing:portal-reset-map-20261102` từ khoảng 17:12 ngày 02/11/2026 (UTC+7).
- Domain công khai và cổng nội bộ trả HTML loading có thương hiệu, trình duyệt 390 × 844 hiển thị % và mẫu Mẫu 2/video gate với nút bật âm thanh; không có lỗi JavaScript. Kiểm tra này không cấp quyền Internet.
- Gửi token không hợp lệ tới GET connect trên backend và domain thật trả HTTP 400 với trang phục hồi HTML tiếng Việt, không còn JSON thô.
- Đã đề nghị người dùng thử lại kết nối, âm thanh và Reset trên thiết bị thật; chờ phản hồi để nghiệm thu radio reconnect/popup ngoài thực tế. Việc kiểm tra bằng trình duyệt tự động không thay thế iPhone captive browser thật.

## Người dùng xác nhận thực tế

Sau khi cập nhật production, người dùng đã thử và xác nhận: **“Có mạng, chuyển hướng và xác thực lại sau Reset được.”** Như vậy luồng kết nối → cấp Internet → chuyển URL đích → Reset → xác thực lại đã được xác nhận trên thiết bị thực tế. Phản hồi này chưa xác nhận riêng chất lượng âm thanh video hoặc chu kỳ hết hạn tự động theo timer.
