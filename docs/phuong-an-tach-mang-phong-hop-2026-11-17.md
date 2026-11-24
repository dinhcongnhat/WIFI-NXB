# Phương án tách WIFI PHÒNG HỌP khỏi NXBST-2026

Ngày rà soát: 17/11/2026 · Trạng thái: **chờ duyệt** (chưa thay đổi gì trên hệ thống)

## 1. Hiện trạng

### Sơ đồ đường mạng

```
Internet ── PPPoE ── ROUTER 1 (CCR2004, 192.168.0.1/.2)
                        │ sfp-sfpplus1 (10G)
                     SWITCH CORE (CRS317, 192.168.0.4)
                        │
                     SWITCH T9 (CRS328, 192.168.0.8)
                        │
                     AP PHÒNG HỌP T11-2 (192.168.0.28)

ROUTER 2 (CCR2004, 192.168.0.3) = đường L2 dự phòng (RSTP), không làm DHCP/routing.
```

- Toàn bộ là **một mạng phẳng 192.168.0.0/22**, không có VLAN. DHCP duy nhất là `dhcp-lan` trên ROUTER 1, lease 8 giờ, khoảng 900 địa chỉ. Tất cả client đều nhận DHCP option 114 (CAPPORT) `https://wifi.nxbctqg.net/api/captive`.
- Hotspot của MikroTik đang bypass toàn bộ (`0.0.0.0/0 bypassed`). Việc chặn và mở Internet do **UniFi guest portal** cùng backend `wifi.nxbctqg.net` (192.168.1.253) đảm nhận.
- Tất cả switch và router đều để `vlan-filtering=no`, nên khung tin có gắn VLAN tag vẫn đi xuyên qua bình thường. **SWITCH CORE và SWITCH T9 đang bật DHCP snooping.**

### Hai SSID đang dùng chung những gì

| Lớp | WIFI PHÒNG HỌP | NXBST-2026 | Đã tách? |
|---|---|---|---|
| AP phát sóng | Chỉ T11-2 | 70 AP (nhóm "WiFiMarketing daily", không gồm AP tầng 11) | Đã tách |
| Mạng IP / DHCP | 192.168.0.0/22, `dhcp-lan`, lease 8h | Như bên trái | Chưa |
| VLAN | Không (network "Default") | Như bên trái | Chưa |
| Guest portal UniFi | Một cấu hình chung cho cả site (portal 192.168.1.253, 480 phút) | Như bên trái | Chưa |
| Backend | Chung CAPPORT, 24 suất cấp quyền đồng thời, 32 phiên SSH tới AP | Như bên trái | Chưa |
| Kênh 5 GHz | T11-2: kênh 157, rộng 40 MHz (chiếm 157 + 161) | HL-T10 (tầng dưới) phát NXBST trên kênh 161 | **Trùng kênh** |

## 2. Xung đột đang có

1. **Backend không biết máy thuộc SSID nào khi controller chưa ghi nhận máy.** Do đó backend phải đoán. Ngày 17/11, lỗi đoán sai đã khiến 42 máy NXBST-2026 bị kiểm tra trên AP phòng họp và không đăng nhập được (đã sửa). Khi mỗi SSID có dải IP riêng, chỉ cần nhìn IP nguồn là biết SSID.
2. **Dùng chung năng lực xử lý.** Lúc reset 13:30 và 00:59, hàng trăm máy NXBST cùng xin cấp lại quyền và tranh 24 suất xử lý với phòng họp.
3. **Dùng chung DHCP và miền broadcast** với khoảng 500 thiết bị.
4. **Trùng kênh sóng** giữa HL-T10 và T11-2.

## 3. Phương án đề xuất (A): VLAN và dải IP riêng cho WIFI PHÒNG HỌP

| Thông số | Giá trị |
|---|---|
| VLAN | 11 |
| Dải IP | 192.168.11.0/24 |
| Gateway / DNS | 192.168.11.1 (ROUTER 1) |
| DHCP | `dhcp-meeting`, cấp từ .10 đến .250, lease 2 giờ, option 114 giữ nguyên URL |

### Bước 1: Chuẩn bị (không ảnh hưởng ai, làm được trong giờ)

**ROUTER 1:**
- Tạo `interface vlan11` trên `bridge`, gán IP 192.168.11.1/24, tạo pool, DHCP server và DHCP network.
- Cấu hình firewall:
  - input: cho phép DHCP và DNS từ `vlan11`;
  - forward: cho phép `vlan11` đi Internet (`pppoe-out1`);
  - forward: cho phép `vlan11` tới 192.168.1.253:443 (portal);
  - **chặn `vlan11` vào 192.168.0.0/22**.
- NAT: masquerade cho 192.168.11.0/24 ra `pppoe-out1`.

Lúc này chưa có client nào trên VLAN 11 nên không ảnh hưởng ai. Không cần sửa ROUTER 2 hay các switch.

**Backend:**
- Cho phép nhiều DHCP server. Hiện `CAPPORT_DHCP_SERVER` chỉ nhận một tên.
- Thêm dải 192.168.11.0/24 vào `CAPPORT_CLIENT_CIDRS`.
- Thêm 192.168.11.1 vào `CAPPORT_INFRASTRUCTURE_IPS`.
- CAPPORT xác định SSID theo dải IP: dải phòng họp chỉ kiểm tra AP phòng họp, dải chính không bao giờ đụng tới AP phòng họp.
- Viết test, deploy ngoài giờ họp.

### Bước 2: Thử nghiệm (ngoài giờ họp)

Tạo một SSID thử ẩn gắn VLAN 11, chỉ phát trên T11-2. Thử bằng một iPhone và một Android:

- [ ] Nhận được IP 192.168.11.x (DHCP snooping trên CORE/T9 không chặn).
- [ ] Trang đăng nhập tự bật lên.
- [ ] Điểm danh được và có Internet.
- [ ] **Không** vào được 192.168.0.0/22.

Thử xong thì xóa SSID thử.

### Bước 3: Chuyển chính thức (ngoài giờ, không có phiên điểm danh ACTIVE)

Trên UniFi, tạo network "MEETING" (chỉ VLAN 11) rồi gán SSID **WIFI PHÒNG HỌP** vào. T11-2 sẽ nạp lại cấu hình, máy trong phòng họp rớt vài giây và nhận IP mới, vì vậy chỉ làm khi phòng trống. **NXBST-2026 không bị ảnh hưởng.**

### Bước 4: Sóng (ngoài giờ)

Đổi kênh 5 GHz của HL-T10 từ 161 sang 36 hoặc 44. Các máy đang bắt AP này rớt vài giây.

### Rollback

Gán WIFI PHÒNG HỌP về lại network "Default", chỉ một thao tác. Phần VLAN và DHCP đã tạo để nguyên cũng không gây hại.

### Rủi ro và cách kiểm soát

| Rủi ro | Kiểm soát |
|---|---|
| DHCP snooping trên CORE/T9 chặn gói DHCP có gắn tag | Kiểm ở Bước 2. Nếu bị chặn, đánh dấu `trusted` cho cổng uplink tương ứng |
| Guest portal UniFi chặn DNS tới 192.168.11.1 trước khi đăng nhập | Kiểm ở Bước 2 |
| Máy đang họp bị rớt khi chuyển | Chỉ làm Bước 3 khi phòng trống |

## 4. Phương án khác (chưa khuyến nghị)

- **(B) Tách thành site UniFi riêng cho phòng họp.** Tách được cả cấu hình guest portal (thời hạn phiên, trang đăng nhập riêng). Đổi lại phải adopt lại AP vào site mới và kiểm tra lại backend khi chạy nhiều site. Chỉ nên làm nếu cần thời hạn phiên khác nhau cho hai mạng.
- **(C) Chia suất xử lý riêng cho phòng họp trong backend.** Thay đổi nhỏ, có thể làm kèm A để reset của NXBST không chiếm hết suất của phòng họp.

## 5. Cần duyệt

1. Phương án A, với VLAN 11 và dải 192.168.11.0/24.
2. Khung giờ làm Bước 2 và Bước 3 (đề xuất buổi tối, khi phòng họp trống).
3. Đổi kênh HL-T10 (Bước 4).
4. Có làm kèm phương án C hay không.
