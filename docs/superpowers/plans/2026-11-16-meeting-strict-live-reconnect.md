# Bắt buộc điểm danh và reconnect có phạm vi khi đang họp

Mục tiêu: mọi client WIFI PHÒNG HỌP hoàn tất điểm danh trước khi được mở mạng; quyền NXBST-2026 không thay thế. Không thay đổi phiên, AP/radio, DHCP, gateway hoặc quyền của client đã đăng ký.

1. Đối chiếu DB đăng ký với association trực tiếp hai AP; chụp danh sách chưa đăng ký để nudge đúng nhóm được yêu cầu.
2. Sửa trên bản source của image đang phục vụ: runtime strict, API connect/login/skip, API portal exemption/resume, chặn tại authorizeTimedGuest và authorizeUnifiPortal. Giữ schema đang chạy; không áp dụng schema host đang thay đổi.
3. Ẩn nút khách cho meeting room ở frontend; giữ các thay đổi CMS của image frontend hiện tại. Build hai image riêng, compiler/build kiểm tra tương thích. Không chạy tải lên AP hay thêm/chạy test suite trong phiên họp.
4. Khởi động image mới ở cổng dự phòng với worker tắt để xác nhận readiness; thay ứng dụng lần lượt, lưu image cũ để rollback. Giữ nguyên bí mật ký token, DB và Redis để không làm mất consent/phiên đăng nhập.
5. Mở rộng guard cho danh sách client chưa đăng ký đã chụp: lấy MAC lease, đọc lại registration và association, thu hồi quyền không hợp lệ nếu có, purge cache MAC, deauth đúng VAP một lần. Không kick lặp lại theo chu kỳ.
6. Đối chiếu native grant, AP forwarding, health ứng dụng và trạng thái phiên sau triển khai. Báo rõ không thể cam kết popup của hệ điều hành trên mọi điện thoại khi chưa có thử nghiệm trực tiếp; quyền mạng phải được chặn cho đến khi điểm danh.

## Yêu cầu bổ sung đã xác nhận

Khách được chọn Tiếp tục với tư cách khách mời không cần nhập thông tin, sau đó bấm kết nối. Tư cách khách được lưu theo đúng phiên/MAC từ endpoint đã xác minh chữ ký và nguồn mạng; hiển thị nhóm Khách mời riêng, không tính đại biểu và không kick. Chỉ client không có registration lẫn xác nhận khách mới cần kick/reconnect hoặc thu hồi quyền mang từ NXBST-2026. Bản build strict cấm mọi guest được thay bằng bản hỗ trợ ngoại lệ khách này, không triển khai bản strict cũ.
