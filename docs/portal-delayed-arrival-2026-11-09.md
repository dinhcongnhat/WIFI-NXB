# Portal khi chuyển tầng trước xác thực và thức dậy sau reset

Ngày 2026-11-09, giờ vận hành Asia/Ho_Chi_Minh (UTC+7).

## Nguyên nhân và thay đổi

API dựng Portal trước đây chọn AP trong URL callback. Bước cấp quyền đã có thể tìm AP mới bằng chứng cứ radio, nhưng bước chọn cấu hình trang và ký phiên vẫn có thể giữ AP cũ. Hai bài kiểm tra tái hiện việc URL T1 tiếp tục trả AP T1 khi thiết bị thực tế ở AP khác; trường hợp Controller chưa liệt kê thiết bị cũng tái hiện lỗi này.

`inspectUnifiPortal` thêm chế độ đối soát vị trí trước khi dựng trang. API `/api/portal` dùng chứng cứ hostapd mới, kiểm tra SSH pin và WLAN thuộc chiến dịch để chọn AP hiện tại. URL, Controller và chỉ mục radio chỉ giúp tìm ứng viên; không tự chứng minh quyền truy cập. Cấu hình, yêu cầu điểm danh và chữ ký phiên đều dùng AP đã đối soát. Nếu chưa có bằng chứng, trang tiếp tục chờ có giới hạn. DHCP không phải bằng chứng đã xác thực.

Khi bấm kết nối, hệ thống vẫn kiểm tra lại dưới khóa MAC. Nếu AP thay đổi trong thời gian người dùng xem trang, chỉ giữ xác thực khi toàn bộ điều kiện đã ký còn giống nhau. Thay đổi chiến dịch, điểm danh hoặc epoch reset phải tải lại trang với điều kiện mới. Không cấp quyền trước khi có thao tác xác thực hợp lệ; phiên đã xác thực còn hạn vẫn theo cơ chế nối tiếp hiện hành.

Trang `/wifi` và `/portal` kiểm tra lại khi chuyển từ ẩn sang hiển thị, có sự kiện online hoặc được khôi phục từ bộ nhớ lịch sử trình duyệt. Các sự kiện trùng trong một giây được gộp. Lượt tải cũ được hủy khi bắt đầu lượt mới, tránh giữ trang chờ/token trước reset khi điện thoại thức dậy.

Không thay công suất, RSSI, kênh, SSID, DHCP, deadline phiên hoặc lịch reset. Không chạy thêm lượt ngắt thiết bị trong thay đổi này.

## Kiểm chứng trước triển khai

- Hai tình huống dựng trang sai AP thất bại trước sửa, qua sau sửa.
- Kiểm tra URL AP cũ → radio AP mới → dựng đúng trang → bấm kết nối và cấp quyền AP mới.
- Kiểm tra Controller thiếu thiết bị nhưng chỉ mục radio tìm được AP mới; vẫn cần đọc trực tiếp radio.
- Kiểm tra chọn yêu cầu điểm danh của phòng đích trước xác thực.
- Kiểm tra trang mở 12:55, thức dậy 13:02 tại AP khác: token cũ yêu cầu tải lại; trang mới nhận epoch sau reset; chỉ cấp quyền sau xác thực mới.
- Kiểm tra sự kiện thức dậy/online/khôi phục và việc gỡ listener khi hủy trang.
- Bộ hồi quy 65 tệp, 812 kiểm tra; TypeScript và build phải được xác nhận trước triển khai. Kết quả triển khai và HTTP thật ghi trong `outputs/portal-delayed-arrival-2026-11-09-verification.json`.

Đối soát trực tiếp lúc 12:22:53: 72 AP guest online, T2‑204 ở 192.168.0.34, T4‑404 ở 192.168.0.52; không thấy trùng IP quản trị trong danh sách AP online. DHCP 192.168.0.0/22, gateway 192.168.0.1, Option 114 ép gửi HTTPS `/api/captive`, external Portal HTTP còn bật. Mốc reset tiếp theo 13:00. Một lượt observer có 71 AP đọc thành công/1 lỗi tạm thời; prewarm cùng thời điểm 72/72, 0 lỗi. Worker reset có 11 bản ghi lịch sử bị chặn bởi kiểm tra phạm vi, không được gọi tổng thể là healthy.

## Giới hạn và nghiệm thu

Máy chủ không thể bắt buộc mọi iOS/Android tự mở cửa sổ khi người dùng đánh thức máy hay mở ứng dụng HTTPS bất kỳ. Hệ điều hành quyết định kiểm tra và mở Portal. Giữ đồng thời API captive qua Option 114 và chuyển hướng HTTP; API captive vẫn cần HTTPS hợp lệ. Có thể mở `https://wifi.nxbctqg.net/wifi` nếu hệ điều hành chỉ hiện thông báo đăng nhập.

Cần nghiệm thu thật T1 → T5 trước xác thực, T1 → phòng 204, và điện thoại ngủ qua 13:00 → mở máy → xác thực. Kiểm tra tự động và HTTP phía máy chủ không chứng minh cửa sổ đã xuất hiện trên điện thoại. Không hứa phủ sóng tới AP gần nhất theo khoảng cách: thiết bị chọn AP, còn Portal đối soát AP thiết bị thực sự đang kết nối.
