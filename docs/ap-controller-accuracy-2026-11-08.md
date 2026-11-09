# Thông tin AP, lưu lượng Controller và giao diện quản lý — 08/11/2026

## Nguyên nhân xác định

- CPU/RAM của Controller hiện tại nằm ở `system-stats`, còn adapter chỉ đọc `system_stats` nên hiện dấu gạch dù nguồn có dữ liệu.
- AP bị lấy tổng byte WiFi (`tx_bytes`/`rx_bytes`) nhưng tốc độ lại rơi về bộ đếm uplink. Phần tổng hợp tiếp tục lấy `Math.max` giữa AP, uplink và tổng client, làm mất ý nghĩa nguồn; gateway suy ra cũng bị gán tổng AP như lưu lượng gateway thực.
- Thời điểm `sampledAt` được gán lúc Web đọc API. Ba lần đọc cách nhau khoảng 5 giây cho thấy Controller trả cùng một báo cáo AP, trong khi Web liên tục ghi là vừa cập nhật. Riêng bảng `stat.ap` có thời điểm lịch sử cũ hơn nhiều, không thể xem như tốc độ tức thời.
- Tab Kết nối dùng các trường của client cho AP: SSID đơn, tín hiệu, noise, PHY… nên nhiều dòng trống và uplink có thể hiện chính MAC của AP.
- Quản lý tài nguyên dùng các trường cấu hình làm cột danh sách thiết bị, thiếu IP/trạng thái/số khách. CSS heading toàn trang làm tiêu đề nhóm trong sidebar lớn hơn chủ ý. Khi đổi connection/site, danh sách không có dependency phạm vi và phản hồi cũ có thể ghi đè phản hồi mới.

## Bản sửa

- AP dùng cặp RX/TX và tổng byte của cùng cổng uplink: RX từ mạng vào AP là chiều nhận/tải xuống; TX từ AP lên mạng là chiều gửi/tải lên. Byte/s chỉ nhân 8 một lần. Ghi rõ phạm vi uplink có cả quản trị, không gọi là Internet toàn mạng hay tổng client. Nếu thiếu uplink thì dùng nguồn WiFi riêng, không trộn hai loại bộ đếm.
- Bỏ phép lấy số lớn nhất/tổng client thay vào AP và gateway. Gateway không có phép đo riêng giữ trạng thái chưa biết.
- Dùng thời gian Controller `last_seen` cho mẫu uplink; nguồn WiFi lịch sử dùng `stat.ap.time` nếu có. Mẫu quá hạn không hiện tốc độ giả. Lặp lại đúng cùng timestamp/counter giữ mẫu trước, không tạo điểm mới hoặc tốc độ 0 giả. Delta AP cho phép khoảng báo cáo tối đa 120 giây; nguồn khác giữ giới hạn cũ.
- Chọn AP gọi endpoint chỉ đọc `/api/unifi/devices/detail`, đọc đúng MAC từ Controller ngay và tiếp tục mỗi 5 giây khi tab đang nhìn thấy. Có nút đọc lại, hủy phản hồi của AP cũ khi đổi lựa chọn, giữ số liệu gần nhất kèm cảnh báo khi API lỗi. Không gửi lệnh provision/inform/reset để làm số liệu trông mới hơn.
- Metadata gồm CPU/RAM, serial, hostname, số khách, uplink, thống kê radio, kênh/công suất/utilization và bảng SSID. Không trả về khóa WiFi/mật khẩu. AP có giao diện Kết nối riêng thay vì các trường client. Bảng chi tiết hoạt động trong fullscreen.
- Giao diện quản lý thống nhất chữ 13–14 px, tiêu đề nhóm 11 px, nền trắng/xám và xanh chủ đạo; thiết bị có tên/model/MAC, IP, nhãn trạng thái, số khách và thao tác. Giữ luồng xem lại/xác nhận và phân quyền hiện có. Theo dõi connection/site và loại phản hồi cũ để tránh trộn danh sách.

## AC LR — kết quả thao tác Controller

Đã xác định đúng `AC LR`, MAC `74:ac:b9:69:68:c1`: `adopted:false`, `default:false`, phát hiện qua L2, không có `_id` của thiết bị đã adopt ở site hiện tại. Console trả về `api.err.UnknownDevice` cho lệnh xóa `cmd/sitemgr {cmd:"delete-device",macs:[…]}` — endpoint được đối chiếu từ chính frontend UniFi 10.6.109 đang chạy.

**Không có bản ghi thuộc quản lý của Controller này để xóa.** Không reset/adopt/chuyển inform URL hoặc tác động console khác. Bản sửa loại các AP được báo rõ `adopted:false` khỏi danh mục giám sát/quản lý Web; chúng không được coi là thiết bị hạ tầng của site. Không khẳng định LR đã bị xóa khỏi console khác hoặc khỏi phát hiện L2 của Controller.

## Kiểm chứng

- 102 unit test liên quan đạt, gồm 8 ca nguồn lưu lượng AP, 5 ca đọc chi tiết đúng MAC/phạm vi, bộ đếm/đơn vị, dữ liệu trùng timestamp, thiếu/0/cũ, hình học line, handle và bố cục tầng.
- Typecheck không dùng incremental cache và production build đạt. 19 tệp runtime đóng gói có manifest SHA-256 khớp image đã kiểm tra. Adapter UniFi trong image chỉ nhận 3 dòng sửa CPU/RAM/lọc AP chưa adopt; các thay đổi `requestSignal` đang có sẵn trong workspace không được đưa vào đợt này.
- Trình duyệt kiểm tra AP chọn đọc mới, radio/SSID/uplink, cập nhật lưu lượng, API lỗi, đổi connection khi phản hồi cũ còn pending, font/màu/modal quản lý, phân quyền, fullscreen native/fallback, xuất PNG và giữ bố cục tầng/line với 60 AP/120 client.
- API thật trên image thử trả 72 AP thuộc quản lý, không có LR. Hai AP `T1 - Phòng sách` và `T6 - 601`: kiểm tra tốc độ đúng bằng `uplink.rx_bytes-r × 8` / `uplink.tx_bytes-r × 8`, tổng byte cùng nguồn uplink và timestamp đúng `last_seen`. CPU/RAM, radio/SSID và chi tiết fullscreen đều hiển thị; không có lỗi JavaScript hoặc yêu cầu ghi API trong lần kiểm tra.
- Một lỗi unit cũ của MikroTik (`getSystemResource` trả `null` thay vì reject) vẫn có cả trước sửa trên image backend production: 18 đạt/1 lỗi. Năm ca trình duyệt cũ trong `network.spec.ts` về route/menu MikroTik/connection selector thất bại giống bản frontend production trước sửa; 7 ca mở rộng còn lại đạt. Không coi toàn bộ kho test đã xanh. Các ca hồi quy mục tiêu của bản AP được xác minh riêng.
- Ca race UI mới ban đầu dùng pattern mock connection không khớp query string nên thiếu lựa chọn Controller B; sửa fixture, xác minh lại đạt. Ca AP refresh ban đầu phát hiện mất mẫu trước khi API lỗi do reset state lúc bấm làm mới; đã sửa giữ mẫu cùng AP, vẫn xóa/hủy đúng khi đổi AP/scope.

Log, manifest, ảnh kiểm chứng ở `.tmp/ap-accuracy-20261108/`; bản dữ liệu kiểm tra có thông tin nội bộ giữ private và dọn sau khi xong.


## Kết quả phát hành

- 26/26 Playwright của nhóm phát hành đạt, lệnh kết thúc mã 0 (`candidate-release-e2e.log`).
- Backend và frontend dùng image `wifimarketing:ap-accuracy-20261108`, ID `sha256:5a0e686697787ee6792c1f3cb2f6625e55f87eb9719d39921c9586124da57e10`. Hai container được recreate với `--no-deps --no-build`; mọi container còn lại giữ nguyên ID. Không migration cơ sở dữ liệu hoặc thay đổi cấu hình AP/RouterOS. Bốn tệp xử lý phiên/hotspot/roaming quan trọng có hash giữ nguyên từ backend trước triển khai.
- wifi-marketing-frontend khởi động: `2026-11-08T14:32:06.14399299Z` (UTC).
- wifi-marketing-backend khởi động: `2026-11-08T14:32:06.007385376Z` (UTC).

Kiểm tra trực tiếp `https://wifi.nxbctqg.net` sau phát hành: 72 AP thuộc quản lý, không có LR trong sơ đồ hoặc quản lý Web; hai AP trả CPU 1.5–1.6%, RAM 47.1–47.2%, tốc độ và tổng byte khớp uplink, timestamp khớp báo cáo `last_seen`. Mẫu T1 - Phòng sách lúc 14:31:06 UTC (21:31:06 Việt Nam) là khoảng 13.4 Kbps nhận / 207.4 Kbps gửi; T6 - 601 lúc 14:31:43 UTC là khoảng 12.7 Kbps nhận / 265.0 Kbps gửi. Đây là giá trị ở mẫu đối chiếu, không phải giá trị cố định hoặc tốc độ tối đa đường truyền. Không ghi nhận lỗi JavaScript hay yêu cầu ghi API từ các kiểm tra Web sau triển khai.

Ảnh: [AP — Kết nối](../.tmp/ap-accuracy-20261108/production-ap-connections.png), [AP — Tổng quan](../.tmp/ap-accuracy-20261108/production-ap-overview.png), [Quản lý thiết bị](../.tmp/ap-accuracy-20261108/production-management.png).

Rollback riêng hai service nếu cần:

```bash
APP_IMAGE=wifimarketing:before-ap-accuracy-backend-20261108 docker compose up -d --no-deps --no-build --force-recreate backend
APP_IMAGE=wifimarketing:before-ap-accuracy-frontend-20261108 docker compose up -d --no-deps --no-build --force-recreate frontend
```

Việc LR còn được Controller phát hiện qua L2 là giới hạn đã xác minh ở phần trên; không coi thao tác xóa Controller đã thành công.
