# Khắc phục DHCP, Portal và reset phiên — 09/11/2026

Trạng thái: đã triển khai ứng dụng production theo phạm vi kiểm soát; còn các điều kiện nghiệm thu hiện trường và hạng mục bảo mật được ghi bên dưới. Giờ vận hành: Asia/Ho_Chi_Minh. Không coi tài liệu này là xác nhận nghiệm thu điện thoại hoặc hai chu kỳ reset thật.

## Các điều kiện phải giữ

- Giữ SSID, WLAN ID, cấu hình RF và lease khách khi roaming.
- 13:00 bắt đầu hàng đợi theo MAC, không có giờ chốt; máy chưa đến lượt giữ quyền. 00:59 kết thúc consent cũ, bảo vệ consent mới.
- Polling không tạo consent, không gia hạn và không cấp quyền chỉ từ Controller hoặc DHCP. Xác nhận thành công cần bằng chứng AP mới, native deadline và epoch.
- Không xóa conflict, block quản trị hoặc phiên lịch sử để che cảnh báo. Không phát DHCP giả trên LAN production.
- Bảo trì được phép bắt đầu ngay, từng cụm có rollback. NXBST-2026 chỉ cần Internet/Portal.

## Các gói triển khai và điều kiện mở rộng

- [ ] Sao lưu PostgreSQL/Redis/cấu hình mạng; xác minh đường SSH cứu hộ và snapshot trước thay đổi.
- [ ] Chuẩn hóa DHCP snooping và hai uplink T2/T4/T6/T9, giữ hardware offload; đọc lại từng thiết bị dưới rollback độc lập.
- [ ] DHCP Alert và truy nguồn conflict bằng log/ARP/FDB; chỉ cách ly khi có bằng chứng.
- [ ] Đồng bộ network Controller /22/gateway ngoài, reservation AP và kiểm tra VAP.
- [ ] PortalGrantAttempt bền vững, POST connect, status chỉ đọc, adapter GET và retry hữu hạn giữ consent.
- [ ] AP resolver dùng FDB làm hint rồi xác minh hostapd/pin/WLAN; slot ưu tiên và observer công bằng.
- [ ] Watchdog phân biệt consent/khám phá/DHCP/WAN; bảo vệ pulse, reset và block quản trị.
- [ ] Telemetry DHCP Alert, legacyBlocked, heartbeat và độ trễ; collector SSH cho T2/T6.
- [ ] Canary thiết bị thật tại tầng hầm, T2-204, T4-404, HL-T6/601/607 và 901/HL-T9.
- [ ] Sau canary đạt: isolation, VLAN quản trị, TLS/credential/MFA, chứng chỉ tự gia hạn; chuyển từng cụm.
- [ ] Nghiệm thu hai mốc 13:00, hai mốc 00:59 và theo dõi 7 ngày.

Các bước có kiểm thử thực tế chưa thực hiện phải giữ mở. T3-305 đàm phán 100 Mbps và AC LR offline cần kiểm tra vật lý, không ép tốc độ để giả định đã sửa dây.

## Bằng chứng và rollback

Snapshot riêng chứa cấu hình và bản sao dữ liệu nằm trong thư mục `.tmp/full-portal-remediation-*` quyền hạn chế; không đưa credential/token/dump vào báo cáo công khai. Manifest đã lược bỏ secret nằm tại `outputs/full-portal-remediation-2026-11-09-verification.json`.

Rollback ứng dụng phải giữ tương thích queue contract hiện hành và nightly; không đổi baseline hoặc restore toàn DB chỉ để hạ image. Dừng mở rộng khi mất DHCP/management, hai máy canary liên tiếp không vào Internet, hoặc tỷ lệ lỗi vượt 1% trên ít nhất 100 lượt hợp lệ.


## Đợt production lúc 00:15–00:22 ngày 10/11, giờ Việt Nam

Backend và frontend đang chạy `wifimarketing:portal-remediation-20261110`, khởi động lúc 17:15:42 UTC ngày 09/11. Cả hai chưa restart ngoài lượt triển khai. Có bản image cũ riêng cho từng service và cấu hình hoàn tác trong snapshot riêng; không phục hồi toàn DB để rollback ứng dụng.

Các phần đã áp dụng và đọc lại:

- Sao lưu riêng PostgreSQL, Redis, môi trường, cấu hình Controller và bảy thiết bị RouterOS. T2/T4/T6/T9 đã bật snooping, trusted cả hai uplink đã xác minh; hardware offload còn giữ. Chưa nghiệm thu chuyển uplink trên máy khách thật.
- DHCP Alert đang enabled/valid trên sáu thiết bị; Controller giữ network ID/WLAN, subnet `/22`, DHCP không sử dụng đã tắt. Bổ sung vai trò router/core/access-switch trong inventory và pin SSH. Cả năm switch trả được resource/FDB/neighbor bằng mã mới, khoảng 0,7–1 giây mỗi thiết bị trong lượt đọc tuần tự.
- Hai migration bổ sung cho `PortalGrantAttempt` và MFA đã áp dụng, kiểm tra cấu trúc và ghi nhận vào lịch sử Prisma. Không thay reset baseline.
- API POST/status, worker cấp quyền bền vững và giao diện chờ có giới hạn đã triển khai. **Chỉ một MAC thử nghiệm được bật luồng durable**; người dùng xác nhận hiện không có thiết bị để thử. Các máy khác giữ adapter cấp quyền hiện hữu cùng các bản sửa resolver/watchdog/giao diện. Chưa mở durable toàn bộ hệ thống.
- FDB resolver và giới hạn SSH phân tán được bật; observer đọc đủ 73 AP guest, không lỗi. Module SSH pool có test nhưng chưa tích hợp vào đường SSH thực tế; không tính là đã tái sử dụng kết nối.
- Sau triển khai, roaming/prewarm/grant worker khỏe; không có pulse blocking/quá hạn. Worker phiên tách `legacyBlocked=10`, bản chụp cuối `failed=0`, `queuePending=0`. Có một lỗi reconnect lịch sử xuất hiện theo chu kỳ, nêu rõ bên dưới.
- Phát hiện HTML `/portal` trả `s-maxage=31536000`. Đã thêm override `no-store` tại proxy cho Portal, discovery và connect/status; cấu hình Caddy valid rồi restart riêng proxy. Đọc lại HTTPS công khai: Portal 200, `Cache-Control: private, no-store, no-cache, max-age=0, must-revalidate`. Static assets giữ chính sách cache riêng. Cách override header upstream tuân theo [tài liệu Caddy](https://caddyserver.com/docs/caddyfile/directives/header).
- Giữ HTTP discovery 302 về Portal HTTPS. Không bỏ HTTPS. Probe CAPPORT từ chính máy chủ không có danh tính khách đã xác minh trả 503; đây không phải phép thử CAPPORT trên điện thoại.

Bằng chứng kiểm thử: build production exit 0; TypeScript đạt; bộ Vitest cô lập trên Node 22.23.4 đạt 1.437 test, 9 skip. Một bài transport timeout bị trễ trong lượt chạy song song với build, chạy riêng và chạy lại toàn bộ tuần tự đều đạt. Playwright đạt 10/10 trước triển khai và 10/10 trên frontend production. Các bài trình duyệt mock API, xác nhận UI/transport/idempotent polling; không thay cho kiểm tra Internet của máy khách. Các container thử đã được dọn.

Chính sách vẫn giữ: 13:00 bắt đầu hàng đợi theo MAC, không chốt 13:21; máy chưa đến lượt giữ Internet. 00:59 kết thúc consent cũ, bảo vệ consent mới. Đợt này chưa quan sát hai chu kỳ reset thực tế.

## Sự cố còn mở và các bước chưa nghiệm thu

- Bảy lease conflict chưa được truy nguồn đầy đủ; không xóa lease hoặc cô lập cả AP để che cảnh báo.
- Mười scope cũ vẫn giữ audit và được phân biệt với lỗi máy hiện diện.
- Một consent từ 05/11 gắn AP `AC LR` offline (Controller state 2) đã có hơn 600 retry lịch sử. Không thấy station hay native grant còn hiệu lực trên Controller. Bản ghi vẫn pending và có thể tạo `failed=1` ở bước reconnect theo chu kỳ; **không coi các snapshot `failed=0` là đã sửa xong bản ghi này**. Chủ xử lý: vận hành mạng/ứng dụng. Chưa xóa hoặc cấp quyền từ ledger này.
- T3-305 100 Mbps và AC LR offline cần kiểm tra vật lý. Sáu AP lease động cần hoàn tất reservation đối soát.
- Chưa chuyển VLAN quản trị, bật isolation toàn hệ thống, rotate credential yếu, chuyển TLS quản trị hoặc enroll MFA. Không gộp các thay đổi này vào đợt đêm khi chưa có máy canary. Syslog tập trung chưa được nghiệm thu ingestion.
- Còn thiếu: canary thật tầng hầm → T6, T1 → T2-204, HL/phòng; grant thật trên MAC thử; DHCP failover; lab 100/300/600 client; mục tiêu P95/P99; hai chu kỳ 13:00 và 00:59, theo dõi bảy ngày. Không có cơ sở cam kết sáng mai không có lỗi trên mọi thiết bị chỉ từ kiểm thử tự động.


Cập nhật triển khai 10/11: [Portal, trang đích và độ trễ](portal-redirect-performance-2026-11-10.md).
