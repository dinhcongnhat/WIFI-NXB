# Mất gói khi roaming cầu thang — 06/11/2026

## Bằng chứng và phạm vi

Đối chiếu hai IP 192.168.2.51 (3a:10:9b:c5:37:d7) và 192.168.2.87 (aa:59:2e:4c:e7:ee). Ảnh đầu phản ánh mất gói 20–30% khoảng 16:10–16:11; ảnh bổ sung tầng 2 → 1 khoảng 16:43–16:44 phản ánh timeout liên tiếp. Giờ trong báo cáo là Asia/Ho_Chi_Minh. Không reset phiên, không xóa DHCP lease trong lượt điều tra này.

Log lấy read-only từ UniFi Network 10.6.109, collection unifi_stat.wifi_connectivity_event; kết hợp stat/sta, stat/device, mca-dump, ipset và radio runtime qua SSH đã pin khóa. Không coi Controller authorized hoặc roaming successful là bằng chứng chuyển tiếp Internet liên tục.

- 192.168.2.87 chuyển T6-605 ↔ T6-603 nhiều lần 16:13:18–16:13:54; một số AP đích nhận -78 đến -80 dBm.
- 192.168.2.51 có lượt T6-605 → T6-607 không thành công lúc 16:20:35; disconnect_duration=4000 trong log. Có các lượt khác vào AP với tín hiệu -79 đến -84 dBm.
- Riêng lượt tầng thấp: 16:42:44 HL-T3 → HL-T2 (-75 dBm); 16:42:57 HL-T2 (-71) → T1-Phòng sách (-74); 16:43:32 T1-Phòng sách (-65) → T1-Sảnh (-71). Lúc 16:44:37 có sự kiện rời T1-Sảnh với -87 dBm. Những số đo là tín hiệu tại AP, không phải khảo sát vị trí người dùng.
- Các sự kiện nêu trên không gắn cờ triggered_by_minimal_rssi hoặc triggered_by_roaming_assistant. Chưa đủ bằng chứng quy lỗi riêng cho một trong hai tính năng.
- Ledger của hai MAC còn active, authorizedAt không đổi, hết hạn đúng 00:59 ngày 07/11. Không phải tác vụ reset 13:00.
- Có mẫu stat/sta trễ hơn thời điểm đọc khoảng 77 giây, AP/ledger không luôn cùng vị trí. Worker phụ thuộc telemetry Controller nên còn độ trễ; chưa đo được thời gian mất forwarding tại đúng lượt tầng 1 để kết luận nguyên nhân duy nhất.

Mẫu trực tiếp AP T3-306 chứa station aa:59... có idle bằng uptime, số gói rất ít; lần kiểm tra hostapd sau đó không còn station. Không dùng riêng mca station cũ làm bằng chứng máy đang thực sự kết nối. Thời điểm hai phép đọc khác nhau nên cũng chưa chứng minh lỗi parser.

## Thay đổi đã thực hiện

### Khóa tin cậy AP T6-607

Audit SSH báo Host denied (verification failed). Đây là một lỗi thực tế ngăn backend đọc AP để xác nhận quyền khi máy roaming tới AP này. Chỉ cập nhật pin sau khi:

1. Đối chiếu fingerprint qua Controller adopted.
2. Đối chiếu địa chỉ IP/MAC trong ARP MikroTik.
3. Đăng nhập kênh xác thực và đọc MAC của AP.
4. Lưu backup pin, ghi compare-and-swap rồi đăng nhập lại bằng kiểm tra pin thông thường.

Không tắt kiểm tra host key toàn hệ thống. Việc sửa pin không chứng minh mọi mất gói có cùng nguyên nhân.

### Kênh 5 GHz

Dùng báo cáo lân cận uplink_table từ 72 AP online có uplink dây. Phát hiện 9 cặp cùng kênh có mức thu >= -70 dBm. Lập đồ thị các cặp thu >= -85 dBm; chọn thay đổi ít kênh, chỉ U7 LR (model Controller UAPA6B3), bảo vệ AP T11 và hai AP sảnh/phòng sách. Điểm chi phí đồng kênh là mô hình phục vụ chọn cấu hình, không phải % giảm nhiễu hoặc thông lượng đo được. Dữ liệu lân cận có thể khác thời điểm, chưa thay thế khảo sát RF.

| AP | Kênh cũ → mới | Đọc radio trực tiếp sau ghi |
|---|---|---|
| T4-403 | 44 → 36 | 36 |
| T5-506 | 44 → 36 | 36 |
| T9-905 | 36 → 40 | 40 |
| T2-202 | 44 → 36 | 36 |
| T6-605 | 40 → 36 | 36 |
| HL-T7 | 36 → 40 | 40 |
| T6-607 | 40 → 149 | 149 |
| T6-601 | 44 → 36 | Vẫn 44; đã trả Controller về 44 |
| T8-803 | 40 → 36 | Vẫn 40; đã trả Controller về 40 |

Controller đọc lại đủ 9 cấu hình, nhưng chỉ 7 AP xác nhận đúng kênh bằng iw dev. Hai AP còn lại đã có cfgversion khớp nhưng radio vẫn kênh cũ. Đã rollback riêng trường channel trên Controller về 44/40 tương ứng, đọc lại thành công; kết quả cuối giữ 7 thay đổi đã xác minh runtime. Không reboot hoặc force-provision trong giờ đang sử dụng để ép kết quả. Trước ghi đã kiểm tra kênh có trên iw list và không bị disabled/no-IR/radar. Tất cả vẫn 20 MHz. Không chỉnh công suất, Minimum RSSI, SSID, VLAN, DHCP, NAT hoặc reset lịch trong lượt đổi kênh.

## Hậu kiểm

- Audit trực tiếp 72 AP online sau ghi: đọc được tất cả, không lỗi pin/SSH trong mẫu.
- Không thấy station NXBST-2026 có ledger active đang bị thiếu quyền forwarding trong snapshot đó. Đây là snapshot, không chứng minh không có khoảng trống khi di chuyển.
- HL-T4/T5/T6 và T3-306: gateway 3/3, 8.8.8.8 3/3, không mất gói trong mẫu; không dùng để suy ra WiFi không mất gói.
- HL-T2, T1-Sảnh, T1-Phòng sách: mỗi AP gateway 5/5, trung bình 0,493/0,498/0,494 ms; 8.8.8.8 5/5, trung bình 17,944/17,540/17,532 ms. Đây là đường quản trị có dây, đo sau thời điểm người dùng báo lỗi.
- T1-Sảnh/T1-Phòng sách giữ Minimum RSSI disabled, công suất cấu hình 2,4 GHz 18 / 5 GHz 23; HL-T2 giữ 10/18 và min-RSSI 5 GHz -80. Không kết luận tăng min-RSSI sẽ sửa được cầu thang.

## Việc còn cần xác minh

Bắt đồng thời ICMP gateway và Internet từ điện thoại khi đi HL-T2 → T1-Phòng sách → T1-Sảnh; đọc association và forwarding trên cả AP nguồn/đích theo giây. Cần phân biệt khoảng mất sóng/association, bridge/ARP và chậm khôi phục quyền. Chưa có phép đo gateway từ điện thoại tại vị trí lỗi, chưa tuyên bố hết mất gói. Nếu vùng cầu thang không có AP đích với tín hiệu đủ tốt thì phải điều chỉnh vị trí/vùng phủ theo khảo sát; siết RSSI không tạo thêm vùng phủ.

Nguồn: [Ubiquiti Minimum RSSI](https://help.ui.com/hc/en-us/articles/221321728-Understanding-and-Implementing-Minimum-RSSI), [tối ưu WiFi và latency](https://help.ui.com/hc/en-us/articles/221029967-Optimizing-WiFi-Connectivity-and-Reducing-Latency).

## Rollback

Backup private: .tmp/staircase-loss-20261106/before-channels.json, pin607-backup.json; kế hoạch channel-plan.json. Các file có dữ liệu vận hành, không đưa vào commit/public.

Script runtime /app/tmp/staircase-rollback-channels.cjs dùng khóa Controller, so sánh kênh hiện tại với kênh đã ghi, chỉ trả trường channel về giá trị trước, dừng nếu drift; giữ mọi thuộc tính radio khác. Có thể phục hồi từng AP bằng TARGET_AP_MAC. Đã chạy riêng T6-601 và T8-803 để giữ cấu hình khớp radio thực tế. Với 7 AP còn lại, chỉ chạy khi quyết định rollback:

```bash
docker exec -e ROLLBACK_STAIRCASE_CHANNELS=20261106 -e TARGET_AP_MAC=<MAC> wifi-marketing-backend node /app/tmp/staircase-rollback-channels.cjs
```

Không trả pin cũ đang sai nếu AP không trình bày đúng khóa đó. Không có thay đổi mã ứng dụng trong lượt này, không cần rebuild Docker cho các thay đổi Controller/pin DB.
