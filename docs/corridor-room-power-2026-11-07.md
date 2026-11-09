# Công suất hành lang và phòng — 07/11/2026

## Yêu cầu và bằng chứng

Người dùng yêu cầu tăng vùng phủ hành lang và thu gọn vùng phủ trong phòng, đặc biệt phòng họp 902/906/802/806/702/706/602/606. Ảnh WiFiman hiển thị NXBST-2026, 5 GHz, BSSID a6:f8:ff:12:b8:19 = HL-T6, mức nhận tại điện thoại -77 dBm. Màu heatmap là tín hiệu client nhận, không phải công suất cài đặt trên Controller; chưa có tọa độ/khoảng cách để kết luận toàn bộ hành lang hoặc các AP khác có cùng mức này.

Trước thay đổi: phần lớn phòng 8/16 dBm, hành lang cấu hình 12/20; nhiều U7 hành lang ở kênh 36–48 thực tế chỉ 17 dBm trên 5 GHz. Các bảng và số đo dưới đây là cấu hình/iwconfig đã kiểm chứng, không phải dự báo RSSI chính xác tại từng vị trí.

## Thử riêng HL-T6 trước khi mở rộng

1. Giữ kênh 48, tăng cấu hình 5 GHz 20 → 23, 2,4 GHz 12 → 14. Đọc iwconfig: thực tế vẫn 17 trên 5 GHz, 14 trên 2,4.
2. Giữ cấu hình công suất 23, chuyển 5 GHz sang kênh 161 được radio cung cấp. Đọc lại: thực tế 23 dBm, kênh 161; 2,4 vẫn 14.

Đây là phép thử xác nhận đổi kênh giúp radio này đạt công suất cao hơn, không phải kết quả đi bộ hoặc xác nhận uplink điện thoại tăng 6 dB. Chỉ công suất phát AP tăng; khả năng phát ngược của điện thoại không tự tăng theo. Không sửa regulatory database, country hoặc kernel. Cấu hình radio.countrycode vẫn 704 (Việt Nam); không lấy giới hạn phần cứng 27 dBm làm công suất bắt buộc cho mọi kênh.

## Cấu hình cuối và runtime

| AP hành lang | Kênh 5 GHz | Thực tế 2,4 / 5 GHz |
|---|---:|---:|
| HL-T2 | 149 | 14 / 23 dBm |
| HL-T3 | 157 | 14 / 23 dBm |
| HL-T4 | 153 | 14 / 23 dBm |
| HL-T5 | 149 | 14 / 23 dBm |
| HL-T6 | 161 | 14 / 23 dBm |
| HL-T7 | 157 | 14 / 23 dBm |
| HL-T8 | 153 | 14 / 23 dBm |
| HL-T9 | 149 | 14 / 23 dBm |
| HL-T10, AC-LR | 161 | 14 / 22 dBm |

Giữ 20 MHz ở cả hai băng. Kênh 2,4 GHz giữ nguyên, không đổi toàn hệ thống thêm một lần nữa. Kênh 5 GHz được chọn từ 149/153/157/161, kết hợp dữ liệu lân cận hiện có và hạn chế tái sử dụng ở các hành lang cách không quá hai tầng khi phân bổ. Quy tắc tầng là biện pháp dự phòng khi báo cáo lân cận không thấy nhau; không thay thế khảo sát RF. Việc tăng công suất có thể làm xuất hiện lân cận mới, cần đo lại sau thay đổi. Không tuyên bố các AP hoàn toàn không chồng phủ.

U7 được kiểm tra iw list có kênh tương ứng, không disabled/no-IR/radar; AC-LR HL-T10 được kiểm tra iwlist wifi1ap6 channel có 161, giữ country hiện hành. HL-T10 giới hạn phần cứng báo max 22 nên đặt 22; iwconfig xác nhận 5.805 GHz / 22. Không cố ép toàn bộ AP đạt 23.

Phòng thường: giảm **2,4 GHz 8 → 6 dBm; 5 GHz 16 → 12 dBm**. T6-607 có station nhận dưới -70 (-71 trong snapshot), giữ 5 GHz 16 dBm; băng 2,4 của AP này vẫn giảm còn 6. Đọc lại station ngay trước ghi để có thể giữ thêm băng nếu đang yếu; lần triển khai này ghi đủ các băng theo plan đã có ngoại lệ trên.

Toàn bộ AP mang tên tám phòng họp được đọc lại 6/12 dBm: 902, 906, 802, 806, 706, 602, 606 và cả hai AP đang cùng mang tên 702 (70:a7:41:e8:d3:f2 / 70:a7:41:eb:a4:8e). Không bỏ sót AP vì tên trùng.

Tổng 65 AP được điều chỉnh: 9 hành lang + 56 AP phòng. 7 AP bảo vệ giữ nguyên: bốn AP T11, T1-Sảnh/T1-Phòng sách và T3-Bãi xe. Các AP phòng họp T11 vốn đã 6/12, không sửa. AP offline không được ghi. Chỉ patch trường công suất/mode và kênh đã lên kế hoạch, không ghi đè toàn bộ thiết lập bằng snapshot cũ.

## Kiểm tra

- 65/65 AP đọc SSH đúng pin và MAC sau ghi, không lỗi đọc.
- Iwconfig runtime: 56 băng phòng 2,4 GHz báo 6; 55 băng phòng 5 GHz báo 12; 9 hành lang 2,4 GHz báo 14; 8 hành lang 5 GHz báo 23, một AC-LR báo 22. Ngoại lệ T6-607 5 GHz không thuộc băng giảm.
- Từng kênh 5 GHz hành lang xác nhận qua iwconfig, AC-LR qua tần số 5.805 GHz.
- Radio của AP bảo vệ và mọi thiết lập WLAN/SSID khớp snapshot trước phần triển khai fleet. HL-T6 đã đổi trong pilot trước snapshot fleet, có backup trước pilot riêng để rollback đủ.
- Không đổi Minimum RSSI, BSS Transition/Roaming Assistant, lịch reset hoặc cơ chế xác thực trong lượt này. Giữ bản observer pilot HL-T9 đang chạy. Không chỉnh .env, không recreate Docker.
- Không reset consent hoặc xóa DHCP lease. AP đổi kênh/công suất có thể làm station nối lại ngắn trong thời gian provision; không gọi đó là walk test sau hoàn tất.

## Phép đo còn cần

Đo lại cùng vị trí trên ảnh tại HL-T6 và dọc hành lang, ghi BSSID, băng tần, RSSI, ping gateway 192.168.0.1 và Internet. Mục tiêu thực địa khoảng -65 đến -70 dBm ở vùng di chuyển; không cam kết mọi ô heatmap thành xanh. Nếu vẫn yếu ở đầu hành lang, cần khảo sát hướng/độ cao/lắp đặt hoặc bổ sung điểm phủ; tăng TX không khắc phục được mọi vật cản hay đường uplink yếu của điện thoại.

Nguồn: [Ubiquiti tối ưu WiFi/latency](https://help.ui.com/hc/en-us/articles/221029967-Optimizing-WiFi-Connectivity-and-Reducing-Latency), [U7-LR specifications](https://techspecs.ui.com/unifi/wifi/u7-lr), [AP antenna patterns](https://help.ui.com/hc/en-us/articles/115005212927-AP-Antenna-Radiation-Patterns).

## Backup và rollback

Private .tmp/rf-20261107/: before.json (trước pilot), pilot-power-before.json, pilot-channel-before.json, plan.json, applied-pilot.json, applied-fleet.json, verified.json, forwarding.json và log. Không commit snapshot thô có dữ liệu vận hành.

Script /app/tmp/rf-20261107-rollback.cjs đọc /tmp/rf-20261107-applied-{pilot,fleet}.json, rollback đúng trường đã ghi, so sánh drift, giữ thiết lập radio khác. Đã có bản sao các JSON trên host; cần chép lại nếu recreate container. Có thể chọn từng MAC; chưa chạy:

```bash
docker exec -e ROLLBACK_RF_POWER=20261107 -e TARGET_AP_MAC=<MAC> wifi-marketing-backend node /app/tmp/rf-20261107-rollback.cjs
```

AP HL-T6 có record pilot kết hợp đủ cả power và channel về 12/20, channel 48 trước thử nghiệm. Không dùng rollback ngày 06/11 lên cấu hình mới vì drift guard sẽ dừng; muốn phục hồi nhiều đợt phải rollback theo thứ tự mới nhất trước.
