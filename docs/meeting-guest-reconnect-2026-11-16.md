# Khách mời và reconnect có phạm vi — 16/11/2026

## Quy tắc người quản trị đã xác nhận

- Đại biểu: hoàn tất biểu mẫu điểm danh, rồi bấm Kết nối mới được cấp Internet.
- Khách: được chủ động chọn “Tiếp tục với tư cách khách mời” không cần nhập thông tin, rồi bấm Kết nối. Hiển thị nhóm **Khách mời**, không coi là chưa hoàn tất và không cộng vào số đại biểu.
- Chưa xác thực: chưa có bản ghi điểm danh và chưa có xác nhận khách của phiên hiện tại. Quyền native từ NXBST-2026 không thay thế hai bước xác nhận trên.
- Không kick hay thu hồi quyền của người đã điểm danh hoặc khách hợp lệ; không đổi cấu hình phiên họp, AP, radio, gateway hay DHCP.

## Cách xử lý

### Cấp mạng

Bổ sung `meeting-admission.ts` kiểm tra trong MAC lease ở lớp `authorizeTimedGuest` và ngay trước native RPC. Bổ sung `isGuest` tách biệt với bản ghi registration trong runtime; connect/login/worker áp dụng cùng quy tắc. Portal không dùng exemption để bỏ qua xác nhận của WiFi phòng họp. Resume chỉ áp dụng cho người đã có admission hợp lệ.

Khách chỉ được xác nhận qua endpoint có signed context và kiểm tra nguồn IP/MAC. Lưu lựa chọn khách theo session/MAC vào `SystemSetting`, đồng thời giữ tương thích xác nhận Redis hiện hành. Không gán khách tự động cho mọi MAC chưa đăng ký và không tạo điểm danh giả.

`meeting-guests.ts` lưu role khách với thời hạn; việc lựa chọn khách không gọi API cấp Internet. Native grant vẫn đi qua thao tác Kết nối và kiểm tra association hiện tại.

### Hiển thị quản trị

Monitor tiếp tục ghi nhận association của khách. `attendanceSessionView` chia dữ liệu thành `guestClients` và `unregisteredClients`, loại khách và người đã đăng ký khỏi pending; thống kê khách riêng. Giao diện có bảng Khách mời với MAC/IP/AP và thông tin association. “Đang kết nối WiFi” là bằng chứng association, không phải phép đo Internet từ điện thoại.

Lựa chọn khách được lưu để không biến trở lại thành pending chỉ vì TTL Redis, đổi AP hoặc refresh trang. Quyền admission chỉ có hiệu lực trong đúng phiên và thời hạn đã xác nhận.

### Reconnect và quyền mang từ NXBST-2026

Guard chỉ xem hai AP T11 và phiên chiều, xác minh station trực tiếp, đúng guest VAP/WLAN, giữ MAC lease và kiểm tra lại registration/guest admission trước mỗi bước ghi. Khách hợp lệ và người đã đăng ký được bỏ qua. Nudge theo batch một lần cho danh sách pending đã chụp; không kick lặp theo mỗi chu kỳ.

Lúc 14:42: dữ liệu mới có 11 dòng chưa đăng ký, trong đó 3 là khách hợp lệ, còn 8 MAC cần xử lý. Đã hoàn tất thu hồi/cache cleanup nếu có và nudge riêng 8 MAC này. Lượt guard ghi nhận 64 admission hợp lệ được bảo vệ. Số 17 trên ảnh là ảnh chụp trước đó, không phải căn cứ kick mù 17 MAC.

Khôi phục phân loại của 6 MAC đã có bằng chứng explicit guest choice trong đợt audit trước; chỉ ghi metadata theo thời điểm consent cũ, không tự cấp native grant hay kéo dài thời hạn consent cũ.

## Triển khai

Build riêng từ image backend và frontend đang chạy, giữ schema cũ tương thích DB và thay đổi CMS đã triển khai. Không dùng toàn bộ workspace đang có thay đổi Prisma chưa áp dụng. Giữ nguyên bí mật ký token và trạng thái Redis/DB. Compiler/TypeScript được chạy trong production build; không chạy tải đồng thời lên hệ thống đang họp.

Backend được thay từng bước sau readiness ở cổng dự phòng. Việc restart ứng dụng web không reset native guest grant hoặc khởi động lại AP/gateway; request web trong thời điểm chuyển tiến trình có thể cần thử lại. Không cam kết tuyệt đối không có khoảng gián đoạn request web.

## Giới hạn kỹ thuật

Dùng chung gateway không tự phân tách quyền guest theo SSID. Guard thu hồi quyền mang sang sau khi có bằng chứng association ở phòng họp; đây là biện pháp có độ trễ quan sát. Muốn loại bỏ hoàn toàn khoảng hở giữa hai SSID cần đánh giá/tách phạm vi enforcement trên gateway/controller ngoài giờ họp.

Không thể cam kết iOS/Android luôn tự mở popup khi chưa thử trên điện thoại thực. Việc nudge và thu hồi quyền cũ nhằm kích hoạt lại captive detection; truy cập Internet phải bị chặn nếu thiếu admission của phiên. Không xóa lease DHCP chung để ép popup trong lúc họp.

## Kiểm tra bản API cuối ở cổng dự phòng

Ảnh chụp dữ liệu thực: phiên ACTIVE, 95 registration, 7 khách mời, 6 thiết bị chưa xác thực. Giao của tập khách và tập chưa hoàn tất bằng rỗng. Đây là số tại thời điểm đọc và sẽ thay đổi khi thiết bị đến/rời hoặc người dùng chọn vai trò. Bản API mới không tự biến các MAC thiếu điểm danh thành khách.

## Trạng thái triển khai cuối

Frontend đã được thay và chạy từ `wifimarketing:meeting-guests-ui-final-20261116`. Backend cuối dùng `wifimarketing:meeting-stable-absence-20261116`, kế thừa đầy đủ luồng khách và bổ sung sửa timer vắng. Image được lưu vào BACKEND_IMAGE/FRONTEND_IMAGE trong .env, giữ nguyên các secret. Các container readiness và tệp env tạm đã được xóa. Bộ guard riêng vẫn bảo vệ registration và guest admission; không thực hiện kick lặp cho batch 8 MAC đã xử lý.
