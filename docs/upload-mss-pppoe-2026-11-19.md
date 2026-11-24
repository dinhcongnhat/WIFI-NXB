# Không gửi được file (Zalo…) dù vẫn có Internet — 19/11/2026

## Kết quả kiểm tra

| Hạng mục | Kết quả |
|---|---|
| Băng thông WAN (PPPoE) | Upload khoảng 172 Mbps, download khoảng 375 Mbps (thử từ máy chủ). Lúc đo chỉ dùng 7/39 Mbps. **Không nghẽn** |
| Router | CPU 2%, khoảng 2.500 kết nối, log PPPoE không có lỗi |
| MTU đường WAN | **1492** (PPPoE). Gói 1500 byte có cờ không phân mảnh thì không đi được |
| Luật MSS clamp `NXB: PPPoE TCP MSS` | Chỉ áp cho **SYN đi ra** (`out-interface=pppoe-out1`). Gói SYN-ACK của server **không bị kẹp** |
| Bắt gói trên VLAN 20 (NXBST), 15 s | 123/2941 gói TCP từ máy khách có kích thước ≥ 1500 byte. Router gửi **234 gói ICMP lỗi (590/576 byte)** về cho máy khách |
| `icmp-rate-limit` | 10, nên router chỉ gửi được số ICMP lỗi có hạn tới mỗi máy |

## Giải thích

- Khi mở kết nối, máy khách và server mỗi bên báo cỡ gói lớn nhất (MSS) mà bên kia được gửi tới mình.
- Router đã kẹp MSS trong gói SYN đi ra, nên **chiều tải xuống** dùng gói ≤ 1452 byte và chạy trơn tru. Vì vậy web và xem nội dung vẫn bình thường.
- Gói SYN-ACK của server (thường báo MSS 1460) thì không bị kẹp. Khi **gửi lên** (gửi file Zalo, upload ảnh, email đính kèm), máy khách dùng gói 1500 byte, lớn hơn 1492 của PPPoE.
  - Router từ chối và gửi ICMP "cần phân mảnh"; máy khách phải gửi lại với gói nhỏ hơn (PMTUD).
  - Khi nhiều người upload cùng lúc, ICMP bị giới hạn tốc độ. Một số thiết bị và ứng dụng di động xử lý PMTUD kém, nên upload bị treo, chậm hoặc báo lỗi. Tin nhắn ngắn vẫn đi vì gói nhỏ.

## Cách sửa (chưa áp dụng)

Kẹp MSS cả **chiều vào** từ PPPoE xuống 1452. Đây là cấu hình chuẩn cho đường PPPoE MTU 1492. Theo yêu cầu không đụng tới WFH/Management, luật chỉ áp cho 2 dải khách:

```
/ip firewall mangle
add chain=forward protocol=tcp tcp-flags=syn in-interface=pppoe-out1 dst-address=192.168.16.0/21 tcp-mss=1453-65535 action=change-mss new-mss=1452 passthrough=yes comment="NXB: guest MSS clamp inbound (NXBST VLAN20)"
add chain=forward protocol=tcp tcp-flags=syn in-interface=pppoe-out1 dst-address=192.168.8.0/22 tcp-mss=1453-65535 action=change-mss new-mss=1452 passthrough=yes comment="NXB: guest MSS clamp inbound (meeting VLAN11)"
```

- Chỉ sửa giá trị MSS trong gói SYN-ACK của kết nối **mới**, không ngắt kết nối nào, áp dụng tức thì.
- Rollback: `/ip firewall mangle remove [find comment~"guest MSS clamp inbound"]`.
- Kiểm tra sau khi áp:
  - bắt gói lại trên VLAN 20, gói ≥ 1500 byte từ máy khách và ICMP lỗi phải gần về 0;
  - nhờ người dùng thử gửi file Zalo.

**Mạng nhân viên (WFH / Management-Wifi, LAN 192.168.0.0/22)** có cùng cấu hình MSS, nên có thể gặp cùng lỗi. Có áp dụng cho LAN hay không là quyết định của anh/chị, vì đó là mạng không được đụng tới.

---

## ĐÍNH CHÍNH sau khi áp dụng (19/11 ~16:10)

- Đã áp 2 luật MSS ở trên (backup: `/home/nxb/wifimarketing-backups/router1-before-mss-20261119.rsc`). Bộ đếm của cả hai luật vẫn là **0**.
- Kiểm tra lại bằng pcap (bắt trên `vlan20-guest`, phân tích bằng tcpdump) cho thấy **chẩn đoán MSS ở trên là sai**:
  - SYN-ACK mà server Internet gửi tới máy khách đã có MSS ≤ 1452: 1412 (220 gói), 1452 (71), 1384, 1440, 1392. Server tự hạ theo MSS mà luật cũ đã kẹp ở chiều đi. MSS 1460 chỉ đến từ portal 192.168.1.253 trong LAN (12 gói) và 2 gói Internet.
  - Router **không gửi ICMP "cần phân mảnh"** nào. ICMP duy nhất là `net unreachable - admin prohibited`: hotspot từ chối máy **chưa đăng nhập**, bình thường.
  - Hai số liệu "gói ≥ 1500 byte" và "234 ICMP" trước đó bị đọc sai. `size` của sniffer RouterOS tính trên gói đã được card mạng gộp (có gói tới 5590 byte), và đếm cả ICMP từ chối của hotspot. **Không dùng `/tool sniffer` size để đánh giá MTU.**
- Đã loại trừ thêm:
  - Hotspot không proxy HTTP của máy đã đăng nhập (luật `hs-auth` có 0 lượt).
  - DNS router phân giải đúng các tên miền Zalo.
  - HTTPS tới chat.zalo.me trả 200 trong 0,34 s.
  - WAN upload khoảng 172 Mbps.
- 2 luật MSS vô hại nên được giữ làm lớp phòng hờ (chuẩn cho PPPoE). Gỡ bằng: `/ip firewall mangle remove [find comment~"guest MSS clamp inbound"]`.

**Chưa tìm ra nguyên nhân phía router.** Cần tái hiện cùng người dùng: SSID nào, Zalo trên điện thoại hay máy tính, loại và dung lượng file, thông báo lỗi, thời điểm, tên hoặc MAC thiết bị. Sau đó bắt gói riêng thiết bị đó trong lúc họ gửi file.
