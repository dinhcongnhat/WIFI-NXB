# Cấu hình chốt: WIFI PHÒNG HỌP tách riêng trên VLAN 11

Áp dụng từ 17/11/2026. WIFI PHÒNG HỌP và NXBST-2026 đã được tách riêng ở lớp mạng. Luồng điểm danh đã được kiểm tra thực tế trên iPhone ngày 17/11.

## 1. Sơ đồ

```
NXBST-2026     → network "Default" (untagged) → 192.168.0.0/22, DHCP dhcp-lan  (lease 8h)
WIFI PHÒNG HỌP → network "MEETING-VLAN11"    → 192.168.8.0/22, DHCP dhcp-meeting (lease 2h)
                  AP: chỉ PHÒNG HỌP T11-2 → SWITCH T9 → SWITCH CORE → ROUTER 1 (vlan11-meeting)
```

Switch và ROUTER 2 không cần cấu hình VLAN vì đều để `vlan-filtering=no`, khung tin có VLAN tag đi xuyên qua. DHCP snooping trên CORE/T9 không chặn DHCP của VLAN 11 (đã kiểm chứng).

## 2. ROUTER 1 (192.168.0.2)

| Mục | Giá trị |
|---|---|
| Interface | `vlan11-meeting`, vlan-id 11, trên `bridge` |
| IP | 192.168.8.1/22 |
| Pool | `pool-meeting` 192.168.8.10 – 192.168.11.250 (khoảng 1.000 địa chỉ) |
| DHCP | `dhcp-meeting`, lease 2h; network gateway/DNS 192.168.8.1, option `nxb-capport-114` |
| Firewall input | DHCP, DNS (UDP/TCP 53) từ `vlan11-meeting` |
| Firewall forward | VLAN 11 → Internet (`pppoe-out1`); VLAN 11 → 192.168.1.253 **TCP 80, 443** (portal); mọi chiều khác bị `forward default deny` chặn |
| NAT | masquerade 192.168.8.0/22 ra `pppoe-out1` |

Mọi rule đều có comment bắt đầu bằng `NXB: VLAN11` hoặc `NXB: meeting VLAN 11`.

Bản sao lưu cấu hình:
- trước khi đổi: `/home/nxb/wifimarketing-backups/router1-before-vlan11-20261117.rsc`
- sau khi đổi: `/home/nxb/wifimarketing-backups/router1-after-vlan11-20261117.rsc`

## 3. UniFi controller

| Mục | Giá trị |
|---|---|
| Network | `MEETING-VLAN11`, vlan-only, VLAN 11 |
| WLAN WIFI PHÒNG HỌP | open, guest, cách ly L2, PMF tắt, 2.4 + 5 GHz, `networkconf_id` = MEETING-VLAN11 |
| AP group của SSID | "Attendance room 2026-11-03 …" và "WiFiMarketing meeting …": **chỉ T11-2** |
| T11-2 | 5 GHz kênh 157, rộng 40 MHz; 2.4 GHz kênh 11 |
| T11-1 | Tắt cả hai radio |
| HL-T10 | 5 GHz kênh 44 (không trùng 157/161) |

Worker phòng họp chỉ bật/tắt SSID và đổi AP group. Worker **không** đổi trường network, nên SSID luôn nằm trên VLAN 11.

## 4. Backend

- `CAPPORT_CLIENT_CIDRS=192.168.0.0/22,192.168.8.0/22`
- `CAPPORT_INFRASTRUCTURE_IPS=…,192.168.8.1`
- `CAPPORT_DHCP_SERVER=dhcp-lan,dhcp-meeting`. Biến này nay chấp nhận danh sách. Kiểm tra trùng MAC được tính trong phạm vi từng DHCP server.
- File env: `/home/nxb/wifimarketing-backups/{backend,frontend}-20261116.env` và `.env` (đều có bản `.bak-before-vlan11`).
- Image: `wifimarketing:vlan11-20261117`. Bản này gồm:
  - bỏ việc đoán AP phòng họp;
  - bundle JS hỗ trợ iOS 14+ và Chrome 64+;
  - hỗ trợ nhiều DHCP server.

## 5. Tương thích thiết bị

| Nhóm thiết bị | Cách hiện trang đăng nhập | Trạng thái |
|---|---|---|
| iOS 14+ / iPadOS / macOS | CAPPORT (option 114) | Đã kiểm tra thực tế |
| Android 11+ | CAPPORT, dự phòng bằng chuyển hướng HTTP | Đã mở cổng 80/443 tới portal |
| Android cũ, Windows, Linux | AP chuyển hướng HTTP → `http://192.168.1.253/guest/s/default/` | Đã mở cổng 80 |
| Thiết bị chỉ có 2.4 GHz | T11-2 phát cả 2.4 GHz | OK |
| iOS ≤ 13, Safari ≤ 13 | Trang portal không chạy (JS hiện đại) | **Chưa hỗ trợ** |

## 6. Quy trình cho các buổi họp sau

1. Tạo buổi họp trong admin như bình thường: SSID **WIFI PHÒNG HỌP**, chiến dịch "PHÒNG HỌP TẦNG 11".
2. Worker tự bật SSID trên T11-2 và tạm gỡ NXBST-2026 khỏi HL-T11 và T11-P.TrưngBày. Khi buổi họp kết thúc, worker tắt SSID và khôi phục lại.
3. Không thêm T11-1 vào AP group của WIFI PHÒNG HỌP. Nếu thêm, worker sẽ báo "WIFI PHÒNG HỌP phải chỉ thuộc hai AP phòng họp" và không bật SSID.
4. Kiểm tra nhanh:
   - `redis-cli get attendance:meeting-wifi:status` phải là `applied`/`applying`, không phải `blocked`;
   - lease `dhcp-meeting` tăng dần trên router.

## 7. Rollback

Trên UniFi, gán WIFI PHÒNG HỌP về network "Default". SSID sẽ quay lại dải 192.168.0.0/22 ngay. Phần VLAN, DHCP và firewall trên router có thể để nguyên.
