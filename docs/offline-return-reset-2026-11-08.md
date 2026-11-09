# Máy rời mạng trước reset và quay lại sau reset — 08/11/2026

## Tình huống

Người dùng làm rõ: rời cơ quan khoảng 12:00, trở lại lúc 13:02, mở Portal và bấm kết nối thì một số máy kẹt 93%. Những máy khác bình thường. Đây là đường xử lý phiên cũ còn trong ledger khi client đang offline tại mốc reset, không chỉ là một lệnh authorize chậm.

## Audit

Production dùng `wifimarketing:portal-recovery-20261108`. Lượt đọc 19:27:06 ngày 08/11: 329 record NXBST-2026, 290 record có resetQueuedAt và expiresAt=0, trong đó 205 ở waiting. Đây là số record lịch sử, không phải 205 máy đang kết nối hoặc bị lỗi. Có 3 pulse intent lịch sử; không lấy số này làm số reset thành công/thất bại.

`queueCampaignDisconnect` đưa expiresAt về 0 để đánh dấu cần thu hồi. Nhưng `guestPulseEligible` lại yêu cầu expiresAt khác 0; do đó tác vụ dùng đúng dạng intent của scheduler không đi qua cùng điều kiện pulse như những lượt test có expiry timestamp thực. Mốc boundary thực cũng chưa được lưu riêng, chỉ còn thời điểm queue có thể muộn hơn boundary.

`reconnectUniFiGuest` trước sửa chưa phân biệt association tồn tại trước reset với association mới sau reset khi chưa có completed-pulse witness. Một máy đã rời mạng rồi mới tự nối lại lúc 13:02 vẫn có thể bị ngắt thêm để xử lý record cũ, đúng lúc đang xác thực. Native revoke, cleanup và Portal dùng khóa MAC chung nên phiên mới đã lưu được bảo vệ; vấn đề là việc xử lý record cũ trước đó vẫn có thể làm gián đoạn lần nối lại mới.

Bốn test mới chạy đỏ trên code trước sửa, tái hiện: mất boundary khi queue, zero-expiry làm pulse ineligible, fresh returning association vẫn bị kick, late atomic reset vẫn đi vào pulse thay vì chỉ revoke. Không có IP/MAC của máy trong ảnh nên chưa khẳng định mọi thiết bị kẹt có cùng nguyên nhân; đây là các lỗi code đã tái hiện trong đúng loại tình huống người dùng mô tả.

## Thay đổi

- `campaign-session-management.ts`: lưu riêng resetBoundaryAt; scheduler giữ đúng boundary 00:59/13:00 dù queue muộn. Intent expiresAt=0 giữ nguyên để không thay ngữ nghĩa thu hồi.
- `campaign-sessions.ts`: khai báo/kiểm tra field JSON tùy chọn resetBoundaryAt, không migration SQL. Record cũ vẫn đọc được.
- `unifi-guest-pulse.ts`: đọc mốc reset từ resetBoundaryAt; tương thích record cũ bằng expiry timestamp hoặc resetQueuedAt nếu expiry=0. Pulse vẫn đòi session hết hạn, rollout cutoff, không exempt. Không tạo grant từ helper này.
- `unifi-guest-reconnect.ts`: trên AP đã xác minh đúng MAC/WLAN, lấy uptime để phân biệt liên kết mới. Nếu thời điểm liên kết muộn hơn reset ít nhất 3 giây và AP chứng minh guest forwarding đã bị thu hồi, coi đó là lần nối lại đã xảy ra, không kick/block thêm. Kiểm tra MAC lease trước khi hoàn tất. Khi phát hiện máy đã nối lại sau boundary trước atomic reset, vẫn thực hiện revoke cũ nhưng không mở thêm cửa sổ disconnect.
- Uptime thiếu/NaN/cũ, thiếu forwarding-set proof, AP/WLAN sai hoặc mất lease không được dùng để suy ra máy đã nối lại. Giữ đường xử lý cũ khi chưa đủ bằng chứng.
- Giữ cơ chế retry và watchdog 93% của đợt trước; không thay radio/RSSI, DHCP/Option 114, SSID hoặc roaming prewarm.

## Kiểm thử

- 447 tests / 20 suites đạt; TypeScript pass.
- Lifecycle test: login trước 12:00 → offline lúc 13:00 → expiry worker → quay lại 13:02 trên AP khác → login thành công tới mốc 00:59 → chạy lại snapshot worker cũ không revoke/kick hoặc thay phiên mới.
- Fresh association sau cả boundary 00:59 và 13:00 không bị kick lại khi cache forwarding đã đóng. Liên kết cũ/uptime không đủ chứng cứ vẫn giữ đường kiểm tra/ngắt hiện hữu.
- Boundary của scheduler được giữ riêng dù tác vụ queue bị trễ. Exemption, lỗi API và các fence reset/lease tiếp tục qua các suite hồi quy.

## Vận hành và nghiệm thu

Không ngắt máy đang có mạng để test. Sau khi cập nhật cần quan sát lượt máy rời mạng trước boundary và quay lại sau boundary; bấm Kết nối một lần, giữ WiFi và đối chiếu log pending nếu còn chờ. Các test phần mềm không thay thế phép đo trên máy lỗi thật.

Rollback backend về `wifimarketing:portal-recovery-20261108`, chỉ phục hồi key APP_IMAGE liên quan rồi `docker compose up -d --no-deps --no-build backend`. Không phục hồi toàn bộ .env hay database. Field JSON bổ sung được bản cũ bỏ qua. Backup/evidence private `.tmp/offline-reset-20261108/`; patch riêng `outputs/offline-reset-2026-11-08.patch`.

## Kết quả triển khai

Backend khởi động **19:38:06 ngày 08/11/2026 (giờ Việt Nam)**, image `wifimarketing:offline-reset-20261108`, ID `sha256:50b1b438bf4130a70370605342fdd4bf82c0a3038a78116d1cde4ff55bb25a0f`. Chỉ bốn module backend trong phần thay đổi khác source runtime trước build. Frontend giữ image `wifimarketing:portal-recovery-20261108` và thời điểm khởi động 18:49 không đổi.

Build/TypeScript thành công. Bộ hồi quy cuối **447/447 tests, 20 suites** đạt, bổ sung cả trường hợp máy giữ liên kết cũ trước 13:00 vẫn đi qua pulse 10 giây với zero-expiry intent; không chỉ kiểm tra máy quay lại.

Snapshot 19:37:51 và 19:38:35: **24/24 phiên active giữ nguyên authorizedAt, expiresAt, state**. Không ngắt hoặc reset máy đang dùng để thử. Kiểm tra native deadline không có grant ordinary vượt Portal expiry. HTTP Portal 200, TLS verify=0. Worker prewarm và roaming healthy, 71 AP read, failed=0; session worker failed=0, vẫn còn blocked=11/waiting=6 lịch sử như trước.

CAPPORT operator check sau triển khai: 200/captive:false cho máy có quyền, 200/captive:true cho máy chưa có quyền; spoof public và nội bộ thiếu secret bị từ chối 503. Giá trị JSON phiên trước/sau GET bằng nhau. Lượt chẩn đoán đầu so sánh cả updatedAt bị ảnh hưởng bởi worker đồng thời ghi cùng giá trị; kiểm tra lại so sánh value thay vì timestamp của bản ghi. Không dùng timestamp thay đổi do worker làm bằng chứng GET đã sửa phiên.

Chưa có lượt thử trên chính máy lỗi quay về sau 13:00. Bằng chứng hiện có gồm lỗi tái hiện bằng test, lifecycle tự động và readback production; không cam kết đã nghiệm thu trên mọi iPhone/Android vật lý.
