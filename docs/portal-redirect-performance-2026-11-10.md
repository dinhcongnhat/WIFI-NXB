# Portal, trang đích và độ trễ — triển khai 10/11/2026

Production chạy `wifimarketing:redirect-policy-20261110-v2` từ khoảng 10:25 giờ Việt Nam. Bản đầu chứa chính sách chuyển hướng, whitelist và cập nhật association sớm đã chạy từ khoảng 10:03. Không thay RF, không reset hàng loạt, không xóa lease DHCP. Giữ nguyên sáu giá trị cấu hình baseline/reset đã đối chiếu trước và sau triển khai.

## Người quản trị sử dụng

Trong trang tạo/sửa chiến dịch, mục **Cách chọn trang đích** có ba lựa chọn:

- Một link cố định: giữ tương thích chiến dịch hiện hữu.
- Luân phiên theo phiên của từng thiết bị: tối đa ba link; phiên mới lần lượt chọn 1 → 2 → 3 → 1. Refresh, bấm lại hoặc phục hồi cùng phiên không tăng bộ đếm. MAC riêng tư mới được coi là thiết bị mới.
- Theo khung giờ: tối đa ba link, nhập giờ bắt đầu/kết thúc theo Việt Nam UTC+7. Ví dụ link sáng 00:00–13:00, link chiều 13:00–00:00. Giờ kết thúc không bao gồm; hỗ trợ qua nửa đêm, chặn khoảng chồng nhau và hai đầu bằng nhau. Ngoài khoảng cấu hình dùng link đầu.

Khi bật chính sách nhiều link, link đầu cũng là fallback; tổng cộng vẫn tối đa ba URL. Chỉ ghi nhận trang đích sau khi luồng cấp quyền xác nhận thành công trong khóa thiết bị; retry và trạng thái đang xử lý không được tự tạo consent mới. Chiến dịch thực tế hiện giữ link `https://stbook.vn/`; chưa tự thêm link thứ hai/thứ ba khi chưa có URL do quản trị viên nhập.

## Whitelist và hiệu năng

Backend tự đối soát các hostname trang đích của chiến dịch hợp lệ vào `guest_access.allowed_subnet_N` của **UniFi**, nơi đang thực thi guest access. Đã xác nhận `stbook.vn` ở slot do ứng dụng sở hữu; heartbeat báo `destinationReady.default=true`, lỗi đồng bộ bằng 0. Không tạo rule MikroTik Hotspot không nằm trên đường thực thi.

Whitelist áp dụng theo site UniFi: các WLAN guest khác cùng site cũng có thể tới những hostname này trước xác thực. Chỉ thêm hostname công khai chính xác, không wildcard/IP CDN, không probe kiểm tra Internet hay địa chỉ quản trị/nội bộ. Không tự mở rộng tất cả domain phụ thuộc của website. Thay đổi thủ công độc lập được giữ lại. Chi tiết: [campaign-destination-preauthorization.md](campaign-destination-preauthorization.md).

Lưu chiến dịch không chờ toàn bộ provision: chờ đồng bộ tối đa 1,5 giây rồi trả trạng thái pending, worker tiếp tục đối soát. Đây là thời gian lưu cấu hình, không phải thời gian máy khách đã có Internet.

Observer nay công bố kết quả association ngay sau mỗi AP đọc xong thay vì đợi cả vòng quét 73 AP. Merge Redis nguyên tử giữ timestamp gốc, không biến dữ liệu cũ thành bằng chứng mới. Grant vẫn phải xác minh AP/radio/WLAN/forwarding và epoch mới; không cache `authorized=true` để báo thành công sớm.

Một AP tầng hầm có thời gian đọc nền sát ngân sách 6 giây. Bản v2 chỉ cho AP đó ngân sách nền 10 giây bằng danh sách MAC giới hạn; AP khác vẫn 6 giây, không tăng deadline cấp quyền tương tác. Chưa có mẫu đủ lớn của lượt bấm thật để công bố P95 ≤3 giây hay P99 ≤10 giây đã đạt. Whitelist cũng không bảo đảm tải ngay mọi tài nguyên bên ngoài.

## Điều tra máy không hiện Portal và AP tầng hầm

IP ảnh `192.168.3.231` đối chiếu lease với MAC `C6:36:F2:D6:92:D8`. Controller ghi nhận lần cuối tại HL‑T3 khoảng 09:10:38, rời mạng khoảng 09:11:15 giờ Việt Nam. Không có log connect tương ứng trong khoảng đã kiểm tra. Watchdog có dấu quan sát lưu lượng, không có bằng chứng từ đó rằng pulse hay popup thành công. Hiện máy không còn trên radio; chưa nghiệm thu được popup trên chính máy này. Không cấp quyền dựa vào lease của thiết bị vắng mặt.

AP Tầng Hầm – Bảo Vệ (`74:ac:b9:69:68:98`) có pin site default khác khóa đang trình bày. Khóa thực tế khớp pin **đã tin cậy trước đó của cùng MAC AP** dưới site cũ. Đã dùng pin cũ để xác minh SSH, MAC mca-dump, Controller/site/WLAN và radio trước khi cập nhật riêng bản ghi pin default; lưu backup/audit. Không tắt xác minh host key hoặc nhận khóa lạ tự động. Sau sửa, snapshot và lượt quét nền đọc được AP. Phòng Họp 802 cũng đọc lại được sau một timeout.

DHCP Option 114 **đã có từ trước**. RouterOS `print as-value` không trả trường này; đọc trực tiếp `get` và export cũ đều xác nhận `nxb-capport-114`. Không coi thiếu Option 114 là nguyên nhân sự cố. Lệnh đặt cùng giá trị không thay cấu hình; scheduler rollback tạm đã xóa, đọc lại binding vẫn đúng. Không xóa DHCP lease, không ép renew hoặc đưa IP conflict trở lại pool trong đợt này.

## Bằng chứng kiểm tra

- Build production v1 và v2 thành công; typecheck cuối thành công.
- Suite cô lập v1: 1.473 passed, 11 skipped, không lỗi. Redis thật cô lập: 2 passed.
- Bản v2 kiểm tra lại observer: 26 passed; hai Redis test bỏ qua trong container không mạng, đã chạy riêng với Redis cô lập ở trên. Agent kiểm tra tập liên quan 71 passed.
- Browser image: 12 passed gồm Portal và campaign; giao diện campaign trên production v2: 2 passed. API trong kiểm thử UI được mock; không tạo chiến dịch hay consent giả trên LAN production.
- Public Portal HTTP 200, `Cache-Control: private, no-store, no-cache, max-age=0, must-revalidate`.
- Lượt observer mới sau v2: 73 AP reads, 0 failed; prewarm 73 AP reads, 0 failed, remaining 0. Portal grant pending 0/failed 0; block tạm 0/quá hạn 0 tại thời điểm chụp.
- Một kiểm thử timeout transport từng lỗi ở lượt đầu; chạy lại riêng và suite đầy đủ đều qua. Điều tra bổ sung chưa tái hiện, chưa xác định căn nguyên; không quy chắc cho tải CPU.

Đây chưa phải nghiệm thu đầu cuối trên điện thoại: cần thử popup máy ảnh, thời gian bấm đến có Internet, luân phiên phiên mới và lịch sáng/chiều trên máy thật. Không lấy HTTP 202, thanh tiến trình hoặc Controller authorized riêng lẻ thay bằng chứng Internet.

## Tồn đọng và hoàn tác

Worker session còn `legacyBlocked=10` (bảo vệ scope cũ), `queuePending=0`; `failed` dao động 0–1, snapshot cuối ghi một lỗi bước `reconnect` và chưa đóng sự cố đó; hotspot còn một scope ownership bị chặn dù site guest đang dùng đã ready. Đây là cảnh báo còn mở, không đánh dấu toàn bộ worker xanh. AC LR cũ offline khác với AP tầng hầm vừa sửa; giữ riêng sự cố thiết bị/dữ liệu cũ. Các mục điều tra nguồn conflict, dây T3‑305 100 Mbps, reservation, VLAN quản trị, credential/TLS và nghiệm thu nhiều chu kỳ/ngày trong kế hoạch Nov9 chưa được tuyên bố hoàn tất bởi đợt chuyển hướng này.

Backup riêng chứa env, dump DB đã kiểm tra, image cũ và Controller settings; không đưa secret vào outputs. Có override rollback về `portal-remediation-20261110`, phiên bản đã hiểu queue/nightly contract. Migration chỉ thêm cột nullable; rollback ứng dụng không xóa cột hay phục hồi toàn DB, không đặt lại reset baseline. Pin AP có backup riêng và audit. Chỉ gỡ whitelist do ứng dụng sở hữu khi slot vẫn đúng giá trị sở hữu; không ghi đè rule thủ công.
