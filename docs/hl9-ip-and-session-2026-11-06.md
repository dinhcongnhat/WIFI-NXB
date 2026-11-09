# HL-T9: kiểm tra IP và đối soát roaming trực tiếp — 06/11/2026

## Kết quả kiểm tra IP

HL-T9 là AP a4:f8:ff:32:b8:74, IP quản trị tĩnh **192.168.0.17/22**, gateway/DNS 192.168.0.1.

- Controller chỉ có một thiết bị dùng 192.168.0.17, đúng MAC AP.
- DHCP pool bắt đầu 192.168.0.100; 192.168.0.17 nằm ngoài pool. Reservation tĩnh .17 đúng MAC, status waiting phù hợp AP dùng IP static, không phải bằng chứng DHCP lỗi.
- Router ARP .17 khớp MAC AP. Có bản ghi stale 192.168.3.48 cùng MAC từ địa chỉ cũ; AP `ip addr` hiện chỉ có IPv4 .17/22, không có alias .3.48. Không xóa ARP hoặc đổi IP chỉ vì bản ghi lịch sử này.
- ARPing từ HL-T8 (192.168.0.19) tới .17: 10 probe / 10 reply, tất cả a4:f8:ff:32:b8:74. Đây là mẫu ngắn (arping chuyển unicast sau phản hồi đầu); chưa thấy bằng chứng trùng IP, không bảo đảm một thiết bị trùng IP tắt nguồn sẽ không xuất hiện sau này.

Không sửa pool, gateway, firewall/NAT, AP IP hoặc DHCP trong lượt này.

## Lượt mất gói 17:42

MAC 3a:10:9b:c5:37:d7 / 192.168.2.51:

- 17:42:14 HL-T7 → HL-T8 (-80 dBm).
- 17:42:32 HL-T8 → T8-808 (-67 dBm).
- 17:42:38 T8-808 → HL-T9, AP đích ghi **-50 dBm**.
- 17:43:14 HL-T9 → T8-808 không thành công, AP đích -86 dBm; rồi 17:43:17 sang HL-T8.

Không thể giải thích toàn bộ khoảng timeout bằng sóng yếu tại HL-T9 vì đã có mẫu -50. Cũng không coi sự kiện roaming successful là bằng chứng forwarding liên tục. Đến lần đọc sau khi máy đã rời, MAC đã có trong allow-set HL-T9; không suy ngược rằng có quyền ngay từ giây đầu.

## Lỗi mã nguồn đã tái hiện

`campaign-roaming-worker.ts` trước sửa chỉ chọn MAC/AP từ `stat/sta`. Nếu AP mới chưa có trong inform, worker chưa chọn AP đích để đọc forwarding/khôi phục. Log trực tiếp nguồn ở lượt 17:25 đã ghi client chấp nhận BTM sang HL-T9, trong khi lịch sử Controller thiếu các bước T11 → T10 → T9 và chỉ thấy bước rời T9. Đây là lỗi phát hiện có thể gây chậm khôi phục quyền. Chưa có packet capture tại đúng giây timeout để khẳng định đây là nguyên nhân duy nhất của mọi gói rớt.

Đã thêm test tái hiện Controller không có station nhưng AP có kết nối, test đã thất bại với worker cũ. Bản sửa thêm quan sát độc lập từ AP rồi giữ nguyên toàn bộ luồng `resumeTimedGuest`: yêu cầu ledger active, đúng SSID/WLAN/campaign, còn hạn, không reset, không accessMode miễn xác thực; dùng khóa MAC, kiểm tra reset epoch và native deadline như trước. Không tạo consent mới, không gia hạn authorizedAt/expiresAt, không cấp quyền đồng loạt.

## Kiểm chứng AP trước khi thêm ứng viên

- Pilot cấu hình bằng `UNIFI_ROAMING_OBSERVER_APS`, tối đa 4 MAC; mặc định rỗng/tắt. Chỉ chọn adopted AP đang online tại site hiện hành.
- SSH yêu cầu pin đã tồn tại; không bootstrap TOFU cho đường quan sát mới. Kiểm tra MAC trả về từ AP trước mọi đọc tiếp.
- Đối chiếu VAP guest, BSSID, WLAN ID theo Controller; yêu cầu radio up/RUN.
- Đối chiếu hostapd status đúng interface/BSSID/SSID, rồi đọc STA phải có đúng MAC và cờ AUTH/ASSOC. mca row riêng lẻ không đủ, tránh dùng station cũ/ghost làm ứng viên.
- Đọc allow-set MAC riêng để xác nhận forwarding. Tối đa 12 STA probes/AP/lượt, ưu tiên uptime nhỏ để thấy thiết bị vừa tới; không quét SSH toàn bộ hệ thống.
- Không thay thế quan sát Controller wired/WLAN khác; từ chối nhiều AP đồng thời xác nhận cùng MAC. Nếu AP lỗi/timeout không tự coi authorized.
- Candidate đã xác nhận vẫn đọc lại AP qua luồng resume ngay trước/sau cấp quyền, không cấp quyền chỉ dựa trên quan sát trước đó.

## Kiểm thử và triển khai

219 kiểm thử thuộc 9 suite đạt: observer, AP socket/forwarding proof, roaming worker, session/expiry worker, native deadlines, AP disconnect/pin và association. TypeScript đã đạt sau chỉnh cú pháp tương thích target hiện tại. Thử read-only bằng code mới trên HL-T9: read=1/failed=0, khoảng 737 ms, thấy hai station có control-socket proof; một chưa authorized và một authorized. Chưa cấp quyền trong phép đọc này.

Image mục tiêu `wifimarketing:roaming-observer-20261106`. Chỉ bật pilot HL-T9 a4:f8:ff:32:b8:74; không đổi radio hoặc IP thêm trong lượt này. Kết quả production và bảo toàn grant sẽ ghi bổ sung sau triển khai. Một mình đổi công suất/RSSI không xử lý lỗi phát hiện AP mới; hậu kiểm cấu hình không thay thế walk test.

File thay đổi: src/lib/network/ap-ssh.ts, src/lib/network/roaming-ap-observer.ts, src/lib/network/campaign-roaming-worker.ts, các test tương ứng, .env.example. Bản vá riêng so với trạng thái trước lượt này: outputs/hl9-roaming-observer-20261106.patch. Không migration DB; pin hiện hữu và ledger cũ được giữ.

## Rollback

Để tắt pilot, xóa/để rỗng `UNIFI_ROAMING_OBSERVER_APS` trong .env và recreate backend. Để rollback code, dùng image trước `wifimarketing:roaming-guard-20261106` với pilot tắt. Giữ DB/Redis, không down -v. Các thay đổi RF trước đây độc lập, không tự rollback kèm code. Backup .env trước triển khai và snapshot native grant lưu private trong .tmp/hl9-ip-20261106; không đưa vào commit.

Cần walk test lại HL-T8 → HL-T9 và HL-T10 → HL-T9 khi bản sửa đã chạy, giữ nguyên WiFi/phiên; đối chiếu observerReads/observedStations, AP nguồn/đích, forwarding và ping gateway/Internet. Không hứa zero packet loss hoặc gọi việc này đã giải quyết mọi vùng phủ cầu thang.


## Kết quả triển khai production

Backend chạy image `wifimarketing:roaming-observer-20261106` từ **18:02:48 ngày 06/11/2026 giờ Việt Nam**, manifest sha256:3f108ec102f00dfce560f450a73807391345357fa762ea511f41292727d0aa79. Chỉ recreate backend; frontend đang chạy giữ nguyên. Hash ba file source mới trong container khớp host. .env đặt pilot duy nhất HL-T9; .env.example mặc định tắt. Không thay đổi AP IP/radio, DHCP hay DB schema trong lượt code này.

Hậu kiểm:

- Worker có observerReads=1, observerFailed=0, failed=0. Duration mẫu khoảng 2,2 giây, ngoài khoảng đợi giữa tick 2 giây. Đây là nhịp quan sát, không phải SLA khôi phục Internet hoặc bảo đảm mất gói bằng không. Một số pending của đường roaming chung vẫn tồn tại trong mẫu; không đồng nhất healthy với mọi thiết bị đều đã hoạt động.
- Snapshot sát trước/sau: 132 native grant, không mất ID, không đổi end, không thêm grant ngoài ý muốn; 135 active ledger trước/sau; blocked=[] cả sau cập nhật. Không reset client, không xóa DHCP.
- Public /admin/campaigns trả 200. Backend ready, các worker đã khởi động. Không coi /login hoặc /api/health là health check vì app này không có các route đó (404).
- Read-only riêng HL-T9 sau triển khai read=1/failed=0, khoảng 516 ms; không còn station đủ hostapd proof ở thời điểm lấy mẫu. Vì thế chưa có walk test hoặc quan sát một lượt cấp lại quyền thật sau cập nhật.
- MAC chưa authorized trong mẫu probe trước triển khai thực tế có ledger revoked. Bản sửa giữ chính sách không tự mở mạng cho MAC này; không coi mọi station chưa authorized là lỗi và không chuyển revoked thành active.

Dữ liệu private phục vụ hậu kiểm: native-immediately-before.json, native-after-deploy.json, observer-live-read.json, observer-after-deploy.json, env-before-deploy và runtime helper backup trong .tmp/hl9-ip-20261106. Rollback bằng biến pilot rỗng hoặc image cũ không đòi hỏi xóa các grant này. Bản sửa giải quyết điểm bỏ sót do chờ Controller; nguyên nhân đầy đủ của mất gói lịch sử và chất lượng đoạn chuyển tiếp vẫn cần lượt đo tiếp theo.
