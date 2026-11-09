# Độ trễ mạng và roaming — kiểm tra ngày 05/11/2026

## Kết luận theo bằng chứng

28 ms trong lệnh ping của người dùng là RTT ICMP từ máy đo tới IP public; không đi qua Nginx/Caddy hoặc mã Portal. Hai IP public thuộc hai đường mạng khác nhau không có cam kết RTT giống nhau. Chưa có traceroute từ chính máy người dùng, nên chưa xác định được đoạn ISP nào tạo độ trễ 28 ms. Không thay firewall/queue/MTU để cố làm đẹp số ping.

Domain WiFi thực tế đang phục vụ bởi **Caddy → Next frontend → backend**, không phải Nginx. Container Nginx của hệ thống scanner là dịch vụ khác. Phần trả trang local hiện nhanh; có lỗi xác minh khóa AP hành lang gây cản trở khôi phục phiên, đã sửa sau đối chiếu danh tính.

## Số đo từ máy chủ trong LAN

Các số đo này không thay thế phép đo từ máy người dùng.

| Phép đo | Kết quả |
| --- | --- |
| Ping gateway 192.168.0.1 | 0,129 ms trung bình, 5/5 nhận |
| Ping IP public 103.238.68.47 từ LAN | 0,129 ms trung bình, 5/5 nhận |
| Ping IP server LAN | 0,058 ms trung bình, 5/5 nhận |
| HTTP trực tiếp ứng dụng, localhost:3000/portal | TTFB 5,95 ms |
| HTTPS qua domain public, ba mẫu | TTFB 105–138 ms |
| HTTPS ép đường LAN, ba mẫu | TTFB 83–90 ms |
| HTTPS đường LAN với kết nối tái sử dụng | TTFB 8,24 ms ở lượt kế tiếp, HTTP 200, verify TLS 0 |

`curl time_connect` tính cả thời gian DNS. Một mẫu tách riêng ghi DNS 43,18 ms, time_connect 43,73 ms; không được diễn giải toàn bộ 43,73 ms là TCP RTT. TLS cold còn gồm handshake/kiểm tra chứng chỉ. Trình duyệt tái sử dụng kết nối HTTPS có hành vi khác mỗi lần chạy curl mới.

Router CCR2004 RouterOS 7.24.5 báo CPU 0%, còn hơn 3,6 GiB RAM trong snapshot; IP public nằm trực tiếp trên PPPoE. Chưa có bằng chứng router quá tải làm mất WiFi. Không thay PPPoE, bridge, pool, NAT hoặc firewall.

## Đọc log controller và AP

Đã đọc server.log, cấu hình và trạng thái UniFi, log hostapd trên tám AP hành lang, cùng dữ liệu WiFi connectivity thực tế trong MongoDB của controller. Legacy stat/event không cung cấp dữ liệu phù hợp trên phiên bản này nên không kết luận “không có lỗi” từ API đó. Đọc trực tiếp các collection đã phát hiện bằng metadata, không đoán rằng collection event cũ còn tồn tại.

Nguồn thống kê: `wifi_connectivity_event` trong database thống kê, từ 00:00 Việt Nam ngày 05/11 tới thời điểm lấy mẫu khoảng 23:48. Có 7.153 sự kiện ngày này trong dữ liệu thu thập, gồm connection và roaming.

| NXBST-2026 | Số lượt |
| --- | --- |
| Connection | 2.775 |
| Connection unsuccessful | 20 |
| Roaming attempts | 3.220 |
| Roaming unsuccessful | 90 |
| Roaming gắn cờ do Roaming Assistant | 60, đều successful trong mẫu |
| Roaming gắn cờ do Minimum RSSI | 0 |
| Roaming gắn cờ fast_roaming | 0 |

Connection failure counters của NXBST-2026: DHCP_TIMEOUT 10, DNS_TIMEOUT 4, DNS_RESPONSE_NOT_SEEN 3, TRAFFIC_FAILURE 3, ASSOCIATION_FAILURE 1, AUTHENTICATION_FAILURE 1. Một sự kiện có thể có nhiều counter; không cộng các counter thành số người dùng bị lỗi.

Roam unsuccessful là một lần thử chuyển vùng controller ghi nhận không thành công, không tự chứng minh người dùng mất Internet bao lâu. Không có MAC/thời điểm của thiết bị đang phản ánh lỗi để gắn chính xác các sự kiện đó cho cùng một người.

Trong cửa sổ sau đợt cấu hình khoảng 22:15, NXBST-2026 có 16 connection và 3 roam, không unsuccessful trong snapshot; mẫu ban đêm ít, không chứng minh đã ổn ở giờ cao điểm. Vì vậy chưa đổi thêm channel/power/Assistant theo giả định. Giữ nguyên RF và radio hai AP phòng họp T11.

Server.log có lỗi lấy ULP manifest từ localhost:9080 mỗi phút. Chưa có bằng chứng lỗi dịch vụ phụ này gây guest authorization hoặc radio disconnect; không sửa theo hướng đó trong tác vụ này. Một số AP log có FT messages giữa các AP; không có đủ ánh xạ để coi đó là FT của NXBST-2026.

Snapshot mới thấy NXBST-2026 `fast_roaming_enabled=false`, khác giá trị true đã đọc ngay sau thao tác ở đợt trước. Các giá trị của Management-Wifi cũng đã đổi so với snapshot trước. Chưa xác định người thao tác hay cơ chế chuẩn hóa; tác vụ này không sửa lại các giá trị đó. Không tuyên bố cờ true tồn tại lâu dài hoặc 802.11r đã thương lượng trên SSID mở.

## Đã sửa: danh tính SSH của tám AP hành lang

Ứng dụng lưu SHA-256 host key cũ. Khi đối chiếu bị mismatch, code `withManagedAp` từ chối đọc trạng thái trước khi xác minh station. Điều này làm các nhánh cần bằng chứng AP, bao gồm khôi phục phiên còn hạn, có thể bị pending/lỗi; có thể góp phần gây trải nghiệm mất quyền khi chuyển sang AP hành lang. Đây là lỗi xác định được, không phải bằng chứng duy nhất giải thích 90 roam unsuccessful.

Đã xác minh đủ ba nguồn trước cập nhật:

1. AP adopted/online, serial và MAC đúng trên controller; host key RSA trình bày có MD5 khớp fingerprint do controller lưu.
2. ARP router đối chiếu đúng IP/MAC từ snapshot mới.
3. Đăng nhập qua host key đã đối chiếu, đọc MAC eth0 và `mca-cli-op info` đều khớp.

Chỉ sau đó cập nhật tám bản ghi `unifi:ap-host:...` bằng compare-and-swap JSON cũ → mới; lưu backup trước/sau. Không tắt host verification, không bỏ qua MAC, không đổi SSH key trên AP.

| AP | MAC |
| --- | --- |
| HL - T6 | a4:f8:ff:32:b8:17 |
| HL - T3 | a4:f8:ff:32:ce:c4 |
| HL - T4 | a4:f8:ff:32:d0:e9 |
| HL- T8 | a4:f8:ff:32:9b:64 |
| HL - T11 (hành lang) | a4:f8:ff:32:d0:b0 |
| HL - T7 | a4:f8:ff:32:c4:ce |
| HL - T5 | a4:f8:ff:32:ce:df |
| HL - T9 | a4:f8:ff:32:b8:74 |

Kiểm tra sau cập nhật: **8/8** đọc `mca-dump` thành công bằng SHA-256 pin mới, đúng MAC, controller xác nhận đã provision. Hai AP PHÒNG HỌP T11 không thuộc nhóm này. Chưa kết luận vì sao khóa AP đổi trước đợt này.

## Đã thêm: split DNS đúng một hostname

Trước thay đổi: DHCP mạng LAN phát DNS gateway 192.168.0.1; gateway cho phép DNS LAN; chưa có record tĩnh wifi.nxbctqg.net. UniFi pre-authorization đã cho phép riêng server 192.168.1.253/32. Wildcard TLS khớp hostname. Sau xác minh, thêm đúng record:

```routeros
/ip dns static add name="wifi.nxbctqg.net" type=A address=192.168.1.253 ttl=5m comment="NXB: local WiFi portal direct LAN 20261105"
```

Đây là thay đổi DNS trên MikroTik; không thêm/sửa NAT, firewall, DHCP hoặc Option 43/114. Máy dùng DNS gateway trong LAN đi thẳng server, vẫn truy cập bằng HTTPS hostname có chứng chỉ hợp lệ. DNS public của domain vẫn 103.238.68.47. Không can thiệp Secure DNS/DoH của thiết bị; máy còn DNS cache hoặc dùng DNS ngoài có thể tiếp tục đi đường public.

Đã kiểm tra DNS packet: resolver LAN trả 192.168.1.253 trong 0,38 ms; truy vấn trực tiếp 1.1.1.1 vẫn trả IP public (một mẫu 230,51 ms, không coi đó là RTT DNS thường xuyên). Không hứa giảm ping từ Internet bên ngoài xuống 5 ms.

## Tình trạng sau sửa

- API mở lại phiên đang active: 778 / 459 / 481 ms, bypass đúng, authorizedAt/expiresAt giữ nguyên. Không phải phép đo grant lần đầu.
- Worker roaming healthy, failed 0 tại 23:52; worker session failed 0 nhưng còn 11 hồ sơ blocked, 6 waiting và 195 deferred của các lượt đối soát. Chưa coi toàn bộ lịch sử đồng bộ hoàn tất.
- 57/60 U7 LR online; ba AP offline: T9-903, HL-T10, T7-704. Không có cách cấu hình phần mềm để tạo vùng phủ ở AP đang offline.
- HL-T2 thương lượng uplink 100 Mbps; các AP hành lang online còn lại trong snapshot là 1 Gbps. Cần kiểm tra cáp/đầu bấm/PoE/switch port của HL-T2; chưa có bằng chứng đây là nguyên nhân RTT public 28 ms. Không ép tốc độ cổng gây mất link.
- Không rebuild/restart ứng dụng hoặc controller trong tác vụ này. CAPPORT vẫn disabled, chưa gắn Option114.

## Đối chiếu hệ thống WiFi Marketing khác

[Cisco Meraki mô tả](https://documentation.meraki.com/Wireless/Operate_and_Maintain/User_Guides/MR_Splash_Page/Splash_Page_Traffic_Flow_and_Troubleshooting) client có thể bị chặn khi chuyển sang AP chưa biết quyền splash còn hạn. Bài toán cần giữ/khôi phục quyền đúng phiên khi chuyển AP, không yêu cầu khách xem lại Portal ở mỗi tầng. Hệ thống này đã có ledger theo MAC/WLAN, epoch reset và worker resume; sửa pin giúp các bước xác minh AP hoạt động trên nhóm hành lang.

[Ubiquiti](https://help.ui.com/hc/en-us/articles/32065480092951-UniFi-WiFi-SSID-and-AP-Settings-Overview) cảnh báo ngắt RSSI không phù hợp có thể làm client từ chối AP sau nhiều lần bị đá, và Roaming Assistant vẫn có bước disassociation. Không dùng ngưỡng mạnh hơn như một bảo đảm Auto-Join.

Trong phiên còn hạn và cùng SSID, mục tiêu là đi qua AP tiếp tục Internet, không popup lại. Khi chưa xác thực/hết hạn mới có captive interception; thời điểm popup và Auto-Join do hệ điều hành quyết định. [Apple mô tả Auto-Join/Auto-Login](https://support.apple.com/en-gb/102554); web/UniFi không thể ép bật công tắc Auto-Join trên iPhone cá nhân. Máy chưa lưu SSID cũng không được bảo đảm tự nối chỉ vì bước vào vùng phủ.

## Kiểm thử thực tế và rollback

Đi bộ một máy đã xác thực, giữ nguyên SSID/MAC, ghi thời điểm và BSSID khi rời/vào tầng. Đối chiếu controller connection/roaming event cùng ledger và AP authorization; chưa hết phiên không được đổi deadline hay yêu cầu consent lại. Thử thêm một máy hết phiên để kiểm tra popup riêng. Chưa thực hiện bài đi bộ này trong lượt sửa.

Nếu cần đối chiếu tuyến từ máy Windows đã đo 28 ms, chạy trên chính máy đó:

```powershell
nslookup wifi.nxbctqg.net
ping 192.168.0.1
ping 192.168.1.253
tracert -d 103.238.68.47
```

Sau khi cache DNS cũ hết hạn, máy LAN dùng resolver gateway sẽ thấy 192.168.1.253. Không cần Forget SSID hoặc xóa DHCP lease để nhận DNS record này.

Rollback DNS chỉ xóa đúng record do tác vụ này tạo:

```routeros
/ip dns static remove [find where name="wifi.nxbctqg.net" and address=192.168.1.253 and comment="NXB: local WiFi portal direct LAN 20261105"]
```

Backup pin nằm trong `.tmp/latency-roaming-20261105/pin-plan.json`. Chỉ khôi phục pin khi đã xác minh AP thực sự dùng lại khóa cũ; ghi trả bản cũ lúc AP đang dùng khóa mới sẽ khôi phục lỗi mismatch. Dùng compare-and-swap để không ghi đè lần cập nhật tiếp theo. Bằng chứng, ARP và log chứa danh tính thiết bị ở thư mục private mode 700/file 600, không đưa vào Git.

Cập nhật 06/11: đã chuyển upstream DNS eno1 của máy chủ sang gateway và xác minh host/Docker phân giải IP LAN; giữ mục preauth public cố định để hỗ trợ cache DNS ngoài. Xem [kiểm tra DNS Portal](dns-portal-local-2026-11-06.md).
