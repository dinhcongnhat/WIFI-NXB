# Đối chiếu mất mạng khi roaming — 07/11/2026

Cập nhật sau lượt này: đã tái hiện lỗi guest authorization trên T6-601 lúc 13:43; xem [bản sửa đối soát toàn hệ thống](roaming-authorization-fleet-2026-11-07.md). Các kết luận chưa tái hiện dưới đây chỉ áp dụng lượt đo trước 13:40.

## Phạm vi và kết luận

Máy thử 192.168.2.51, MAC 3a:10:9b:c5:37:d7, SSID NXBST-2026. Phản ánh ban đầu: 502 → hành lang T5 → T4, vẫn có sóng nhưng mất Internet nhiều phút; ảnh khoảng 13:23–13:24 có ICMP Time Exceeded từ 192.168.0.1 và 192.168.168.169.

Đã kiểm tra trực tiếp khoảng 13:31–13:40 giờ Việt Nam. **Chưa xác nhận nguyên nhân của lần mất mạng nhiều phút trong ảnh.** Không lấy ping từ AP quản trị thay cho trải nghiệm điện thoại. Lượt bắt gói mới thấy các đoạn có phản hồi Internet; có khoảng trống giữa các cửa sổ nên không kết luận toàn hành trình không mất gói.

## Router và đường có dây

- MikroTik: LAN 192.168.0.1/22, management 192.168.0.2, còn alias 192.168.1.1/22 từ đợt khôi phục trước.
- PPPoE local 103.238.68.47, peer 192.168.168.169. Peer trong ảnh thuộc đường WAN, không phải AP trùng IP.
- Snapshot route: một default qua pppoe-out1; không có routing rule hoặc bảng policy riêng; mangle chỉ clamp TCP MSS ngoài các counter fasttrack.
- NAT Internet: masquerade LAN /22 qua PPPoE; không thấy rule sửa TTL.
- Traceroute HL-T4 và HL-T5: 192.168.0.1 → 192.168.168.169 → 103.88.113.1 → 103.88.113.0 → * → 8.8.8.8. Đến đích khoảng 17,6 ms; không thấy hop lặp trong lượt này.
- 73 AP trong Controller, 72 online. Không có IP quản trị trùng nhau trong snapshot Controller. Đây không phải phép chứng minh không có xung đột với thiết bị ngoài Controller.
- 72 AP online đều đọc được route và ping 3/3 tới gateway, 3/3 tới 8.8.8.8. Tổng 432 phản hồi / 432 gói trong phép đo ngắn đường có dây, không phải walk test WiFi.
- T3-305 uplink đang 100 Mbps; các AP online còn lại báo 1 Gbps/full duplex. Không ép tốc độ hoặc thay đổi cổng trong lượt này.

Time Exceeded có thể xuất hiện khi TTL probe đặt thấp hoặc có đường vòng; bản thân ảnh không phân biệt được. Cần header gói gửi tại thời điểm lỗi. Tài liệu [MikroTik Traceroute](https://help.mikrotik.com/docs/spaces/ROS/pages/130220138/Traceroute) mô tả cách probe TTL tăng dần tạo phản hồi Time Exceeded.

## Điện thoại và lượt đi thực tế

- Ban đầu Controller thấy máy trên HL-T6, tín hiệu khoảng -67 dBm, authorized=true; ledger còn active, hết hạn 00:59 ngày 08/11 theo giờ Việt Nam, không resetRequired. Không tạo phiên mới/gia hạn trong lượt kiểm tra.
- Đã thu gói thật của 192.168.2.51 trên br0 của các AP. Ping gửi TTL 64, phản hồi 8.8.8.8 TTL 119, chưa bắt được ICMP Time Exceeded trong các cửa sổ này.
- Các cửa sổ bắt được: HL-T6 29 request/29 reply; HL-T5 14/14; HL-T4 40/40; HL-T3 7/7; HL-T2 13/13; T1-Phòng sách 8/8. Đây là số gói trong các cửa sổ hữu hạn (khoảng 7 giây mỗi lần), không phủ liên tục mọi thời điểm chuyển AP. Một số cửa sổ chứa ping tới đích khác nên không coi tất cả là riêng 8.8.8.8.
- Khoảng 13:35:41 sang HL-T5, khoảng 13:36:01 sang HL-T4. Tại 13:36:12, Controller vẫn báo HL-T5 nhưng hostapd trực tiếp trên HL-T4 xác nhận [AUTH][ASSOC][AUTHORIZED], RSSI -49; AP cũ trả FAIL cho STA. Đây là bằng chứng độ trễ telemetry Controller; chưa đủ kết luận nó gây mất mạng lần trước.
- Tiếp tục thấy HL-T3 → HL-T2 → T1-Phòng sách → T1-Sảnh; log AP còn ghi máy quay lên các tầng trên và về HL-T6 khoảng 13:39:21.
- Có snapshot thoáng qua T5-503 thấy MAC chưa authorized/không trong guest_authorized_mac, nhưng kiểm tra hostapd sau đó STA đã không còn. Không cấp quyền theo snapshot cũ hoặc kết luận đây là máy đang bị chặn.
- T1-Phòng sách có cửa sổ ipset test đầu lượt báo chưa có MAC nhưng sau đó trong cửa sổ tcpdump đã có ping hai chiều. Quyền có thể được mở trong lúc cửa sổ đang chạy; chưa thể dùng hai mẫu lệch thời điểm này để kết luận ipset không thực thi đúng. Nhãn `forwarding` trong helper chỉ biểu thị membership tại thời điểm đọc. Cần đối chiếu hostapd, driver/native và gói tin cùng thời điểm.
- Log `WPA: Send/Receive FT ... UBNT ROAM` trên SSID mở không được dùng làm bằng chứng thiết bị đang sử dụng 802.11r; log association vẫn auth_algo=open.

## Thay đổi đã thực hiện

Đợt quét đầu không đọc được 3 AP vì SSH host identity khác bản lưu:

| AP | MAC |
|---|---|
| T3-306 | a4:f8:ff:30:66:4b |
| T9-904 | a4:f8:ff:32:b8:ce |
| T6-603 | a4:f8:ff:32:d1:0d |

Với từng AP đã đối chiếu AP online/adopted, fingerprint Controller, ARP IP/MAC duy nhất, MAC đọc qua SSH được fingerprint Controller xác thực. Sau đó backup pin cũ/mới, ghi DB compare-and-swap, tắt chấp nhận key qua Controller, đọc lại thành công bằng pin mới. Không tắt host-key verification của ứng dụng. Đợt quét sau đọc đủ 72 AP, không lỗi SSH. Việc này khôi phục khả năng kiểm tra/khôi phục phiên trên ba AP; chưa chứng minh chúng gây sự cố T5 → T4.

Không đổi công suất/kênh/Minimum RSSI, WLAN, NAT, route, DHCP, lịch reset, .env hay image Docker trong lượt này. Không ngắt điện thoại hoặc thu hồi phiên đang có mạng. Observer vẫn giữ pilot HL-T9; không tuyên bố đã mở observer mọi AP.

## Giới hạn và bước tiếp theo

Cần đối chiếu kết quả trên điện thoại của lượt đi mới. Nếu lỗi tái diễn, giữ máy ở vị trí lỗi để bắt cùng lúc AP đích và gateway: phân biệt không có echo request đến AP, có request không reply, hay reply đã về AP nhưng không đến điện thoại. Chỉ chỉnh RF hoặc phần đồng bộ quyền sau khi xác nhận điểm mất gói; tăng công suất thêm không tự sửa được mọi nguyên nhân.

Endpoint legacy stat/event bị Controller từ chối trong lượt này; dùng log hostapd/stahtd/driver đọc trực tiếp. Log portal trong cửa sổ có retry cleanup AP còn tồn đọng; đó chưa phải bằng chứng thu hồi nhầm MAC đang thử. Không xóa các hàng retry để làm đẹp trạng thái.

## Bằng chứng và rollback

Private `.tmp/route-20261107/` (thư mục 700, file 600): before.json, probe.json, fleet.json, fleet-after.json, paths.json, traces.jsonl, watch.jsonl, watch-lower.jsonl, aplogs.json, backend-window.log và pin-{t3-306,t9-904,t6-603}.json. Không commit snapshot thô.

Rollback pin chỉ khi danh tính SSH thực tế đã được xác minh tương ứng với pin cũ: so sánh DB đang bằng `after`, rồi khôi phục `before` đúng từng key bằng compare-and-swap. Không phục hồi mù pin cũ vì hiện pin cũ đã bị AP từ chối. Không có thay đổi radio/router/app cần rollback trong lượt này.
