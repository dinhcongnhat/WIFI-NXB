# Chính sách phiên, điểm danh phòng họp và portal — 03/11/2026

## Yêu cầu đã xác nhận

- Phiên làm việc dùng lịch **00:59 và 13:00 giờ Việt Nam** (người dùng chọn 00:59, không phải 01:00). Bật/tắt tại hộp chính sách phiên của chiến dịch. Khi tắt, giữ thời hạn theo số phút. Độ trễ thực thi được mô tả bên dưới.
- Người dùng có thể tiếp tục với tư cách khách mời ở bước điểm danh; không tạo đăng ký điểm danh, chuyển tới portal để kết nối. Các điều kiện video vẫn được kiểm tra độc lập ở máy chủ.
- Điểm danh chỉ hiện khi công tắc buổi họp bật, trong khoảng thời gian họp và đúng SSID/AP đã chỉ định. Buổi họp mới mặc định WIFI PHÒNG HỌP, hai AP PHÒNG HỌP T11 - 2 / PHÒNG HỌP T11 - 1; bỏ chọn AP thủ công.
- Trong buổi họp, hai AP phòng họp phát WIFI PHÒNG HỌP, tạm ngừng NXBCTQGST; kết thúc thì khôi phục. Giữ thành viên các AP khác và các cấu hình mạng khác.
- Bỏ màn hình loading ban đầu. Bấm kết nối hiển thị % ước tính nhanh ngay trong portal; thành công mới chuyển URL đích.

## Điều kiện hiện trường

Ngày 03/11, controller default có hai AP đúng tên/MAC, đều offline:

- PHÒNG HỌP T11 - 2: a4:f8:ff:32:b4:b7.
- PHÒNG HỌP T11 - 1: a4:f8:ff:32:c5:58.

Chưa có NXBCTQGST trong WLAN controller. Người dùng xác nhận vẫn dùng đúng tên này, không dùng MARKETING thay thế. WLAN phòng họp hiện có tên thực `WIFI PHÒNG HỌP ` (dấu cách cuối); xử lý so sánh đã chuẩn hóa khoảng trắng nhưng vẫn xác minh WLAN ID, site, AP và BSSID.

Chính sách chuyển phát sẽ báo chờ khi thiếu SSID hoặc AP offline. Không tạo mật khẩu/SSID thay thế, không đổi cấu hình MikroTik.

## Cách vận hành và phục hồi

- Phiên làm việc dùng mốc lịch cố định; phiên thường không được gia hạn bằng reconnect. Reset epoch làm token portal cũ không còn hợp lệ. Worker có dấu mốc bền vững, tiếp tục xử lý sau restart và không đá lại người vừa xác thực ở phiên mới.
- Điểm danh có cấu hình riêng từng buổi, bật lại phải có mẫu với bố cục điểm danh đã xuất bản. Không cần bật lại gate hoặc xuất bản lại CMS mỗi buổi: ứng dụng chỉ kích hoạt bản sao bố cục cho đúng phiên/SSID/AP. Buổi cũ giữ phạm vi và hành vi tương thích.
- Khách mời dùng chứng nhận bỏ qua gắn chính xác với phiên ký số; không ghi form hoặc tính thời gian điểm danh. Không cho phép dùng chứng nhận ở phiên/MAC/AP khác.
- Chuyển SSID dùng APgroup do ứng dụng sở hữu, API verified từ frontend UniFi Network 10.6.109: POST/PUT/DELETE `/v2/api/site/{site}/apgroups`, `device_macs`, `ap_group_mode: groups`. Không chỉnh nhóm All APs hoặc nhóm dùng chung. Lưu snapshot trước ghi, kiểm tra lại sau ghi, giữ dữ liệu phục hồi nếu cấu hình đã được quản trị viên đổi giữa chừng.
- Chỉ phát WiFi họp khi portal ngoài, guest policy và quyền sở hữu WLAN đã sẵn sàng; giữ guest policy tới khi phục hồi phát WiFi xong. Có thể chuẩn bị guest policy khi WLAN họp đang tắt, sau đó mới bật phát đúng hai AP. Trạng thái hoạt động chờ hai AP báo VAP họp thực sự RUN, không dựa riêng vào kết quả lưu controller.
- CMS: menu toolbar render ra ngoài vùng bị cắt và giữ trong viewport; hàng URL cho phép input co/wrap để nút Áp dụng nằm trong panel.

## Độ chính xác thời điểm phiên

Worker dùng hạn phiên tuyệt đối và bắt đầu thu hồi/kết nối lại ở lượt chạy đầu tiên tại hoặc sau mốc (chu kỳ khoảng 5 giây, còn phụ thuộc độ trễ controller/AP). TTL gốc UniFi theo phút được làm tròn lên để không tạo khoảng mất Internet trước mốc Reset. Nếu worker không hoạt động, TTL gốc dự phòng có thể kéo dài dưới 60 giây qua mốc, cộng thời gian xử lý controller. Kết quả AP xác nhận sau mốc/epoch cũ bị từ chối, không báo thành công cho phiên đã hết hạn.

## Production và kết quả kiểm tra cuối

- Đã cập nhật riêng backend và frontend lúc khoảng **13:33 ngày 03/11/2026, giờ Việt Nam**; không chạy migration hoặc khởi động lại controller/AP/MikroTik/các dịch vụ dữ liệu.
- Image: `wifimarketing:operations-policies-20261103`, digest `sha256:c6c2723ee5a000e27c34c7f115c993a6f1dfa86dfabdfcce83fddf30a5b51807`. Đối chiếu SHA-256 đủ 44 tệp nguồn thay đổi trong image khớp workspace.
- Build production và TypeScript đạt. Kiểm thử tự động cuối: **741 passed, 7 skipped**; trình duyệt: **43/43 passed**, gồm khách mời cả 5 mẫu, chính sách phiên, form buổi họp, menu CMS, safe area, video/audio và kết nối inline.
- Lượt toàn repo phát hiện 9 lỗi có sẵn ở 5 suite giám sát/adapter/thumbnail; đã tái hiện đúng 9 lỗi đó trên image production cũ `portal-reset-map-20261102`. Kết quả 741 ở trên loại riêng 5 suite baseline này; không tuyên bố toàn bộ repo xanh.
- Health backend, frontend và HTTPS `solutionai.com.vn` đều trả 200. Các API đọc chiến dịch, thời hạn phiên, danh sách buổi họp và trạng thái chuyển WiFi đều trả 200; API phiên trả đúng `00:59`, `13:00`, `Asia/Ho_Chi_Minh`.
- So sánh dữ liệu WLAN và WLAN group trước/sau deploy: không thay đổi. Hiện chưa có buổi họp READY/ACTIVE hoặc snapshot chuyển phát; worker phòng họp ở trạng thái idle.
- Worker phiên còn báo needs-attention do 9 bản ghi hết hạn thuộc controller/site cũ `m5npy6bn`, chiến dịch đã bị xóa. Không tự thu hồi trên controller hiện tại hoặc xóa dấu vết cũ. Ba phiên MARKETING cũ không còn online đang chờ dọn cache AP; các phiên MARKETING hiện online được controller ghi nhận authorized. Đây không phải kết quả nghiệm thu việc Reset thiết bị thật ở bản cập nhật này.
- Chưa nghiệm thu chuyển phát trên hai AP phòng họp: vẫn offline, NXBCTQGST vẫn chưa có trên controller. Kiểm thử logic/adapter dùng fixture; cần kiểm tra hiện trường sau khi đủ điều kiện, không suy ra từ kết quả mô phỏng.

## Cách sử dụng

- Chiến dịch → nút ba chấm → Thời hạn phiên WiFi → bật **Phiên làm việc** → Lưu thời hạn. Mặc định không tự bật chính sách mới cho chiến dịch hiện có.
- Tạo/chỉnh sửa buổi họp → chọn mẫu đã xuất bản, bật/tắt **Điểm danh họp**. Hai AP T11 và SSID phòng họp được cố định; cảnh báo chờ cấu hình hiển thị trên form.
- Nếu cần quay về bản ứng dụng trước, dùng giá trị APP_IMAGE trong bản sao `.env` riêng của đợt triển khai, chỉ recreate backend/frontend. Không phục hồi database hoặc ghi đè cấu hình mạng để rollback ứng dụng.
