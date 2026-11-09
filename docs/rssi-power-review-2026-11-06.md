# Điều chỉnh công suất để kiểm tra roaming T11 → T1 — 06/11/2026

## Mục tiêu và giả thuyết

Người dùng tiếp tục báo di chuyển giữa các tầng/phòng chưa mượt sau thay đổi kênh. Log đã ghi nhiều lượt chuyển qua lại giữa AP phòng và hành lang, một số AP đích nhận -78 đến -84 dBm. Cấu hình phần lớn AP phòng và hành lang trước lượt này giống nhau: 2,4 GHz 10 dBm / 5 GHz 18 dBm, radio thực tế U7 thường 10/17. Điều chỉnh tạo chênh lệch công suất nhỏ giữa hành lang và phòng để kiểm tra giả thuyết vùng phủ phòng lấn đường di chuyển. Chưa chứng minh đây là nguyên nhân duy nhất; không cam kết mất gói bằng không bằng cấu hình từ xa.

Không siết Minimum RSSI. Thống kê WIFI_ROAMING từ 15:00 ngày 06/11 trong lượt đọc có 98 sự kiện unsuccessful (không gắn cờ RSSI/assistant), 11 successful có cờ assistant; chưa có sự kiện trong mẫu gắn cờ minimal_rssi. Do đó không có cơ sở kết luận hard-RSSI đang gây mọi lỗi hoặc tăng ngưỡng lên -70 sẽ sửa được. RSSI là mức nhận tín hiệu âm tại AP, khác công suất phát dương trong bảng dưới.

## Cấu hình được áp dụng

| Nhóm | Công suất cấu hình 2,4 GHz | Công suất cấu hình 5 GHz |
|---|---:|---:|
| 9 AP hành lang T2–T10 | 12 dBm | 20 dBm |
| AP phòng trong phạm vi | 8 dBm | 16 dBm |

Đây là mức cấu hình; công suất thực tế còn chịu giới hạn radio/quy định. Hậu kiểm hành lang: 2,4 GHz đều 12; 5 GHz bảy AP báo 17, hai AP báo 20. Không ép vượt giới hạn để đạt con số cấu hình.

Giảm mỗi băng phòng chỉ khi snapshot trực tiếp không có station yếu dưới -70 dBm, và đọc lại ngay trước ghi. Giữ băng 2,4 GHz T4-404 ở cấu hình cũ vì station -73; giữ băng 5 GHz T4-402 ở cấu hình cũ vì station -75. Chỉ giảm 1–2 dB cấu hình ở các phòng, không đồng loạt hạ xuống Low hoặc nâng toàn bộ lên High.

Phạm vi: 72 AP online được xét, 7 bảo vệ (4 AP T11, hai AP T1-Sảnh/T1-Phòng sách, T3-Bãi xe), 65 AP có điều chỉnh ít nhất một băng: 9 hành lang và 56 phòng. 55 băng phòng ng và 55 băng phòng na được chỉnh; hai ngoại lệ giữ như trên. Các AP offline không được ghi trong lượt này. AP cũ giữ mức thấp hơn mục tiêu nếu đã có; không nâng công suất phòng để đồng nhất máy cũ.

Giữ nguyên kênh/độ rộng đang có, Minimum RSSI, BSS Transition và cấu hình SSID. Các AP thường vẫn min-RSSI 5 GHz -80 theo rollout trước; 2,4 GHz giữ trạng thái hiện hành. Cấu hình riêng T11 và hai AP sảnh không đổi. Không xóa DHCP lease, không reset ledger, không thay lịch 00:59/13:00, không sửa MikroTik. Provision radio có thể làm máy đang bám nối lại ngắn; không xem mất gói trong giai đoạn ghi là kết quả walk test sau triển khai.

## Thực hiện và kiểm tra

Thử trước HL-T6, T6-603 và T6-605, đọc iwconfig xác nhận hành lang 12/17 thực tế, phòng 8/16, rồi áp dụng phần còn lại. Đây là thử khả năng nhận cấu hình, chưa phải phép thử đi bộ chứng minh giả thuyết.

Mỗi lần ghi có khóa Controller Redis; so sánh trường công suất trước ghi, giữ các trường radio khác, kiểm tra lại sau ghi. Một lượt đọc T4-401 chưa thấy thay đổi ngay; dừng và đối soát lại trước khi tiếp tục, lưu checkpoint, không phát lại toàn bộ các AP đã nhận. Tổng 65 MAC duy nhất được ghi, không mất hồ sơ rollback khi tiếp tục.

Hậu kiểm:

- 65/65 AP đọc lại được bằng SSH pin-key thông thường; cấu hình công suất mong muốn khớp Controller.
- 64 AP có VAP NXBST-2026 để đọc công suất trực tiếp qua iwconfig. AP Phòng họp 702 (70:a7:41:e8:d3:f2) không có VAP portal phù hợp trong mẫu; đọc iwconfig toàn radio riêng sau đó xác nhận 2,4 GHz 8 / 5 GHz 16. Như vậy đủ 65 AP có kiểm tra công suất runtime. Không báo thiếu VAP portal là lỗi quyền truy cập.
- Với 64 AP có VAP phù hợp: 54 băng phòng ng báo 8, 54 băng phòng na báo 16; 9 ng hành lang báo 12; 7 na hành lang báo 17 và 2 báo 20. Các băng ngoại lệ không nằm trong số băng đã thay đổi.
- Audit forwarding trực tiếp 72 AP sau triển khai không lỗi SSH và không thấy station NXBST-2026 có ledger active bị thiếu allow-set/quyền trong snapshot.
- SSID/WLAN và radio của AP không thuộc phạm vi thay đổi khớp snapshot trước. Phiên MAC 3a:10:9b:c5:37:d7 tiếp tục active, authorizedAt/expiresAt giữ nguyên, worker không pending trong mẫu cuối; không gọi đó là xác nhận Internet không gián đoạn khi di chuyển.

## Walk test còn chờ

Giữ cùng máy, cùng NXBST-2026 và phiên còn hiệu lực, không Quên mạng/tắt bật WiFi. Báo giờ bắt đầu; đi T11 → T1, dừng vài giây ở cửa phòng/hành lang/cầu thang. Ping gateway 192.168.0.1 ở lượt xuống và 8.8.8.8 ở lượt lên để tách liên kết WiFi/gateway khỏi Internet/cấp quyền. Đối chiếu theo AP nguồn/đích, băng tần, tín hiệu, thời điểm association và forwarding. Ping Internet đơn lẻ chưa định vị được nguyên nhân. Nếu vùng chuyển tiếp không đạt tín hiệu đủ tốt, cần khảo sát vị trí/lắp đặt, không tiếp tục siết RSSI để ép chuyển sang AP đích yếu.

## Backup và rollback

Dữ liệu private trong .tmp/rssi-review-20261106/: before.json, plan.json, applied-pilot.json, applied-fleet.json, verified.json, forwarding.json. Không commit dữ liệu thô hoặc thông tin controller. Có thể sao lưu ra nơi vận hành bảo mật. Script chạy từ container hiện tại dùng các bản ghi /tmp/rssi-review-applied-{pilot,fleet}.json; sau recreate container cần chép lại từ backup host.

Rollback chỉ các trường tx_power/tx_power_mode đã ghi, so sánh giá trị hiện tại với giá trị của rollout, dừng khi drift; giữ các kênh và thiết lập khác. Có TARGET_AP_MAC để phục hồi một AP:

```bash
docker exec -e ROLLBACK_RF_POWER=20261106 -e TARGET_AP_MAC=<MAC> wifi-marketing-backend node /app/tmp/rssi-review-rollback.cjs
```

Chưa chạy rollback công suất. Không có thay đổi mã ứng dụng hoặc image Docker trong lượt này.

Nguồn tham chiếu: [Ubiquiti Minimum RSSI](https://help.ui.com/hc/en-us/articles/221321728-Understanding-and-Implementing-Minimum-RSSI) giải thích ngắt dưới ngưỡng và nguy cơ bất ổn nếu không có AP đích tốt; [SSID/AP settings](https://help.ui.com/hc/en-us/articles/32065480092951-UniFi-WiFi-SSID-and-AP-Settings-Overview) mô tả BSS Transition và band steering. Các mức công suất ở đây là thử nghiệm vận hành theo dữ liệu hiện có, không phải thông số hãng bảo đảm cho mọi phòng.


Cập nhật sau lượt đi T11 → T6: người dùng báo lỗi còn ở T10 → HL-T9. Cấu hình mới cho ba AP chuyển tiếp và hai AP tầng 1, cùng giới hạn xác minh, nằm trong [hl10-hl9-roaming-2026-11-06.md](hl10-hl9-roaming-2026-11-06.md). Baseline mới này thay thế trạng thái Minimum RSSI của HL-T10/T9/T2 và công suất hai AP T1 trong các mục trước.
