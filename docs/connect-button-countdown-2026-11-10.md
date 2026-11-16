# Đếm ngược xem quảng cáo trên nút kết nối

## Cách dùng trong CMS

Tải lại trang CMS sau khi cập nhật ứng dụng. Chọn **Nút kết nối WiFi** trên canvas, rồi trong **Thuộc tính**:

1. Bật **Bật chế độ đếm ngược xem quảng cáo**.
2. Đặt **Thời gian chờ (giây)**; mặc định 5, cho phép số nguyên 1–300.
3. Sửa **Chữ khi đang đếm ngược**, ví dụ `Bỏ qua quảng cáo sau {seconds}s`. `{seconds}` được thay bằng số giây còn lại. Nếu không dùng biến này, nút thêm `(5s)`, `(4s)`… phía sau để vẫn nhìn thấy thời gian.
4. Sửa **Nhãn nút (Text)** để chọn chữ xuất hiện khi hết giờ, ví dụ `Kết nối ngay`.
5. Lưu và **Xuất bản** mẫu. Nếu cần giống nhau trên Mobile/Tablet/PC, bật đồng bộ nội dung của CMS hoặc cấu hình từng biến thể.

Tùy chọn có trong cả CMS hiện tại và trình soạn mẫu cũ. Thiết lập đếm ngược được lưu theo từng nút, đồng bộ nội dung mà không đổi kích thước/vị trí riêng của từng thiết bị. Không tự bật trên các bản mẫu đang xuất bản; không sửa nội dung hay phiên bản mẫu trong database khi triển khai ứng dụng.

## Cách hoạt động

Khi màn hình kết nối thực sự xuất hiện và các bước bắt buộc đã hoàn tất, nút bắt đầu đếm ngược và bị khóa. Nếu có yêu cầu số điện thoại/đồng ý điều khoản, chưa đủ dữ liệu thì chưa bắt đầu cấp quyền. Video/điểm danh/thông báo vẫn hoàn tất theo luồng hiện hữu trước khi đến màn hình kết nối.

Trong lúc chờ, client gửi POST chuẩn bị kết nối. Backend xác nhận nút đó thực sự bật đếm ngược trong **đúng mẫu đã xuất bản của thiết bị**, rồi dùng durable attempt/worker có sẵn. Chỉ nút được bật mới chọn đường chuẩn bị này; danh sách MAC canary và cờ môi trường hiện hữu không bị thay đổi. Worker vẫn giữ khóa MAC, kiểm tra DHCP, consent, Reset epoch và chứng thực AP/forwarding như trước.

Nhiều nút trên cùng trang dùng chung một lượt chuẩn bị nếu cùng phiên, MAC và thông tin nhập. Phân biệt ID của từng nút không tạo thêm grant. Lượt lỗi có thể thử lại; đổi phiên hoặc rời trang sẽ hủy công việc phía trình duyệt. Không có thao tác revoke/kick để hủy việc chuẩn bị đã được backend chấp nhận.

Hết giờ không tự chuyển trang. Khi khách bấm nút, nếu đã có attempt được xác nhận, trình duyệt mở endpoint status chỉ đọc với attempt ID và phiên có chữ ký. Server kiểm tra Reset epoch mới nhất rồi HTTP redirect tới trang đích; không chạy lại DHCP, SSH AP, cấp quyền hoặc tiêu thụ thêm lượt luân phiên trang đích. Không dùng URL lưu sẵn để vượt qua Reset xảy ra trong lúc xem quảng cáo.

Kết quả chuẩn bị chỉ được giữ ngắn hạn trong bộ nhớ trang (15 giây). Với quảng cáo dài hơn 10 giây, xác thực bắt đầu trong 10 giây cuối để kết quả còn mới khi hết giờ. Nếu khách để trang quá lâu, lần bấm sau xác minh lại thay vì dùng bằng chứng cũ.

Nếu AP chưa xác nhận sau thời gian đặt, nút được mở nhưng lần bấm tiếp tục hiển thị tiến trình của cùng attempt; không báo Internet sẵn sàng giả. Trên triển khai không bật durable worker, client vẫn có thể chuẩn bị đồng bộ và dùng đường xác minh đầy đủ khi bấm; đường chuyển nhanh có kiểm tra epoch cần durable worker, đã bật trên hệ thống này.

Chế độ soạn thảo giữ nguyên số giây để dễ thiết kế; xem trước chỉ mô phỏng bộ đếm/nút, không gọi cấp quyền thật. Chế độ này chủ đích mở Internet trước lần bấm cuối; bộ đếm khóa giao diện, không phải hàng rào mạng bắt buộc xem quảng cáo. Trình duyệt captive của một số điện thoại có thể tự đóng khi hệ điều hành phát hiện đã có Internet; chưa nghiệm thu hành vi đó trên điện thoại thật.

## Kiểm tra

- 1.532 kiểm thử logic qua, 11 bỏ qua theo điều kiện môi trường; container không mạng, không `.env` production.
- 20 kiểm thử Playwright qua, gồm đếm ngược đúng 5 giây, thời gian tùy chỉnh, nhiều nút dùng chung admission, phone/terms, chờ AP, Reset trước chuyển hướng, lưu/tải lại CMS, mô phỏng và hồi quy kết nối/bố cục 320/390 px. API được mock, trang đích dùng HTTP server cục bộ; không tạo consent giả trên LAN production.
- Typecheck và build production qua; 49 trang được sinh thành công. Ba ca trình duyệt chạy lại trên chính image production (chuẩn bị/chuyển hướng, CMS, mô phỏng) đều qua.
- Kiểm thử bố cục cũ còn kỳ vọng phần trăm giả 9x%; đã đổi sang kiểm tra trạng thái chờ không xác định, giữ toàn bộ kiểm tra kích thước và vị trí của nút/thanh tiến trình.
- Một bài kiểm thử timeout transport có lỗi ở lần chạy giới hạn một CPU; chạy lại riêng và toàn bộ suite cuối đều qua. Không đổi mã transport để làm bài kiểm thử xanh; chưa khẳng định căn nguyên lần timeout đó.

## Triển khai

Đã triển khai image `wifimarketing:connect-countdown-20261110` vào khoảng **16:40 giờ Việt Nam, ngày 10/11/2026**. Chỉ thay backend/frontend bằng `docker compose up -d --no-deps --timeout 60`. Không chạy migration, không sửa `.env`, không bật tính năng trên mẫu đã xuất bản, không thay cấu hình router/controller/AP và không khởi động lại database, Redis, hotspot entry hoặc proxy. Chỉ 15 file source của tính năng này khác image trước khi triển khai.

Snapshot controller chỉ đọc lúc 16:40:02 và 16:41:03 giờ Việt Nam xác nhận 129/129 quyền guest native vẫn còn và không đổi thời hạn. Hash WLAN, guest access và 4 bản ghi policy/Reset giữ nguyên. Portal công khai HTTPS HTTP 200; status thiếu chữ ký HTTP 403. Bằng chứng này là đối chiếu quyền trên controller, không thay cho đo liên tục Internet trên từng điện thoại.

Tiến trình dev và production preview riêng đã được dừng/xóa sau kiểm tra; bản sao env dùng cho kiểm tra đã được xóa. Báo cáo không chứa MAC hay credential: `outputs/connect-countdown-2026-11-10-verification.json`.

## Hoàn tác

Không có migration. Hoàn tác ứng dụng về bản trước bằng:

```bash
APP_IMAGE=wifimarketing:portal-latency-20261110 docker compose -f docker-compose.yml up -d --no-deps --timeout 60 backend frontend
```

Không restore DB, không xóa attempt, DHCP lease hoặc Reset epoch. Bản trước bỏ qua các trường đếm ngược và giữ nút kết nối thủ công; worker vẫn hiểu các attempt đã được nhận.
