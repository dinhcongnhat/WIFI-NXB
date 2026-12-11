# Báo cáo độ ổn định mạng Wi‑Fi NXB · 01/12/2026

**Ưu tiên DNS trên mạng khách và roaming ở tầng 9, tầng 7.** Hai nhóm lỗi này tái diễn trong dữ liệu UniFi và phù hợp với triệu chứng ảnh tải mãi hoặc cuộc gọi gián đoạn. Chưa có thời điểm, SSID và điện thoại của ca phản ánh để xác định nguyên nhân cho một cuộc gọi hoặc một ảnh cụ thể.

Kiểm tra trực tiếp từ máy controller qua Ethernet khoảng 08:00–08:15 UTC ngày 01/12 (15:00–15:15 giờ Việt Nam). Đã đọc cấu hình và trạng thái bằng SSH trên 2 router, 5 switch MikroTik, đọc UniFi Network 10.6.109 và đối chiếu tất cả 75 địa chỉ AP bằng bảng MAC của switch. SSH xác minh được danh tính và đọc thông số hệ điều hành trên 73 AP. Hai ngoại lệ được ghi ở phụ lục. Toàn bộ phép đo là chỉ đọc.

## Cập nhật sau khi xử lý · 15:33 UTC ngày 01/12

DNS hiện hành trên R1 theo thứ tự 8.8.8.8, 8.8.4.4, 1.1.1.1. Thứ tự này đã có khi SSH kiểm tra lại. Ba gateway trả lời truy vấn tên CDN Zalo từ máy quản trị. Hai upstream Google trả lời ba tên miền Zalo trong 15–19 ms. Tải thử ảnh công khai thành công (HTTP 200, 63.749 byte, 0,21 giây).

Đã tắt Minimum RSSI trên sáu AP T7‑701, T7‑703, T9‑901, Phòng họp 902, T9‑903 và T3‑305 qua controller, lần lượt từng AP. Sau khi cấp cấu hình, cả sáu AP báo online, cả hai radio RUN và Minimum RSSI tắt trên cả hai băng tần. Tất cả 74 AP đã được site quản lý báo online. 58 AP khác còn bật Minimum RSSI trên ít nhất một radio. Bản cấu hình radio trước thay đổi nằm tại /home/nxb/.wifi-rssi-RWpTLa/, mỗi tệp mang IP của AP.

Phép kiểm tra sau cấu hình xác nhận trạng thái hạ tầng. Hiệu quả với điện thoại cần đối chiếu bằng các tuyến thử ở mục 4 và dữ liệu giờ cao điểm ngày 02/12. Cổng 100 Mb/s ở phòng 305 và các cảnh báo ARP vẫn cần xử lý theo mục 1.

## 1. Việc nên làm theo thứ tự

| Ưu tiên | Bằng chứng tại hệ thống | Việc cần làm |
|---|---|---|
| 1 · Ảnh Zalo và DNS mạng khách | Trên NXBST-2026, 236/6.022 sự kiện kết nối thất bại. **209 sự kiện mang lỗi DNS trên 42 AP**, gồm 191 sự kiện timeout và 20 sự kiện không thấy phản hồi, hai nhãn có giao nhau. Nhiều nhất ở HL‑T9 (23), HL‑T8 (17) và T8‑807 (17). | Tại HL‑T9 hoặc T8‑807, dùng điện thoại đã hoàn tất portal. Tải lại cùng ảnh trên NXBST, WFH và 4G, ghi giờ, IP, AP và trạng thái phiên. So UDP/TCP DNS tại gateway VLAN 20 và hai upstream, gồm lượt đã có cache và lượt chưa có cache. Nếu upstream chậm lặp lại trong giờ cao điểm, thử ưu tiên upstream nhanh hơn trên R1, giữ resolver còn lại dự phòng. Thay đổi DNS của R1 ảnh hưởng cả ba mạng dùng router phân giải. |
| 1 · Cuộc gọi khi di chuyển | 475/9.892 sự kiện roaming bị UniFi đánh dấu thất bại (4,8%). RSSI trung vị tại AP đích là −71 dBm khi thất bại, −64 dBm khi thành công. | Thử các tuyến trong bảng dưới bằng hai điện thoại khác nhau, có cuộc gọi Zalo đang hoạt động, đi hai chiều vào giờ cao điểm. Ghi AP trước/sau, RSSI, khoảng mất âm thanh, mất gói tới gateway và trạng thái phiên. Nếu lỗi tái hiện tại cùng vị trí trên nhiều máy, đo vùng chồng phủ rồi thử chỉnh một AP và một thông số mỗi lần. |
| 1 · DHCP/ARP mạng khách | Log R1 có 68 dòng cảnh báo, tương ứng **67 sự kiện riêng biệt** theo thời điểm, IP và MAC. 66 sự kiện thuộc VLAN 20. Một MAC kết thúc bằng 63:44 trả lời ARP trong **62/67** sự kiện. R1 đang ghi 10 lease ở trạng thái conflict. | Khi cảnh báo tái xuất hiện, so MAC trong ARP với chủ lease, bảng MAC và lịch sử AP cùng thời điểm. Thiết bị này có lease khách và từng roam qua T1‑Sảnh, T1‑Phòng sách. Kiểm tra chia sẻ mạng, proxy ARP hoặc IP tĩnh trên thiết bị đã xác định. Chỉ xử lý thiết bị khi xác nhận nó trả lời thay địa chỉ khác. Giữ phát hiện xung đột trong lúc chẩn đoán. |
| 2 · Đăng nhập Management-Wifi | 283/1.186 lần kết nối thất bại (23,9%) trên 25 MAC. 225 sự kiện có lỗi xác thực, 48 có lỗi association, 9 có lỗi WPA. Một MAC chiếm 70 lần thất bại. | Lấy một máy hợp lệ hay lỗi và một máy đối chứng ở cùng AP. So hồ sơ Wi‑Fi đã lưu, WPA2, phiên bản máy và diễn biến xác thực khi vào mạng hoặc roam. Thử tạo lại hồ sơ Wi‑Fi trên riêng máy lỗi trước khi cân nhắc thay đổi 802.11r của SSID. |
| 2 · Phòng 305 | AP T3‑305, IP 192.168.0.42, báo 100 Mb/s full duplex qua SSH và UniFi. SWITCH T4 ether18 cũng báo 100 Mb/s. 73 AP được quản lý còn lại chạy 1 Gb/s. | Kiểm tra dây nhảy, đầu bấm, ổ âm tường và đủ bốn cặp dây. Thay từng đoạn trong khung bảo trì, giữ tự thương lượng và xác nhận hai đầu lên 1 Gb/s. Cổng có 0 FCS trong mẫu, tải lúc đo thấp. Chưa định lượng được ảnh hưởng của giới hạn này tới cuộc gọi. |
| 2 · Quang và dự phòng | CORE SFP+9 tích lũy 4.301.713 lỗi FCS nhận, phía T4 SFP+2 có 588.614. T4 SFP+2 là đường dự phòng đang bị RSTP chặn chuyển tiếp. T4 SFP+4 đang chuyển tiếp, tích lũy 3.192 FCS. | Ghi bộ đếm hai đầu theo phút trong giờ tải và lưu lịch sử 24–48 giờ. Kiểm tra đầu nối, dây nhảy, module và mức thu theo thông số module ở nhánh tăng lỗi. Trước khi thử chuyển tải, xác nhận đường dự phòng sạch và bố trí cửa sổ bảo trì. |

### Các tuyến cần đi thử trước

Sự kiện chi tiết còn lưu từ 05:10 UTC ngày 30/11 đến 08:09 UTC ngày 01/12, khoảng 27 giờ. Mẫu số là lượt chuyển theo **đúng chiều**. Một điện thoại có thể thử nhiều lần.

| AP nguồn → AP đích | Thất bại / tổng lượt | Số MAC có lượt thất bại | Số lỗi từ MAC nhiều nhất |
|---|---:|---:|---:|
| T9‑901 → T9‑903 | 36/53 (67,9%) | 4 | 33 |
| T9‑901 → Phòng họp 902 | 26/59 (44,1%) | 3 | 24 |
| T7‑701 → T7‑703 | 41/119 (34,5%) | 2 | 37 |

Các AP hai đầu ba tuyến đều đang phát 5 GHz ở 20 MHz, công suất báo 17 dBm, minimum RSSI −80 dBm. Đo RSSI dọc tuyến ngay khi rớt. Việc tăng ngưỡng có thể khiến AP chủ động ngắt điện thoại sớm hơn trong vùng phủ yếu. [Hướng dẫn Minimum RSSI của Ubiquiti](https://help.ui.com/hc/en-us/articles/221321728-Understanding-and-Implementing-Minimum-RSSI)

## 2. Router, switch và đường Internet

| Thiết bị | IP quản trị | Vai trò và đường đang chạy |
|---|---|---|
| ROUTER 1 · CCR2004 | 192.168.0.2 | Gateway LAN 192.168.0.1. PPPoE qua ether1 ở 1 Gb/s, xuống core SFP+1 ở 10 Gb/s. |
| ROUTER 2 · CCR2004 | 192.168.0.3 | Nối CORE SFP+2 ở 10 Gb/s, default route về 192.168.0.1. Cấu hình quan sát được vẫn phụ thuộc R1 để ra Internet. |
| SWITCH CORE · CRS317 | 192.168.0.4 | RSTP root, priority 0x1000. Mười cổng uplink đang lên 10 Gb/s full duplex. |
| SWITCH T2 · CRS328 PoE | 192.168.0.5 | 9 AP. Chính từ CORE SFP+11, dự phòng từ SFP+12. |
| SWITCH T4 · CRS328 PoE | 192.168.0.6 | 24 AP. Chính từ CORE SFP+10, dự phòng từ SFP+9. |
| SWITCH T6 · CRS328 PoE | 192.168.0.7 | 23 AP. Chính từ CORE SFP+7, dự phòng từ SFP+8. |
| SWITCH T9 · CRS328 PoE | 192.168.0.8 | 19 thiết bị AP, gồm một thiết bị chưa được controller quản lý. Chính từ CORE SFP+5, dự phòng từ SFP+6. |

Trên cả bốn switch tầng, SFP+4 là root port chuyển tiếp và SFP+2 là alternate port dự phòng. Đã đối chiếu RSTP, Neighbor Discovery và cổng vật lý. Một số ghi chú cổng trong cấu hình chứa số cổng cũ. Nên cập nhật sơ đồ theo cặp cổng đã đo khi bảo trì. Cả 75 cổng nối AP báo PoE powered-on tại lúc đo. DHCP snooping bật trên core và các switch tầng, hai uplink mỗi switch tầng đều được đánh dấu trusted.

Bảy thiết bị MikroTik cùng dùng RouterOS 7.24.5. Hai lần đọc bộ đếm cách nhau 94–97 giây không ghi nhận FCS mới trên các cổng Ethernet có bộ đếm, hay TX queue drop mới trên các interface đã đối chiếu. Ngoài nhánh T4 còn có 30.483 FCS tích lũy tại T2 SFP+2 dự phòng. Theo dõi mức **tăng** và trạng thái chuyển tiếp khi sự cố xảy ra trước khi quyết định thay module.

**WAN và tài nguyên.** Phiên PPPoE trên R1 đã hoạt động hơn 5 tuần, MTU/MRU 1492, default route qua PPPoE. Bảng theo dõi kết nối dùng 4.313/1.048.576 mục. Trong gần bảy ngày, 7.299 mẫu Zabbix ghi CPU R1 p95 3%, cao nhất 12%. Với 2.701 mẫu trên ether1, chiều nhận p95 96,7 Mb/s, đỉnh 267,4 Mb/s, chiều gửi p95 7,3 Mb/s, đỉnh 119,3 Mb/s. Đây là tốc độ trung bình theo khoảng lấy mẫu. Chưa có tốc độ theo hợp đồng và phép đo độ trễ dưới tải trên điện thoại để kết luận về nghẽn ngắn hạn hay nhu cầu QoS.

**Đo từ máy có dây 192.168.1.253.** Mỗi đích nhận 120/120 gói ping trong khoảng một phút. RTT trung bình đến gateway 0,12 ms, core 0,20 ms, các switch tầng 0,23–0,25 ms, 1.1.1.1 là 1,11 ms và 8.8.8.8 là 17,28 ms. Thử gói IPv4 đặt DF đến 8.8.8.8 thành công ở tổng 1.492 byte, gateway trả đúng thông báo cần phân mảnh ở 1.493 byte. R1 có MSS clamp chiều ra PPPoE. Phép đo này chưa chỉ ra lý do để thay MTU toàn mạng.

**DNS và Zalo.** Router dùng 1.1.1.1 và 8.8.8.8. Với tám lượt UDP trực tiếp tới mỗi upstream cho chat.zalo.me, 1.1.1.1 timeout một lần, bảy lượt thành công mất 191–199 ms. 8.8.8.8 trả đủ tám lần trong 15–19 ms. Ở loạt thử thêm năm tên miền, UDP qua DNS gateway mất 195–243 ms. Các lượt hỏi lặp tên đã có cache trước đó có thể về 0 ms. Trang chat.zalo.me trả HTTP 200 cả 8/8 lần. Ảnh PNG công khai lấy từ trang này trên stc-chat.zdn.vn trả 8/8 lần, đủ 63.749 byte mỗi lần trong 0,375–0,606 giây. Việc tải ảnh riêng trong hội thoại và đường đi từ điện thoại trên VLAN 20 vẫn cần kiểm tra tại chỗ.

## 3. Wi‑Fi, VLAN và hotspot

| SSID | Đường đi hiện tại | Dữ liệu cần lưu ý |
|---|---|---|
| NXBST-2026 | Open, VLAN 20, 192.168.16.0/21. Gateway/DNS 192.168.16.1 trên R1, DHCP lease 1 ngày. Hotspot hs-guest. | Phát trên 72 AP. 140/158 client tại lúc chụp. BSS Transition bật, Fast Roaming tắt. |
| Management-Wifi | WPA2-PSK, LAN 192.168.0.0/22, gateway/DNS 192.168.0.1, lease 8 giờ. | Phát trên 73 AP. 12 client. Fast Roaming bật, lọc MAC tắt. Ưu tiên xác minh lỗi xác thực. |
| WFH | WPA2-PSK, cùng LAN với Management-Wifi. SSID ẩn, Fast Roaming bật. | Phát trên 73 AP. 6 client. 30/350 lần kết nối thất bại, trong đó 19 sự kiện có nhãn lỗi association. |
| WIFI PHÒNG HỌP | Open, VLAN 11, 192.168.8.0/22. Gateway/DNS 192.168.8.1, lease 8 giờ. Hotspot hs-meeting. | SSID đang tắt tại thời điểm đọc. Trong lịch sử có 25/1.046 lần kết nối thất bại. Đối chiếu lịch họp nếu phản ánh xảy ra trên mạng này. |

R1 có NAT ra PPPoE riêng cho LAN, VLAN 11 và VLAN 20. Các luật cho DNS TCP/UDP từ từng mạng tới gateway đã có. Hai VLAN hotspot được loại khỏi FastTrack bằng các luật accept cho kết nối established/related trước luật FastTrack chung. Router đang dùng 93 địa chỉ từ pool LAN, 182 từ pool họp và 296 từ pool khách, thấp hơn sức chứa từng pool. Mẫu tại chỗ có 192 phiên hotspot active.

Cả hai hotspot server báo idle-timeout 10 phút và keepalive-timeout none. Riêng user profile wmk-guest báo cả hai là none. Backend có 109 dòng khôi phục phiên trong phần log 48 giờ đã đọc. Các con số này chưa chứng minh hẹn giờ đã cắt cuộc gọi. Nên so trạng thái đăng nhập trên router với thời điểm lỗi của điện thoại, nhất là sau khi máy ngủ, khi đổi AP hoặc đến giờ thu hồi phiên. Giữ yêu cầu điểm danh và thời hạn truy cập theo chính sách khi thử thay đổi.

**Mức sử dụng sóng.** Trong 12.358 bản ghi AP theo giờ của 74 AP từ ngày 24/11 đến 01/12, có 9 bản ghi 5 GHz và 5 bản ghi 2,4 GHz có mức sử dụng kênh trung bình từ 70% trở lên. Trung bình giờ có thể che đỉnh ngắn. Lúc kiểm tra, 73 radio 2,4 GHz đang phát trên kênh 1/6/11 ở 20 MHz. Phần lớn radio 5 GHz đang phát ở 20 MHz. Trong 158 client đang kết nối, hai client có RSSI ≤ −75 dBm. Ảnh chụp tại một thời điểm chỉ bao gồm máy còn kết nối.

**Hai điểm cần xác nhận với vận hành.** PHÒNG HỌP T11‑1 (192.168.0.27) vẫn kết nối controller nhưng hai radio có công suất đặt disabled, trạng thái INIT, không phát SSID. Kiểm tra lịch và chủ đích vận hành trước khi bật lại. AC LR (192.168.1.136) hiện diện tại SWITCH T9 ether20 và được cấp PoE, nhưng controller báo adopted=false. Kiểm tra nhãn thiết bị, controller chủ quản và vùng phủ trước khi quyết định đưa vào quản lý.

## 4. Nghiệm thu sau khi sửa

1. **DNS và ảnh.** Trên máy thử VLAN 20 đã đăng nhập, thực hiện 20 lần mở/tải ảnh theo cùng kịch bản, gồm ảnh trong hội thoại và ảnh công khai. Ghi tỉ lệ thành công, thời gian p95 và DNS timeout. Mục tiêu là 20/20 ảnh hoàn tất và không có timeout DNS. So tỉ lệ sự kiện lỗi DNS trên tổng lượt kết nối cùng SSID, cùng khung giờ trong 24–48 giờ.
2. **Cuộc gọi.** Thực hiện 10 lượt qua mỗi tuyến ưu tiên, chia cho hai chiều và ít nhất hai mẫu điện thoại. Ghi gián đoạn âm thanh dài nhất và số cuộc phải gọi lại. Mục tiêu là không cuộc nào bị ngắt. So số lượt roam thất bại/tổng lượt và số máy riêng biệt trước và sau khi chỉnh.
3. **Cáp/ARP.** Xác nhận T3‑305 giữ 1 Gb/s sau khi thay dây. Theo dõi FCS hai đầu nhánh T4 ít nhất một ca cao điểm. Đối chiếu cảnh báo ARP mới theo IP, MAC và VLAN trong 48 giờ sau khi xử lý thiết bị đã xác minh.
4. **Hoàn tác.** Lưu giá trị DNS, kênh, công suất và ngưỡng RSSI trước từng thử nghiệm. Nếu mất gói, xác thực hoặc cuộc gọi xấu đi, phục hồi đúng giá trị của lần chỉnh vừa thực hiện và đo lại cùng tuyến. Việc thử cáp/đường quang cần cửa sổ bảo trì vì có thể gián đoạn PoE hoặc uplink.

## Phụ lục · 75 địa chỉ AP và cổng đấu thực tế

Cổng lấy từ bảng MAC bridge của bốn switch, có đối chiếu PoE. Tốc độ lấy ở đầu switch. Kênh và số máy lấy từ controller lúc chụp. Cột SSH “Đã đọc” nghĩa là xác minh MAC thiết bị sau đăng nhập. Riêng T7‑704, khóa máy chủ SSH hiện tại khác khóa đã lưu và controller chưa cung cấp fingerprint để xác minh khóa mới. AC LR chưa được site quản lý. Hai thiết bị này chỉ có bằng chứng từ controller và switch.

| AP | IP quản trị | Switch / cổng | Tốc độ | Kênh 2,4 / 5 GHz | Client | Firmware | SSH |
|---|---|---|---|---|---:|---|---|
| HL - T3 | 192.168.0.30 | T2 / ether15 | 1 Gb/s | 1 / 157 | 0 | 8.0.76.16823 | Đã đọc |
| HL - T2 | 192.168.0.14 | T2 / ether16 | 1 Gb/s | 11 / 149 | 3 | 8.0.76.16823 | Đã đọc |
| T2 - 205 | 192.168.0.36 | T2 / ether17 | 1 Gb/s | 11 / 153 | 4 | 8.0.76.16823 | Đã đọc |
| Tầng Hầm - Bảo Vệ | 192.168.0.88 | T2 / ether18 | 1 Gb/s | 6 / 36 | 1 | 6.8.2.15592 | Đã đọc |
| T2 - 203 | 192.168.0.13 | T2 / ether20 | 1 Gb/s | 6 / 161 | 4 | 8.0.76.16823 | Đã đọc |
| T2 - 202 | 192.168.0.31 | T2 / ether21 | 1 Gb/s | 1 / 36 | 3 | 8.0.76.16823 | Đã đọc |
| T2 - 204 | 192.168.0.34 | T2 / ether22 | 1 Gb/s | 6 / 40 | 0 | 8.0.76.16823 | Đã đọc |
| T1 - Phòng sách | 192.168.0.12 | T2 / ether23 | 1 Gb/s | 11 / 48 | 1 | 8.0.76.16823 | Đã đọc |
| T1 - Sảnh | 192.168.0.11 | T2 / ether24 | 1 Gb/s | 1 / 44 | 0 | 8.0.76.16823 | Đã đọc |
| T5 - 501-1 | 192.168.0.82 | T4 / ether1 | 1 Gb/s | 6 / 48 | 4 | 8.0.76.16823 | Đã đọc |
| T3 - 302 | 192.168.0.39 | T4 / ether2 | 1 Gb/s | 1 / 149 | 1 | 8.0.76.16823 | Đã đọc |
| T4 - 402 | 192.168.0.50 | T4 / ether3 | 1 Gb/s | 1 / 48 | 2 | 8.0.76.16823 | Đã đọc |
| T3 - 308 | 192.168.0.46 | T4 / ether4 | 1 Gb/s | 11 / 153 | 1 | 8.0.76.16823 | Đã đọc |
| T5 - 503 | 192.168.0.58 | T4 / ether5 | 1 Gb/s | 11 / 36 | 7 | 8.0.76.16823 | Đã đọc |
| T4 - 401 | 192.168.0.49 | T4 / ether6 | 1 Gb/s | 11 / 161 | 2 | 8.0.76.16823 | Đã đọc |
| T4 - 405(Phòng họp) | 192.168.0.53 | T4 / ether7 | 1 Gb/s | 1 / 44 | 0 | 8.0.76.16823 | Đã đọc |
| T5 - 505 | 192.168.0.60 | T4 / ether8 | 1 Gb/s | 1 / 157 | 2 | 8.0.76.16823 | Đã đọc |
| T4 - 404 | 192.168.0.52 | T4 / ether9 | 1 Gb/s | 11 / 40 | 4 | 8.0.76.16823 | Đã đọc |
| T5 - 507 | 192.168.0.63 | T4 / ether10 | 1 Gb/s | 6 / 44 | 0 | 8.0.76.16823 | Đã đọc |
| T5-501-2 | 192.168.0.66 | T4 / ether11 | 1 Gb/s | 11 / 157 | 4 | 8.0.76.16823 | Đã đọc |
| T3-Bãi Xe | 192.168.0.33 | T4 / ether12 | 1 Gb/s | 1 / 36 | 1 | 6.7.57.15670 | Đã đọc |
| T5 - 502 | 192.168.0.56 | T4 / ether13 | 1 Gb/s | 1 / 153 | 1 | 8.0.76.16823 | Đã đọc |
| T3 - 303 | 192.168.0.40 | T4 / ether14 | 1 Gb/s | 11 / 44 | 1 | 8.0.76.16823 | Đã đọc |
| T4 - 407 | 192.168.0.54 | T4 / ether15 | 1 Gb/s | 11 / 36 | 2 | 8.0.76.16823 | Đã đọc |
| T5 - 504 | 192.168.0.59 | T4 / ether16 | 1 Gb/s | 6 / 161 | 1 | 8.0.76.16823 | Đã đọc |
| HL - T5 | 192.168.0.15 | T4 / ether17 | 1 Gb/s | 11 / 149 | 0 | 8.0.76.16823 | Đã đọc |
| T3 - 305 | 192.168.0.42 | T4 / ether18 | 100 Mb/s | 11 / 40 | 1 | 8.0.76.16823 | Đã đọc |
| HL - T4 | 192.168.0.55 | T4 / ether19 | 1 Gb/s | 1 / 153 | 1 | 8.0.76.16823 | Đã đọc |
| T4 - 403 | 192.168.0.51 | T4 / ether20 | 1 Gb/s | 6 / 149 | 0 | 8.0.76.16823 | Đã đọc |
| T5 - 506 | 192.168.0.62 | T4 / ether21 | 1 Gb/s | 11 / 40 | 0 | 8.0.76.16823 | Đã đọc |
| T3 - 304 | 192.168.0.41 | T4 / ether22 | 1 Gb/s | 1 / 161 | 0 | 8.0.76.16823 | Đã đọc |
| T3 - 306 | 192.168.0.44 | T4 / ether23 | 1 Gb/s | 6 / 48 | 3 | 8.0.76.16823 | Đã đọc |
| T3-301 | 192.168.0.47 | T4 / ether24 | 1 Gb/s | 6 / 52 | 1 | 8.0.76.16823 | Đã đọc |
| PHÒNG HỌP 602 | 192.168.0.81 | T6 / ether1 | 1 Gb/s | 6 / 157 | 1 | 6.8.2.15592 | Đã đọc |
| T6 - 603 | 192.168.0.67 | T6 / ether2 | 1 Gb/s | 6 / 153 | 1 | 8.0.76.16823 | Đã đọc |
| T6 - 607 | 192.168.0.61 | T6 / ether3 | 1 Gb/s | 11 / 40 | 10 | 8.0.76.16823 | Đã đọc |
| PHÒNG HỌP 606 | 192.168.0.22 | T6 / ether4 | 1 Gb/s | 6 / 149 | 1 | 6.8.2.15592 | Đã đọc |
| HL - T6 | 192.168.0.57 | T6 / ether5 | 1 Gb/s | 1 / 161 | 2 | 8.0.76.16823 | Đã đọc |
| T6 - 601 | 192.168.0.35 | T6 / ether6 | 1 Gb/s | 11 / 44 | 8 | 8.0.76.16823 | Đã đọc |
| HL- T8 | 192.168.0.19 | T6 / ether7 | 1 Gb/s | 11 / 153 | 0 | 8.0.76.16823 | Đã đọc |
| HL - T7 | 192.168.0.16 | T6 / ether8 | 1 Gb/s | 6 / 157 | 0 | 8.0.76.16823 | Đã đọc |
| T7 - 704 | 192.168.0.65 | T6 / ether9 | 1 Gb/s | 6 / 40 | 3 | 8.0.76.16823 | Lệch khóa SSH |
| T7 - 701 | 192.168.0.69 | T6 / ether10 | 1 Gb/s | 1 / 48 | 11 | 8.0.76.16823 | Đã đọc |
| PHÒNG HỌP 706 | 192.168.0.24 | T6 / ether11 | 1 Gb/s | 6 / 153 | 0 | 6.7.57.15670 | Đã đọc |
| T7 - 703 | 192.168.0.21 | T6 / ether12 | 1 Gb/s | 11 / 44 | 0 | 8.0.76.16823 | Đã đọc |
| Phòng họp 702 | 192.168.0.86 | T6 / ether13 | 1 Gb/s | 1 / 161 | 0 | 6.7.57.15670 | Đã đọc |
| T7 - 705 | 192.168.0.29 | T6 / ether14 | 1 Gb/s | 1 / 149 | 0 | 8.0.76.16823 | Đã đọc |
| T7 - 707 | 192.168.0.70 | T6 / ether16 | 1 Gb/s | 11 / 36 | 8 | 8.0.76.16823 | Đã đọc |
| T8 - 803 | 192.168.0.72 | T6 / ether17 | 1 Gb/s | 6 / 48 | 2 | 8.0.76.16823 | Đã đọc |
| T8 - 805 | 192.168.0.37 | T6 / ether18 | 1 Gb/s | 1 / 157 | 1 | 8.0.76.16823 | Đã đọc |
| T8 - 807 | 192.168.0.32 | T6 / ether19 | 1 Gb/s | 11 / 44 | 7 | 8.0.76.16823 | Đã đọc |
| T8 - 801 | 192.168.0.71 | T6 / ether20 | 1 Gb/s | 11 / 40 | 8 | 8.0.76.16823 | Đã đọc |
| PHÒNG HỌP 806 | 192.168.0.43 | T6 / ether21 | 1 Gb/s | 6 / 36 | 0 | 6.7.57.15670 | Đã đọc |
| T8 - 804 | 192.168.0.75 | T6 / ether22 | 1 Gb/s | 11 / 149 | 3 | 8.0.76.16823 | Đã đọc |
| T6 - 605 | 192.168.0.68 | T6 / ether23 | 1 Gb/s | 1 / 48 | 1 | 8.0.76.16823 | Đã đọc |
| PHÒNG  HỌP 802 | 192.168.0.20 | T6 / ether24 | 1 Gb/s | 11 / 36 | 0 | 6.7.57.15670 | Đã đọc |
| T9 - 908 | 192.168.0.80 | T9 / ether1 | 1 Gb/s | 1 / 48 | 5 | 8.0.76.16823 | Đã đọc |
| T9 - 904 | 192.168.0.77 | T9 / ether2 | 1 Gb/s | 6 / 157 | 4 | 8.0.76.16823 | Đã đọc |
| PHÒNG HỌP 906 | 192.168.0.26 | T9 / ether3 | 1 Gb/s | 11 / 153 | 0 | 6.7.57.15670 | Đã đọc |
| T9 - 907 | 192.168.0.79 | T9 / ether4 | 1 Gb/s | 6 / 40 | 8 | 8.0.76.16823 | Đã đọc |
| PHÒNG HỌP T11 - 2 | 192.168.0.28 | T9 / ether5 | 1 Gb/s | 11 / 157 | 0 | 8.0.76.16823 | Đã đọc |
| T9 - 901 | 192.168.0.76 | T9 / ether6 | 1 Gb/s | 6 / 36 | 10 | 8.0.76.16823 | Đã đọc |
| T9 - 905 | 192.168.0.78 | T9 / ether7 | 1 Gb/s | 1 / 44 | 1 | 8.0.76.16823 | Đã đọc |
| PHÒNG HỌP 902 | 192.168.0.25 | T9 / ether8 | 1 Gb/s | 1 / 153 | 2 | 6.7.57.15670 | Đã đọc |
| T9 - 903 | 192.168.0.64 | T9 / ether9 | 1 Gb/s | 11 / 161 | 0 | 8.0.76.16823 | Đã đọc |
| PHÒNG HỌP T11 - 1 | 192.168.0.27 | T9 / ether10 | 1 Gb/s | — / — | 0 | 8.0.76.16823 | Đã đọc |
| PHÒNG HỌP 702 | 192.168.0.23 | T9 / ether12 | 1 Gb/s | 6 / 161 | 0 | 6.7.57.15670 | Đã đọc |
| T11-P.TrưngBày | 192.168.0.83 | T9 / ether13 | 1 Gb/s | 1 / 36 | 3 | 6.7.57.15670 | Đã đọc |
| T12 - Phòng Thể Thao | 192.168.0.85 | T9 / ether14 | 1 Gb/s | 1 / 40 | 0 | 6.7.57.15670 | Đã đọc |
| HL - T11 | 192.168.0.74 | T9 / ether15 | 1 Gb/s | 6 / 48 | 0 | 8.0.76.16823 | Đã đọc |
| HL - T10 | 192.168.0.18 | T9 / ether16 | 1 Gb/s | 6 / 44 | 0 | 6.8.2.15592 | Đã đọc |
| T10 - 1003 | 192.168.0.84 | T9 / ether17 | 1 Gb/s | 1 / 40 | 1 | 8.0.76.16823 | Đã đọc |
| T8 - 808 | 192.168.0.90 | T9 / ether18 | 1 Gb/s | 6 / 161 | 1 | 8.0.76.16823 | Đã đọc |
| HL - T9 | 192.168.0.17 | T9 / ether19 | 1 Gb/s | 1 / 149 | 1 | 8.0.76.16823 | Đã đọc |
| AC LR | 192.168.1.136 | T9 / ether20 | 1 Gb/s | — / — | — | 6.8.2.15592 | Chưa quản lý |
