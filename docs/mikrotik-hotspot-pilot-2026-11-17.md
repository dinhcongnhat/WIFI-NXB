# Pilot MikroTik Hotspot trên VLAN 20 (TEST-HOTSPOT, tầng 1) — 17/11/2026

Mục tiêu: chuyển việc chặn và mở Internet từ UniFi guest portal sang gateway MikroTik, giống mô hình Awing/Highlands. Kế hoạch đầy đủ ở `/home/nxb/.claude/plans/zippy-floating-dongarra.md`. Đợt này **không** đụng tới NXBST-2026, WIFI PHÒNG HỌP hay backend production.

## Thay đổi đã áp dụng (21:05–21:15)

**Backup trước khi đổi:** `/home/nxb/wifimarketing-backups/router1-before-vlan20-20261117.{rsc,backup}`

**ROUTER 1:** chạy `deploy/mikrotik-hotspot/pilot-vlan20.rsc`. Mọi đối tượng đều có comment bắt đầu bằng `NXB: VLAN20 pilot`.

| Mục | Giá trị |
|---|---|
| Interface | `vlan20-guest`, VLAN 20 trên `bridge`, 192.168.16.1/21 |
| DHCP | `dhcp-guest`, pool 192.168.16.10–192.168.23.250, lease 4h, option 114 (CAPPORT) |
| Firewall | Input: DHCP/DNS. Forward: VLAN 20 → Internet và → 192.168.1.253 TCP 80/443. Các hướng còn lại rơi vào `forward default deny`. Hai rule `no-fasttrack` đặt trước FastTrack để kết nối của khách luôn đi qua hotspot |
| NAT | masquerade 192.168.16.0/21 ra `pppoe-out1` |
| Hotspot | `hs-guest` trên `vlan20-guest`, profile `wmk-gw-prof` (`login-by=http-pap`, không cookie/trial), user profile `wmk-guest` (`shared-users=1`, không idle/keepalive timeout, không mac-cookie), HTML `wmk-gw/` (login.html chuyển tới `https://wifi.nxbctqg.net/portal?gw=1`) |
| Walled garden | 192.168.1.253 TCP 80 và 443; 103.238.68.47 TCP 443; host `wifi.nxbctqg.net` |

**UniFi:**

| Mục | ID |
|---|---|
| Network `GUEST-VLAN20-PILOT` (vlan-only, VLAN 20) | 6afc5f5142406cb6336de2a0 |
| AP group `TEST HOTSPOT - T1` (T1 - Sảnh, T1 - Phòng sách) | 6afc5f5142406cb6336de2a3 |
| WLAN `TEST-HOTSPOT` (open, `is_guest=false`, `l2_isolation=true`) | 6afc5f5b42406cb6336de2a6 |

Đã kiểm tra:
- Cả hai AP tầng 1 phát TEST-HOTSPOT trên 2.4 và 5 GHz.
- `/ip hotspot active login` có trên RouterOS 7.24.5 và từ chối IP không có trong bảng host (`unknown host IP`).

## Rollback

1. UniFi: xóa WLAN `TEST-HOTSPOT`, AP group `TEST HOTSPOT - T1` và network `GUEST-VLAN20-PILOT` (dùng các ID ở bảng trên).
2. Router: `/import file-name=pilot-vlan20-rollback.rsc` (file `deploy/mikrotik-hotspot/pilot-vlan20-rollback.rsc`). Có thể xóa thêm thư mục `wmk-gw`.

## Kiểm thử còn lại (cần điện thoại thật ở tầng 1)

1. Kết nối TEST-HOTSPOT → nhận IP 192.168.16.x → popup mở `https://wifi.nxbctqg.net` với cert hợp lệ.
2. Cấp quyền bằng tay trên router (user + `active login`) → có Internet ngay.
3. Xóa `active` + `user` (mô phỏng Reset) → mất Internet ngay → `kick-sta` → popup hiện lại → cấp lại được.
4. Roam giữa hai AP tầng 1 → phiên vẫn còn.
5. Đo tốc độ: speedtest khi đã đăng nhập.

Luồng portal tự động (backend nhận diện máy từ bảng host hotspot) thuộc Giai đoạn 2. Code chưa được viết.
