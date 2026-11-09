# Roaming NXBST-2026 và SSL — 05/11/2026

> Cập nhật tiếp theo: cờ 802.11r đã được bật theo yêu cầu; xem [Portal performance và giới hạn FT thực tế](portal-performance-2026-11-05.md). Bảng bên dưới phản ánh thời điểm đợt roaming/SSL trước thay đổi này.

## Phạm vi

Thay cấu hình roaming theo yêu cầu mới cho NXBST-2026, tắt Minimum RSSI trên 58 U7 LR thường và cài wildcard SSL cho wifi.nxbctqg.net. Giữ nguyên radio hai AP PHÒNG HỌP T11 - 1 / T11 - 2 (`a4:f8:ff:32:c5:58`, `a4:f8:ff:32:b4:b7`); SSID WIFI PHÒNG HỌP và Management-Wifi không đổi. Không sửa MikroTik, VLAN, DHCP, lịch reset, session ledger hay chính sách miễn xác thực.

## Cấu hình

| Mục | Sau thay đổi |
| --- | --- |
| NXBST-2026 WiFi band | 2.4 + 5 GHz |
| Band Steering | Bật, ưu tiên 5 GHz |
| BSS Transition | Bật |
| Roaming Assistant 5 GHz | Bật, -75 dBm; cần đo đi bộ để hiệu chỉnh |
| Fast Roaming 802.11r | Giữ tắt; chưa thử nghiệm riêng trên thiết bị khách |
| Minimum RSSI | Tắt trên hai radio của 58 AP thường; T11 giữ nguyên |
| Kênh / độ rộng | Giữ phân bổ hiện có; 2.4 GHz 1/6/11, 20 MHz; 5 GHz 20 MHz |
| Công suất | Giữ giá trị hiện có, phần lớn custom 10 dBm / 18 dBm; một số AP đã được đặt Medium trước đợt này |

Không mở rộng đồng loạt 5 GHz sang 40 MHz: kế hoạch hiện có tái sử dụng các kênh 20 MHz liền nhau như 36/40 và 149/153. Gộp sang 40 MHz làm các cặp này trùng phổ; cần một kế hoạch kênh mới và kiểm thử tải trước. Không chạy Channel AI hoặc scan chủ động toàn hệ thống trong đợt này. Các AP đang có dây được giữ đường uplink hiện hữu, không thay cấu hình mesh toàn site.

Roaming Assistant có từ Network 9.2; theo [Ubiquiti](https://help.ui.com/hc/en-us/articles/32065480092951-UniFi-WiFi-SSID-and-AP-Settings-Overview), nó gửi BSS transition và thông báo client sẽ bị dissociate dưới ngưỡng. Vì vậy đây không phải bảo đảm chỉ gợi ý mà không bao giờ ngắt. Điện thoại quyết định AP và Auto-Join; cấu hình không bảo đảm chọn AP gần nhất theo khoảng cách vật lý. [Minimum RSSI](https://help.ui.com/hc/en-us/articles/221321728-Understanding-and-Implementing-Minimum-RSSI) cần khảo sát vùng phủ trước khi bật lại.

### Ánh xạ API đã kiểm chứng

Controller Network 10.6.109 dùng legacy `/api/s/default/rest/wlanconf/{id}`. Trường form `band_steering_enabled` bị legacy endpoint bỏ qua; đã phát hiện qua readback và không tiếp tục rollout radio ở lần đó. JavaScript UI cài trên controller (`91135.d364a795da6a83e25624.js`) ánh xạ Band Steering sang `no2ghz_oui`. Sau khi dùng đúng trường này, đọc lại xác nhận `true`.

Patch WLAN cuối: `wlan_bands=["2g","5g"]`, `wlan_band="both"`, `no2ghz_oui=true`, `bss_transition=true`, `roaming_assistant_na_enabled=true`, `roaming_assistant_na_rssi=-75`. Các trường bảo mật, captive portal, nhóm AP và lịch giữ nguyên. Radio table chỉ thay `min_rssi_enabled=false` trên ng/na; không đổi channel/ht/tx power. Giữ lease Redis `campaign-hotspot:lock`, kiểm tra drift và readback từng AP. Canary ít khách đã provision thành công trước rollout các AP còn lại.

## SSL

- Đã kiểm tra public key của certificate và private key trùng nhau; không xuất nội dung khóa.
- Subject/SAN `*.nxbctqg.net`, `nxbctqg.net`; issuer GeoTrust TLS RSA CA G1, chain tới DigiCert Global Root G2.
- Hạn: 29/10/2026–15/05/2027 UTC. `openssl verify` với hostname wifi.nxbctqg.net đạt.
- Caddy dùng fullchain và key ở `deploy/certs/`, bind mount read-only vào `/etc/caddy/certs`. Khóa và thư mục thuộc root, mode 600/700 để Caddy đọc được với `cap_drop: ALL`. Đường dẫn khóa gốc và thư mục cert được thêm vào .gitignore.
- Validate Caddy đạt trước rollout. Lần chạy đầu phát hiện file thuộc user nxb nên root không có DAC override không đọc được; đã sửa owner root và kiểm tra HTTPS trở lại 200. Chỉ recreate/restart proxy, không restart backend/frontend/controller.
- Chứng chỉ phục vụ xác minh bằng fingerprint SHA256 `7F:B7:7B:21:94:B2:10:D6:C1:9B:28:55:CE:7D:26:0D:80:5B:01:2C:EC:4A:50:F2:AF:78:2B:CD:31:11:8F:BF`.
- Đây là chứng chỉ tĩnh do đơn vị cung cấp: **không tự gia hạn bằng ACME**. Gia hạn và thay fullchain/key trước 15/05/2027; giữ owner root và mode 600, validate với đúng mount/capabilities rồi restart proxy, kiểm tra chain/hostname/fingerprint lại.
- Thay đổi file Caddy đã chuẩn bị ở đợt CAPPORT trước cũng được nạp: route API seal header, nhưng CAPPORT vẫn disabled. Không bật Option 114 hoặc đổi đường NAT/DNS; SSL không tự giải quyết điều kiện nguồn IP CAPPORT.

## Kiểm thử tại chỗ

Dùng iPhone và laptop đã xác thực, ghi MAC/IP/AP và hạn phiên. Đi qua các phòng/tầng, theo dõi AP/BSSID, RSSI, ping và việc giữ nguyên hạn phiên. Kiểm tra cả máy chỉ hỗ trợ 2.4 GHz; trước consent phải bị chặn Internet ngoài pre-authorization. Không bật 802.11r toàn mạng để thử; dùng SSID/AP pilot và nhóm thiết bị kiểm soát nếu triển khai thử nghiệm tiếp.

Ngưỡng Assistant -75 là thử nghiệm vận hành; nếu thiết bị ở góc phòng bị rớt khi chưa có AP thay thế đủ sóng, khôi phục riêng ngưỡng -78 theo backup. Không đánh giá roaming chỉ bằng số vạch sóng hoặc khoảng cách đến AP.

## Backup và rollback

Snapshot nhạy cảm và scripts nằm trong `.tmp/roaming-ssl-20261105/` mode 700, không đưa lên Git. `before.json`, `plan.json`, `after.json`, `verified.json`, `apply.log`, `verify.log` ghi bằng chứng. Rollback script chỉ khôi phục trường của đợt này, có kiểm tra drift, giữ lease và loại trừ T11. Chưa chạy rollback.

```bash
docker cp .tmp/roaming-ssl-20261105/common.cjs wifi-marketing-backend:/app/roaming-ssl-common.cjs
docker cp .tmp/roaming-ssl-20261105/plan.json wifi-marketing-backend:/tmp/roaming-ssl-plan.json
docker cp .tmp/roaming-ssl-20261105/rollback.cjs wifi-marketing-backend:/app/roaming-ssl-rollback.cjs
docker exec -e ROAMING_ROLLBACK_CONFIRM=20261105 wifi-marketing-backend node /app/roaming-ssl-rollback.cjs
```

SSL rollback: khôi phục `Caddyfile.before` về `deploy/Caddyfile.wifi-domain`, `compose.before.yml` về `compose.wifi-domain.yml`, validate và recreate riêng `wifi-domain-proxy` với Compose hiện hành. Caddy data volume giữ chứng chỉ ACME cũ; không xóa volume. Không rollback radio/ứng dụng chỉ vì cần thay SSL.

## Kết quả xác minh — 22:15 giờ Việt Nam

- Controller lưu đúng 58/58 radio table mong muốn (57 AP cần ghi, 1 AP đã tắt RSSI từ trước). 55 AP thường online đã báo `known_cfgversion == cfgversion`; 3 AP thường offline chờ nhận: T9 - 903, HL - T10, T9 - 901, T7 - 704.
- Đọc SSH có xác minh fingerprint/MAC thành công trên 47/55 AP online; 8 AP dưới đây bị host pin mismatch, chưa xác minh trực tiếp và chưa thay pin. Chưa thể kết luận nguyên nhân khóa khác chỉ từ tên hoặc IP trong controller.

| AP | MAC |
| --- | --- |
| HL - T6 | a4:f8:ff:32:b8:17 |
| HL - T3 | a4:f8:ff:32:ce:c4 |
| HL - T4 | a4:f8:ff:32:d0:e9 |
| HL- T8 | a4:f8:ff:32:9b:64 |
| HL - T11 | a4:f8:ff:32:d0:b0 |
| HL - T7 | a4:f8:ff:32:c4:ce |
| HL - T5 | a4:f8:ff:32:ce:df |
| HL - T9 | a4:f8:ff:32:b8:74 |

- Ba mẫu runtime T3-302, T3-303, T6-603 xác nhận `no2ghz_oui=enabled` trên VAP mục tiêu và BSS Transition bật; không có cấu hình `minrssi` đang bật trong system.cfg. `bandsteering.status=disabled` là cơ chế toàn AP cũ, không phải trường per-WLAN mà giao diện hiện tại gửi. Không bật cơ chế cũ thêm để tránh hai chính sách chồng nhau.
- So sánh snapshot xác nhận mọi giá trị cũ trên hai WLAN khác và radio hai AP phòng họp T11 giữ nguyên. Chưa có phép đo đi bộ hoặc bài thử 802.11r.
- HTTPS public trả đúng fingerprint mới, Portal HTTP 200/TLS verify 0; CAPPORT trả 503 vì chưa bật. Không thay session policy hay kích hoạt Reset trong lượt này.

Cập nhật sau đó: đã đối chiếu và sửa pin tám AP hành lang, thêm DNS nội bộ cho Portal; xem [audit latency/roaming](latency-roaming-audit-2026-11-05.md). Các số liệu lỗi pin phía trên là lịch sử trước lần sửa này.
