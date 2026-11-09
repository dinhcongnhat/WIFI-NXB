# Sơ đồ UniFi theo tầng — 08/11/2026

## Cách sắp xếp

- Mỗi tầng bắt đầu một khu vực/hàng riêng, tầng tăng dần từ trên xuống. Không trộn AP thuộc các tầng khác nhau trong cùng hàng.
- Trong mỗi tầng, số phòng tăng dần **từ phải sang trái**: 601, 602, 603…; nếu quá 4/6/8 AP thì tiếp tục hàng kế tiếp của cùng tầng. Hành lang, phòng họp, sảnh, phòng sách và phòng trưng bày giữ trong đúng tầng.
- Nhãn tầng và số AP đi theo sơ đồ khi kéo/zoom/fullscreen, không tạo thiết bị hoặc uplink giả.
- Ưu tiên metadata `floor`, `floorName`, `location.floor`. Nếu thiếu thì suy đoán từ tên (`T6 - 601`, `HL - T6`, `PHÒNG HỌP 602`, `T11-P.TrưngBày`, kiểu cũ `AP6.4`). Có chú thích nguồn suy đoán; không lấy tầng từ IP/subnet hoặc model.
- AP chưa rõ tầng nằm cuối trong “Chưa xác định tầng”. AP trùng tên vẫn giữ riêng theo ID. Hiện `AC LR` chưa có tầng rõ ràng.
- AP ở cùng tầng nhưng khác switch/uplink vẫn cùng khu vực tầng. Các cạnh giữ ID, nguồn/đích và bằng chứng quan sát ban đầu. Mở client dự trữ không gian, không chồng thẻ tầng sau.
- Chỉ bật cách bố trí này cho UniFi; MikroTik giữ cách bố trí hạ tầng hiện tại. Chế độ xem riêng AP vẫn giữ toàn bộ client.

## Nguyên nhân trước sửa

Bố cục cũ sắp tên AP theo alphabet rồi chia hàng toàn mạng. Bộ lọc tầng chỉ nhận `APx.y`/“Tầng”, bỏ qua các tên phòng và hành lang thực tế. Vì vậy hành lang, phòng họp và số phòng bị tách ra dù cùng tầng.

Bản sửa dùng chung bộ nhận diện tầng cho bộ lọc và bố cục. Khóa cấu trúc gồm metadata tầng để thay đổi vị trí được phản ánh nhưng cập nhật traffic không tính lại bố cục.

## Kiểm chứng

Danh sách 73 AP thực tế được đọc qua API chỉ đọc; kiểm thử dùng tên thật với ID fixture độc lập. Không sửa tên AP, thiết bị mạng hoặc database. Ca mới được chạy thất bại trước sửa rồi đạt sau sửa. Bằng chứng/log/ảnh và manifest tệp phát hành nằm trong `.tmp/floor-topology-20261108/`.

- 50/50 unit test liên quan đạt: bộ nhận diện tầng, danh sách 73 AP, không chồng thẻ khi mở client, thứ tự ổn định khi API đổi thứ tự, tuyến hai bên và giữ handle/đường traffic.
- 19/19 Playwright trên image phát hành đạt: 73 AP theo tên thực ở 1366×768 và 1920×1080; fixture 60 AP/120 client; đổi số cột, lọc tầng, fullscreen native/fallback, mở thông tin, giữ line qua mẫu 0/thiếu/cũ và khôi phục.
- Typecheck `--noEmit --incremental false`, production build và kiểm tra diff đạt.
- Kiểm tra API thật trên image thử: 12 nhóm (tầng 1–11 và nhóm chưa xác định), 73 edge toàn mạng; tầng 6 đủ 7 AP và gateway thực; thứ tự 601 → 602 → 603 từ phải qua trái, có phòng họp 606 và hành lang; mở chi tiết fullscreen đạt. Bốn chu kỳ kiểm tra mỗi 5 giây giữ đủ line, không phát sinh lỗi JavaScript hoặc yêu cầu ghi API.
- Lượt browser đầu chưa chạy được vì thư viện Chromium host thiếu đường dẫn; bổ sung `LD_LIBRARY_PATH` từ thư viện đã có cục bộ. Lượt image thử đầu dùng nhầm script cố định cổng 3000 nên 5 ca gặp connection refused; sửa lệnh chạy candidate sang cổng 3103, sau đó chạy lại đầy đủ 19 ca đạt. Hai vấn đề này thuộc môi trường kiểm thử, không được tính là ca đạt trước khi chạy lại.

## Triển khai

Chỉ overlay 6 tệp frontend liên quan trên image frontend đang chạy, không build toàn bộ workspace có các thay đổi khác. Manifest/hash khớp image thử; chỉ recreate frontend với `--no-deps --no-build`. Backend tiếp tục dùng `wifimarketing:offline-reset-20261108`; mọi container khác giữ nguyên ID.


Image `wifimarketing:floor-topology-20261108`, ID `sha256:bebfdb07cda78a9fdd4adb329a3bcc45f63ef00c4bcd3f1a1666ecf37a6193fa`. Frontend khởi động lúc `2026-11-08T13:50:37.346552343Z` (UTC).

Rollback riêng frontend: `APP_IMAGE=wifimarketing:before-floor-topology-20261108 docker compose up -d --no-deps --no-build --force-recreate frontend`.

## Kiểm tra sau triển khai

Đã kiểm tra trực tiếp `https://wifi.nxbctqg.net`: 12 nhóm tầng, 73 đường nối toàn mạng, 7 AP tầng 6 và gateway; thứ tự phòng đúng từ phải sang trái. Xem chi tiết trong fullscreen đạt, line giữ đủ qua 4 chu kỳ mỗi 5 giây, không có lỗi JavaScript hoặc yêu cầu ghi API. [Ảnh tầng 6 trên production](../.tmp/floor-topology-20261108/production-floor6.png).
