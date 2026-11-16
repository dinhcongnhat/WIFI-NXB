# Bố cục Excel điểm danh — 16/11/2026

- Bỏ freeze panes trên mọi tab; không cố định hàng hoặc cột.
- Sheet Điểm danh bắt đầu bằng header ở hàng 1, theo cách trình bày bảng của Chi tiết kỹ thuật. Chỉ giữ mã định danh khi là thông tin khác họ tên; dữ liệu định danh gốc vẫn có tại Chi tiết kỹ thuật.
- Độ rộng cột chính theo nội dung, STT 7 ký tự, họ tên 28, đơn vị 32, mốc thời gian 24; nội dung dài xuống dòng. Không tính tiêu đề gộp vào auto-fit của các sheet nhật ký.
- Thông tin tên họp, lịch, WiFi/AP, ngưỡng vắng, giải lao, trạng thái tạm/chốt và thời điểm xuất chuyển sang tab Thông tin buổi họp. Giữ bốn tab dữ liệu hiện có và bộ lọc.
- Giữ số liệu, logic hiện diện, tên AP, chống formula injection và giờ Việt Nam. File mẫu là ảnh chụp phiên chiều đang diễn ra, không phải số liệu chốt.

Đã tạo artifacts/diem-danh-2026-11-16.xlsx từ dữ liệu thực. Kiểm tra cấu trúc XLSX: bảng chính 9 cột, không còn hai cột họ tên; cả 5 tab không có frozen pane; không có công thức trong file. Production build và TypeScript hoàn tất. Backend triển khai từ image attendance-excel-20261116 kế thừa bản sửa guest/presence đang chạy, chỉ thay module xuất Excel; health công khai HTTP 200. Không sửa phiên, AP/gateway hay cấp/thu hồi quyền mạng.
