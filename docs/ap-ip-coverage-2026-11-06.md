# Quy hoạch IP AP và vùng phủ tầng 1 — 06/11/2026

## Phạm vi và baseline

Yêu cầu của quản trị viên: tăng vùng phủ T1 - Sảnh / T1 - Phòng sách, kiểm tra T2 - 203, DHCP cấp động từ 192.168.0.100, AP online dùng IP tĩnh trong vùng dưới .100; bỏ qua thiết bị offline.

Audit lúc 00:49 ngày 06/11/2026 (giờ Việt Nam): controller có 73 bản ghi AP, trong đó 68 online, 4 offline và 1 chưa adopt/sẵn sàng (`Nano HD`, state 2). Danh sách có hai tên `T2 - 205` và hai bản ghi tên gần giống `HL - T10`; thao tác theo ID/MAC, không theo tên đơn thuần.

Gateway `192.168.0.1/22`, router quản trị `192.168.0.2`, server/controller `192.168.1.253`. Giữ subnet `255.255.252.0` để phục vụ toàn bộ mạng; yêu cầu “từ .100” không được hiểu thành thu nhỏ mạng xuống /24.

## Quy hoạch

- Địa chỉ quản trị hạ tầng hiện hữu `.0.1–.0.10` được giữ. **`.0.10` có thiết bị MAC `74:ac:b9:69:68:98` trả lời ARP**, không gán đè AP; AP mới bắt đầu ở `.0.11`.
- AP online dùng **Static IP trực tiếp trong UniFi Network Override**, gateway/DNS1 `192.168.0.1`, mask `/22`. Không chỉ tạo reservation trong khi AP vẫn ở chế độ DHCP.
- Đồng thời tạo/cập nhật DHCP static reservation theo MAC AP, để AP trở lại đúng IP nếu về DHCP trong tương lai. Không xóa lease của client khác.
- Giữ 15 AP vốn đã ở địa chỉ thấp an toàn để giảm số lần đổi IP. Không cấp các IP đang có reservation, DHCP lease của thiết bị khác hoặc phản hồi ARP không thuộc AP mục tiêu.
- Pool động đã được loại toàn bộ `.0.0–.0.99`; giữ các địa chỉ server/router và IP static AP cũ ngoài pool trong thời gian chuyển. Option 43, Option 114, DNS split-horizon, DHCP lease time 8h, bridge, PPPoE/NAT không thay đổi.
- Một số client đang có lease dưới `.100` được giữ nguyên trong giai đoạn chuyển; các IP đó không gán AP. Không ép đổi IP hàng loạt gây mất mạng. Việc sửa pool không đồng nghĩa thu hồi tức thì mọi lease cũ.

Ba AP được yêu cầu:

| AP | IP cũ | IP mới |
| --- | --- | --- |
| T1 - Sảnh | 192.168.0.203 | 192.168.0.11 |
| T1 - Phòng sách | 192.168.2.58 | 192.168.0.12 |
| T2 - 203 | 192.168.2.56 | 192.168.0.13 |

## Tầng 1: công suất và giới hạn đo từ xa

Hai AP tầng 1 giữ kênh riêng và độ rộng 20 MHz: 2.4 GHz kênh 1/6, 5 GHz kênh 44/48. Đặt công suất yêu cầu custom 18 dBm / 23 dBm; **readback thực tế firmware áp dụng 16 dBm ở 2.4 GHz và 17 dBm ở 5 GHz**. So với trước, 2.4 GHz tăng từ 10 lên 16 dBm; 5 GHz đã chạm giới hạn hiện hành nên không tăng thực tế. Không đổi country code hoặc vượt giới hạn firmware để ép công suất.

Cả hai AP sau áp dụng có `NXBST-2026` hoạt động trên `ra1` và `rai1`, trạng thái RUN/up. SSH xác thực đúng MAC, controller online và cấu hình đồng bộ; ping từ AP tới gateway/controller đạt trong kiểm tra.

Tăng công suất phát không chứng minh điện thoại tại quán café bên ngoài có đường truyền hai chiều đủ tốt. Cần đo RSSI, thử đăng nhập và tải dữ liệu tại vị trí thực tế; chưa có người tại hiện trường trong đợt cấu hình này. Không thay roaming, minimum RSSI hoặc radio của các AP khác, gồm hai AP phòng họp T11.

## T2 - 203: bằng chứng và xử lý

AP vẫn online, uplink dây 1 Gbps, không ghi nhận lỗi Ethernet trong snapshot. Trước sửa, ping gateway/controller từ AP thành công. Nhưng controller và `mca-dump` thực tế chỉ có **một VAP NXBST-2026 trên 2.4 GHz**, thiếu VAP 5 GHz dù `/tmp/system.cfg` yêu cầu phát NXBST-2026 trên `rai0`. Đây là sự không khớp giữa cấu hình yêu cầu và runtime radio, không phải bằng chứng DHCP/gateway của AP đã mất.

Đổi IP và provision cấu hình lại chưa khôi phục VAP 5 GHz. Sau khi xác minh AP không có client, gửi lệnh `restart` qua endpoint hỗ trợ `/api/s/default/cmd/devmgr` cho riêng MAC AP. Lúc **01:01:12 ngày 06/11/2026**, SSH tại `.0.13` xác nhận:

- `rai0`: NXBST-2026, RUN, up=true — 5 GHz.
- `ra1`: NXBST-2026, RUN, up=true — 2.4 GHz.

Không factory reset, không đổi firmware, không reset toàn bộ SSID. Chưa khẳng định nguyên nhân sâu của lỗi runtime/driver nếu không có reproduction và log đầy đủ lúc VAP mất; khởi động lại đã khôi phục trạng thái phát thực tế. Cần thử điện thoại tại phòng 203 để xác nhận chọn đúng BSSID và Internet qua portal.

## Quy trình kiểm tra mỗi AP

1. Đọc state, ID/MAC, cấu hình hiện hữu và lease; không thao tác bản ghi offline/state khác 1.
2. Xác minh SSH host key và MAC trong `mca-dump`; kiểm tra IP đích không là lease của MAC khác.
3. Chỉ ghi `config_network`; riêng hai AP tầng 1 thêm trường radio đã nêu.
4. Chờ AP tại IP mới, xác nhận IP/MAC/gateway từ AP, ping gateway và controller; chờ cấu hình controller đồng bộ.
5. Chờ SSID Marketing trở lại tương ứng số VAP hoạt động trước đó, rồi tạo reservation. Việc AP đã nhận SSH chưa có nghĩa các radio đã chạy lại.
6. Dừng mở rộng nhóm nếu kiểm tra thất bại. Một phép đo HL - T10 bị mất gói thoáng qua sau provision đã làm dừng đợt đầu; kiểm tra lại riêng AP cho kết quả 3/3 packet tới cả gateway/controller, sau đó mới tiếp tục. Không tính mất gói thành đạt.

Ba AP cũ PHÒNG HỌP 602/806/702 không có host fingerprint trong controller hoặc pin trong ứng dụng. Đã đối chiếu IP–MAC bằng ARP mới, lấy SSH public key, xác thực bằng tài khoản quản trị rồi kiểm tra MAC/IP từ AP trước khi lưu pin. Không vô hiệu hóa kiểm tra host key của API Portal.

## Sao lưu và rollback

Dữ liệu đầy đủ trước thay đổi, kế hoạch MAC–IP, cấu hình mạng/radio từng AP, IP pool gốc và kết quả kiểm tra lưu trong `.tmp/ap-ip-plan-20261106/` (private; không đưa vào Git). Các snapshot controller có thể chứa cấu hình nhạy cảm, không gửi nguyên bản ra ngoài.

Rollback từng AP phải kiểm tra IP cũ chưa bị cấp cho client khác trước khi dùng lại. Với AP vốn dùng DHCP, đổi reservation của đúng MAC về IP cũ **trước** khi trả `config_network.type` về DHCP, để AP không tiếp tục nhận IP mới; chỉ gỡ reservation bổ sung khi đã kiểm tra kế hoạch pool tương thích. Với AP vốn static, khôi phục `config_network` từ baseline của đúng ID/MAC sau khi bảo đảm IP cũ trống. Riêng hai AP tầng 1 khôi phục `radio_table` đã sao lưu nếu rollback công suất. Kiểm tra AP online/SSH/SSID trước khi chuyển sang AP kế tiếp. Không xóa toàn bộ DHCP leases, không restore toàn bộ router export.

**Không mở lại pool cũ `192.168.0.20-192.168.0.255,192.168.1.2-192.168.3.254` khi các AP vẫn dùng IP tĩnh thấp.** Nếu cần rollback pool, phải di chuyển AP khỏi vùng trùng trước; nếu không sẽ tái tạo nguy cơ trùng IP. Không gỡ Option 43/114 hay đổi subnet khi rollback thay đổi này.

## Trạng thái hoàn tất

Hoàn tất lúc **01:17:18 ngày 06/11/2026**, giờ Việt Nam. **68/68 AP online đã cấu hình static trực tiếp, có reservation đúng MAC và đạt kiểm tra sau chuyển**. Có 4 AP offline và 1 AP chưa adopt được giữ nguyên cấu hình.

Bảng quản trị đầy đủ: [IP AP sau triển khai (CSV)](ap-ip-addresses-2026-11-06.csv).

- 68/68 IP mới phản hồi ARP đúng duy nhất MAC AP dự kiến.
- 68/68 được đọc qua SSH có host key đã xác minh; IP, gateway, static mask/DNS, trạng thái online/cấu hình đồng bộ và reservation đều khớp.
- 68/68 đạt bài ping từ AP tới `192.168.0.1`, `192.168.1.253`, `1.1.1.1`, không mất gói trong lần đo cuối; DNS từ AP qua gateway trả `wifi.nxbctqg.net → 192.168.1.253`.
- 66 AP thường có hai VAP captive hoạt động. Hai AP phòng họp T11 vốn chỉ phát `WIFI PHÒNG HỌP` trên 5 GHz, mỗi AP một VAP captive, đúng baseline. Lượt kiểm tra đầu đã áp nhầm yêu cầu hai VAP cho T11; đối chiếu và kiểm tra lại theo baseline đạt, không thay radio để thỏa bài kiểm tra.
- 66 AP ngoài hai AP tầng 1 giữ nguyên các trường cấu hình radio được đối chiếu: kênh, độ rộng, công suất/mode và Minimum RSSI. Trong đó có hai AP phòng họp T11.
- Pool cuối: `192.168.0.100-192.168.1.0,192.168.1.2-192.168.1.252,192.168.1.255-192.168.3.25,192.168.3.27-192.168.3.254`. Đã cho phép dùng lại các IP AP cũ ngoài vùng quản trị sau khi các AP online chuyển xong; vẫn loại IP server, gateway phụ và IP static `192.168.3.26` của AP offline T9 - 903 để không xung đột khi bật lại.
- Đối chiếu trước/sau: router addresses, DHCP network/server và Option 43/114 giữ nguyên. DHCPINFORM sau cùng nhận đúng API URI khi yêu cầu 114; vendor ubnt vẫn nhận đúng Option 43 đồng thời.
- CAPPORT reader sau chuyển xác minh được client chưa đăng nhập và trả `captive:true`; thời điểm kiểm tra không có client đã xác thực phù hợp để thử trạng thái false. Không tự cấp quyền cho thiết bị khách chỉ để làm bài thử.

Đây là kiểm tra kết nối quản trị, IP/MAC, radio runtime, WAN và DNS từ xa. **Chưa kiểm tra thao tác kết nối/portal trên điện thoại ở phòng 203 hoặc tại quán café ngoài sảnh**; không coi ping từ AP là bằng chứng hoàn tất luồng truy cập Internet của điện thoại khách. Bản ghi mốc kiểm tra nằm trong `final-verify.json`, `arp-final.json`, `dhcp-options-final.json`, `after.json` ở thư mục private đã nêu.

Lệnh xem trên RouterOS:

```routeros
/ip pool print detail where name="pool-lan"
/ip dhcp-server lease print detail where dynamic=no
/ip dhcp-server network print detail
/ip dhcp-server option print detail where code=43
/ip dhcp-server option print detail where code=114
```


Tài liệu đối chiếu: [MikroTik DHCP Server](https://manual.mikrotik.com/docs/network-management/dhcp/server/) và [Ubiquiti — tránh trùng IP](https://help.ui.com/hc/en-us/articles/19154105498007-Duplicate-IP-Addresses-and-Rogue-DHCP-Servers).
