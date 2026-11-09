# Cấu hình radio và roaming UniFi — 03/11/2026

## Cập nhật Minimum RSSI — 03/11/2026 21:53:16 UTC+7

Đã bật Minimum RSSI cho cả hai radio 2,4 GHz và 5 GHz của đủ **60 U7 LR**. Hiện **17 AP online / 43 AP offline**. Cả 17 AP online đã được kiểm tra MAC và cấu hình thực tế bằng SSH, xác nhận `stamgr.*.minrssi.status=true` trên cả hai radio. 43 AP offline đã đọc lại đúng cấu hình RSSI lưu trên controller và chờ nhận khi kết nối lại.

| Nhóm | Minimum RSSI |
| --- | --- |
| 58 AP thông thường | -80 dBm |
| PHÒNG HỌP T11 - 1 | -75 dBm |
| PHÒNG HỌP T11 - 2 | -75 dBm |

AP ngắt thiết bị khi mức tín hiệu AP đo thấp hơn ngưỡng; thiết bị tự chọn AP khác trong **cùng SSID** nếu có AP thay thế phù hợp. Hệ thống không tự chuyển điện thoại sang một SSID khác chưa lưu hoặc chưa xác thực. Roaming Assistant -78 dBm và BSS Transition đã cấu hình trước vẫn giữ nguyên. Ngưỡng cứng T11 -75 dBm có thể ngắt thiết bị trước ngưỡng Roaming Assistant chung.

Đây là ngưỡng khởi đầu cần đo ở cửa/góc phòng. “1–2 vạch” trên điện thoại không có cách quy đổi chính xác chung sang RSSI từ phía AP, nên chưa thể bảo đảm ngắt đúng lúc bước ra khỏi phòng. Khi không có AP khác đủ sóng, thiết bị có thể mất mạng hoặc bị ngắt lặp lại; Minimum RSSI không tạo thêm vùng phủ. Không có kết quả đi bộ đo tại chỗ trong đợt này. Tham khảo [hướng dẫn Minimum RSSI của Ubiquiti](https://help.ui.com/hc/en-us/articles/221321728-Understanding-and-Implementing-Minimum-RSSI).

Cấu hình được lưu trên từng AP **đã adopt** của controller. Khi AP có nguồn, nhận IP, kết nối được controller và hoàn tất inform/provision, AP tự nhận cấu hình; không cần mở web bấm áp dụng lại. AP mới chưa adopt hoặc đã factory reset cần adopt trước. Bằng chứng thực tế: T3 - 305 (`a4:f8:ff:30:62:8e`) từ offline ở đợt RF ban đầu đã online ở đợt này và xác nhận đúng cấu hình kênh/công suất lưu sẵn.

Đợt này chỉ gửi thay đổi `min_rssi_enabled` và `min_rssi` trong radio table. Đọc lại đủ 60 AP xác nhận kênh, độ rộng, công suất và các trường radio khác giữ nguyên. Mọi giá trị đã tồn tại trước đó trên các SSID và các setting `guest_access`, `country`, `radio_ai`, `connectivity` vẫn khớp. Trong thời gian áp dụng, controller bổ sung các trường mặc định còn thiếu cho `WIFI PHÒNG HỌP`; không có giá trị cũ nào của SSID này bị đổi. Không thao tác MikroTik, DHCP, PPPoE, bridge hay switch.

Snapshot và log của đợt RSSI: `.tmp/rssi-policy-20261103/` (thư mục 700, JSON 600). `plan.json` chứa radio table trước/sau; `before.json`/`after.json` chứa dữ liệu nhạy cảm, không chia sẻ công khai; `validation.json` lưu xác minh thực tế 17 AP.

Để khôi phục riêng thay đổi RSSI sau khi quyết định khôi phục:

```bash
docker cp .tmp/rssi-policy-20261103/common.cjs wifi-marketing-backend:/app/rssi-common.cjs
docker cp .tmp/rssi-policy-20261103/plan.json wifi-marketing-backend:/tmp/rssi-plan.json
docker cp .tmp/rssi-policy-20261103/rollback.cjs wifi-marketing-backend:/app/rssi-rollback.cjs
docker exec -e RSSI_ROLLBACK_CONFIRM=20261103 wifi-marketing-backend node /app/rssi-rollback.cjs
```

Thêm `-e RSSI_ROLLBACK_MAC=<mac>` vào lệnh `docker exec` nếu chỉ khôi phục một AP. Script giữ lease và dừng nếu radio bị sửa khác sau đợt này. Muốn khôi phục cả đợt RF trước, cần khôi phục RSSI trước, rồi kiểm tra snapshot trước khi dùng script RF cũ. Cần xác minh AP đã nhận lại cấu hình sau khi khôi phục.

Phần bên dưới là lịch sử đợt RF ban đầu. Số lượng online/offline và trạng thái RSSI trong phần lịch sử phản ánh thời điểm đợt đầu.


Đã áp dụng cấu hình trên controller `100.122.50.90:8443`, site `default`. Lần kiểm tra: 03/11/2026 20:33:40 UTC+7.

## Lịch sử đợt RF ban đầu: kết quả và giới hạn

Controller có 60 U7 Long-Range (model nội bộ `UAPA6B3`, firmware `8.0.76.16823`). Trước và sau thay đổi có 16 U7 LR online, 44 offline. Cấu hình mong muốn đã được đọc lại đúng trên controller cho cả 60 AP. Chỉ 16 AP online đã được xác minh hoạt động bằng SSH, kiểm tra MAC, fingerprint SSH, `/tmp/system.cfg` và kênh/độ rộng radio đang chạy bằng `iw`. 44 AP còn lại chỉ có cấu hình chờ; chưa thể xác minh hay đo RF trên thiết bị cho đến khi chúng kết nối lại. Không có địa chỉ IP cũ nào của 44 AP offline phản hồi TCP/22 trong lần kiểm tra ngắn.

16 AP online đều báo uplink có dây 1 Gbps, đã xác nhận phiên bản cấu hình hiện tại. Kiểm tra từ máy chủ tới IP quản trị từng AP: 5 gói/AP, tổng 80/80 gói nhận được, RTT trung bình khoảng 0,47–0,56 ms. Đây là kiểm tra đường quản trị có dây; chưa chứng minh chất lượng WiFi tại từng phòng hoặc khi chuyển vùng. API health của `wifi.nxbctqg.net` trả trạng thái `ok` sau thay đổi.

Chưa có kết quả đi bộ đo chuyển vùng từ thiết bị người dùng. Mặt bằng, vật liệu tường và vị trí chính xác của các AP chưa được đo khảo sát. Tên tầng/phòng được dùng làm giả thiết bổ sung cho phân bổ kênh, kết hợp dữ liệu BSSID lân cận và bộ nhớ khảo sát thụ động sẵn có; đây là cấu hình ban đầu cần hiệu chỉnh khi đủ AP online. Dữ liệu khách tại thời điểm kiểm tra ít, không đại diện tải giờ cao điểm.

## Cấu hình đã áp dụng

| Phạm vi | 2,4 GHz | 5 GHz |
| --- | --- | --- |
| 58 AP thông thường | 20 MHz; kênh 1/6/11; custom 10 dBm | 20 MHz; kênh cố định thuộc 36/40/44/48/149/153/157/161; custom 18 dBm |
| PHÒNG HỌP T11 - 1 | 20 MHz; kênh 1; custom 6 dBm | 20 MHz; kênh 36; custom 12 dBm |
| PHÒNG HỌP T11 - 2 | 20 MHz; kênh 11; custom 6 dBm | 20 MHz; kênh 44; custom 12 dBm |

Công suất trong bảng là giá trị custom lưu trên controller và trong `system.cfg`; không phải phép đo EIRP tại chỗ. Độ rộng 5 GHz được thu từ 40 MHz xuống 20 MHz để tăng số kênh có thể tái sử dụng trong triển khai nhiều AP; tốc độ tối đa của một khách sẽ thấp hơn khi dùng kênh 40 MHz với cùng điều kiện. Không đưa kênh DFS vào phương án này. Country hiện có là Việt Nam (`704`).

Tất cả SSID hiện có chỉ phát 5 GHz; không mở thêm băng tần hay tạo/xóa SSID. Ở đợt RF ban đầu, Minimum RSSI cứng được giữ tắt; cập nhật phía trên đã bật chức năng này. Không thay mật khẩu, Portal, VLAN, nhóm AP hay lịch phòng họp. Không thao tác MikroTik, DHCP, PPPoE, bridge hoặc switch trong đợt thay đổi này.

Trên `NXBST-2026`, `Management-Wifi`, `WIFI PHÒNG HỌP`:

- BSS Transition và IAPP bật; hai SSID đầu đã bật trước đó, SSID phòng họp được bổ sung BSS Transition.
- Roaming Assistant 5 GHz bật với ngưỡng ban đầu **-78 dBm**.
- `Management-Wifi` chuyển tùy chọn SSID sang Manual để cấu hình roaming có hiệu lực.
- Giữ chính sách bảo mật và Fast Roaming 802.11r hiện có. Không ép 802.11r vào SSID Portal mở.

SSID `WIFI PHÒNG HỌP 405` cùng AP U6 Pro ngoài nhóm 60 U7 LR được giữ nguyên. So sánh trước/sau xác nhận không có thay đổi ngoài các trường roaming được liệt kê ở ba SSID mục tiêu. Các setting `guest_access`, `country`, `radio_ai`, `connectivity` giữ nguyên.

Hai AP T11 nằm cùng phòng hơn 100 m², cách nhau khoảng 7–10 m theo thông tin người dùng. Hai kênh riêng và công suất cân nhau tạo điều kiện để hai AP cùng phục vụ; không đặt giới hạn khách cứng và không hứa chia đúng 50/50. Thiết bị đầu cuối quyết định AP kết nối; tường và vị trí lắp đặt quyết định sóng lọt ra ngoài. Công suất thấp giúp thu hẹp vùng phủ nhưng không thể khóa sóng đúng ranh giới phòng bằng cấu hình phần mềm.

## Cách áp dụng và xác minh

Đã sao lưu trước khi thay đổi; thử trên T3 - 303 không có khách, sau đó hai AP T11, rồi các AP online còn lại. Mỗi AP được ghi riêng và kiểm tra nhận cấu hình trước khi chuyển tiếp. Sau đó lưu cấu hình cho các AP offline và bật các trường roaming của ba SSID. Không reboot hàng loạt AP hoặc nâng firmware.

Ảnh chụp kênh từ `iw` có thể trúng đúng lúc AP thực hiện RRM scan ngoài kênh trong thời gian ngắn. Log trên các AP kiểm tra cho thấy radio quay lại kênh cấu hình sau scan; xác minh cuối đã đọc lại và thấy đúng kênh/độ rộng trên đủ 16 AP. Không dùng một ảnh telemetry kênh cũ để kết luận cấu hình không nhận.

Hướng dẫn Ubiquiti: [SSID/AP và Roaming Assistant](https://help.ui.com/hc/en-us/articles/32065480092951-UniFi-WiFi-SSID-and-AP-Settings-Overview), [rủi ro Minimum RSSI và cách đo khảo sát](https://help.ui.com/hc/en-us/articles/221321728-Understanding-and-Implementing-Minimum-RSSI). Roaming Assistant cũng có thể thúc đẩy ngắt liên kết yếu; cần đo vùng chồng phủ và theo dõi thiết bị không có AP thay thế trước khi nâng ngưỡng thêm.

## Bản sao và khôi phục

Thư mục riêng trên máy chủ: `.tmp/rf-roaming-20261103/` (quyền thư mục 700). `before.json`, `after.json` chứa snapshot nhạy cảm và để quyền 600; không đưa vào Git hoặc chia sẻ công khai. `plan.json` chứa các giá trị radio/roaming trước và sau, `final-radio-validation.json` chứa kết quả 16 AP, `ping-after.json` chứa kiểm tra quản trị, các log áp dụng ghi nhận tiến trình.

Có thể phục hồi những trường đã đổi bằng `rollback.cjs` cùng `common.cjs` và `plan.json`. Script yêu cầu tên ngày xác nhận, giữ lease controller và dừng nếu phát hiện người khác chỉnh các trường đó sau đợt này. Chỉ chạy lệnh sau khi quyết định khôi phục:

```bash
docker cp .tmp/rf-roaming-20261103/common.cjs wifi-marketing-backend:/app/rf-common.cjs
docker cp .tmp/rf-roaming-20261103/plan.json wifi-marketing-backend:/tmp/rf-plan.json
docker cp .tmp/rf-roaming-20261103/rollback.cjs wifi-marketing-backend:/app/rf-rollback.cjs
docker exec -e RF_ROLLBACK_CONFIRM=20261103 wifi-marketing-backend node /app/rf-rollback.cjs
```

Để khôi phục riêng một AP, thêm `-e RF_ROLLBACK_MAC=<mac>` vào lệnh `docker exec`; cách này không khôi phục các trường roaming cấp SSID. Sau khi khôi phục vẫn cần kiểm tra thiết bị đã nhận cấu hình. Các ngưỡng Roaming Assistant chưa có trước đó được vô hiệu hóa khi khôi phục; giá trị ngưỡng có thể còn lưu nhưng không được bật.

## Danh sách kênh đã lưu

AP offline có trạng thái “Chờ online”; chưa xác nhận radio đang phát cấu hình này. MAC được dùng để phân biệt tên phòng bị trùng.

| AP | MAC | Trạng thái | Kênh 2,4 GHz | Kênh 5 GHz |
| --- | --- | --- | --- | --- |
| T1 - Sảnh | a4:f8:ff:30:62:70 | Chờ online | 1 | 153 |
| T1 - Phòng sách | a4:f8:ff:30:63:d5 | Chờ online | 6 | 149 |
| T2 - 201 | a4:f8:ff:30:63:de | Chờ online | 11 | 48 |
| T2 - 202 | a4:f8:ff:30:63:69 | Đã xác minh online | 1 | 40 |
| T2 - 205 | a4:f8:ff:30:62:c1 | Chờ online | 6 | 44 |
| T2 - 205 | a4:f8:ff:30:65:dc | Chờ online | 11 | 157 |
| T3-301 | a4:f8:ff:30:66:3f | Đã xác minh online | 6 | 149 |
| T3 - 302 | a4:f8:ff:30:65:61 | Đã xác minh online | 1 | 157 |
| T3 - 303 | a4:f8:ff:30:67:2f | Đã xác minh online | 11 | 161 |
| T3 - 203 | a4:f8:ff:30:68:85 | Chờ online | 6 | 44 |
| T3 - 304 | a4:f8:ff:30:67:68 | Đã xác minh online | 1 | 153 |
| T3 - 305 | a4:f8:ff:30:62:8e | Chờ online | 11 | 40 |
| T3 - 306 | a4:f8:ff:30:66:4b | Đã xác minh online | 6 | 36 |
| T3 - 307 | a4:f8:ff:30:68:ca | Chờ online | 1 | 149 |
| T3 - 308 | a4:f8:ff:30:67:3b | Đã xác minh online | 11 | 48 |
| T4 - 401 | a4:f8:ff:30:60:bd | Chờ online | 11 | 153 |
| T4 - 402 | a4:f8:ff:30:68:73 | Chờ online | 1 | 40 |
| T4 - 403 | a4:f8:ff:30:66:33 | Chờ online | 6 | 36 |
| T4 - 404 | a4:f8:ff:30:67:e0 | Chờ online | 11 | 48 |
| T4 - 405 | a4:f8:ff:30:68:46 | Chờ online | 1 | 161 |
| T4 - 406 | a4:f8:ff:30:64:a4 | Chờ online | 6 | 157 |
| T4 - 407 | a4:f8:ff:30:66:a2 | Chờ online | 11 | 44 |
| T5 - 501 | a4:f8:ff:30:68:28 | Chờ online | 6 | 157 |
| T5 - 502 | a4:f8:ff:30:65:ee | Chờ online | 1 | 161 |
| T5 - 503 | a4:f8:ff:30:68:3d | Chờ online | 11 | 44 |
| T5 - 504 | a4:f8:ff:30:66:57 | Chờ online | 6 | 149 |
| T5 - 505 | a4:f8:ff:30:66:0c | Chờ online | 1 | 153 |
| T5 - 506 | a4:f8:ff:30:67:35 | Chờ online | 11 | 48 |
| T5 - 507 | a4:f8:ff:32:cf:c6 | Chờ online | 6 | 40 |
| T6 - 601 | a4:f8:ff:32:d0:56 | Chờ online | 11 | 44 |
| T6 - 602 | a4:f8:ff:32:d0:e9 | Chờ online | 1 | 149 |
| T6 - 603 | a4:f8:ff:32:d1:0d | Chờ online | 6 | 36 |
| T6 - 604 | a4:f8:ff:32:ba:75 | Chờ online | 11 | 40 |
| T6 - 605 | a4:f8:ff:32:d1:16 | Chờ online | 1 | 157 |
| T6 - 606 | a4:f8:ff:32:d0:b0 | Chờ online | 6 | 161 |
| T6 - 607 | a4:f8:ff:32:d2:1b | Chờ online | 11 | 153 |
| T7 - 701 | a4:f8:ff:32:9a:38 | Chờ online | 6 | 161 |
| T 7 - 702 | a4:f8:ff:32:ce:c4 | Chờ online | 1 | 157 |
| T7 - 703 | a4:f8:ff:32:ce:c7 | Chờ online | 11 | 44 |
| T7 - 704 | a4:f8:ff:32:bd:2a | Chờ online | 6 | 48 |
| T7 - 705 | a4:f8:ff:32:d0:ec | Chờ online | 1 | 153 |
| T7 - 706 | a4:f8:ff:32:ce:df | Chờ online | 11 | 40 |
| T7 - 707 | a4:f8:ff:32:d0:50 | Chờ online | 6 | 149 |
| T8 - 801 | a4:f8:ff:32:ce:c1 | Chờ online | 11 | 48 |
| T8 - 802 | a4:f8:ff:32:b8:17 | Chờ online | 1 | 149 |
| T8 - 803 | a4:f8:ff:32:b8:71 | Chờ online | 6 | 40 |
| T8 - 804 | a4:f8:ff:32:b7:45 | Chờ online | 11 | 36 |
| T8 - 805 | a4:f8:ff:32:b3:dc | Chờ online | 1 | 161 |
| T8 - 806 | a4:f8:ff:32:c4:ce | Chờ online | 6 | 44 |
| T8 - 807 | a4:f8:ff:32:c4:95 | Chờ online | 11 | 153 |
| T9 - 901 | a4:f8:ff:32:7d:85 | Đã xác minh online | 6 | 157 |
| T9 - 902 | a4:f8:ff:32:b8:74 | Đã xác minh online | 1 | 44 |
| T9 - 903 | a4:f8:ff:32:b7:db | Chờ online | 11 | 161 |
| T9 - 904 | a4:f8:ff:32:b8:ce | Đã xác minh online | 6 | 153 |
| T9 - 905 | a4:f8:ff:32:b9:f4 | Đã xác minh online | 1 | 48 |
| T9 - 906 | a4:f8:ff:32:9b:64 | Đã xác minh online | 11 | 149 |
| T9 - 907 | a4:f8:ff:32:b8:b0 | Đã xác minh online | 6 | 36 |
| T9 - 908 | a4:f8:ff:32:ba:30 | Đã xác minh online | 1 | 40 |
| PHÒNG HỌP T11 - 1 | a4:f8:ff:32:c5:58 | Đã xác minh online | 1 | 36 |
| PHÒNG HỌP T11 - 2 | a4:f8:ff:32:b4:b7 | Đã xác minh online | 11 | 44 |
