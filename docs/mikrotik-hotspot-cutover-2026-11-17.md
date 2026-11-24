# Chuyển NXBST-2026 và WIFI PHÒNG HỌP sang MikroTik Hotspot — 17/11/2026 (22:20–22:35)

Việc chặn và mở Internet chuyển từ UniFi guest portal (controller → AP) sang **gateway MikroTik ROUTER 1**:
- Backend cấp quyền bằng REST: tạo `/ip/hotspot/user`, rồi `/ip/hotspot/active/login`, rồi đọc lại.
- Thu hồi quyền: xóa active, user và cookie, sau đó UniFi `kick-sta` để popup hiện lại.

Pilot TEST-HOTSPOT ở tầng 1 đạt: cấp quyền 95 ms, có Internet thật. Kế hoạch chi tiết: `/home/nxb/.claude/plans/zippy-floating-dongarra.md`.

## Sơ đồ sau chuyển đổi

```
NXBST-2026     → UniFi network GUEST-VLAN20 (VLAN 20) → 192.168.16.0/21, dhcp-guest (4h) → hotspot hs-guest
WIFI PHÒNG HỌP → MEETING-VLAN11 (VLAN 11)           → 192.168.8.0/22,  dhcp-meeting (2h) → hotspot hs-meeting
WFH / Management-Wifi → Default (untagged) 192.168.0.0/22, không qua hotspot
```

- Cả hai WLAN: `is_guest=false` (đã tắt UniFi portal), `l2_isolation=true`.
- Trước khi chuyển đã kiểm tra: **72/72 AP** của NXBST nhận được DHCP trên VLAN 20, tức là tag VLAN đi thông qua mọi switch.

## Thay đổi

**Router** (backup: `/home/nxb/wifimarketing-backups/router1-before-hotspot-cutover-20261117.rsc`, và `router1-before-vlan20-20261117.{rsc,backup}`):
- `deploy/mikrotik-hotspot/pilot-vlan20.rsc`: VLAN 20, DHCP, firewall/NAT, hotspot `hs-guest`, thư mục HTML `wmk-gw/`.
- `deploy/mikrotik-hotspot/meeting-vlan11.rsc`: hotspot `hs-meeting` trên `vlan11-meeting`.
- Dải hotspot được loại khỏi FastTrack (rule `no-fasttrack` đặt trước FastTrack). Mục đích: thu hồi quyền là cắt được ngay.

**UniFi:**
- network `GUEST-VLAN20` (`6afc5f5142406cb6336de2a0`);
- NXBST-2026 `networkconf_id` → VLAN 20, `is_guest=false`, `l2_isolation=true`;
- TEST-HOTSPOT đã tắt.

**Backend** (image `wifimarketing:hotspot-main-20261117`):
- Env: `HOTSPOT_GATEWAY_NETWORKS=192.168.16.0/21=hs-guest=NXBST-2026;192.168.8.0/22=hs-meeting=WIFI PHÒNG HỌP`, `UNIFI_ROAMING_PREWARM_ENABLED=false`. Có bản sao `*.env.bak-before-hotspot-cutover`.
- `src/lib/network/hotspot-gateway.ts`: nhận diện thiết bị bằng bảng host của router theo IP nguồn do Caddy niêm phong (không tin MAC trên URL); login, thu hồi, CAPPORT.
- `src/lib/network/hotspot-gateway-sessions.ts`: ledger `hotspotGateway:session:<server>:<mac>` và worker 5 giây. Worker làm các việc sau:
  - thu hồi theo giờ đồng hồ (240 phút, hạn chiến dịch, 13:30 có offset theo MAC, 00:59), rồi kick;
  - thu hồi phiên họp khi buổi họp kết thúc hoặc khi đăng ký bị xóa;
  - dọn phiên mồ côi trên router;
  - đồng bộ thiết bị miễn trừ thành `ip-binding type=bypassed` (comment `WMK exempt`);
  - ghi trạng thái vào Redis `hotspot-gateway:status`.
- `/api/portal`, `/api/connect`, `/api/captive` và submit điểm danh có nhánh gateway.
  - Với phòng họp, VLAN 11 là bằng chứng vị trí, không SSH vào AP.
  - Vẫn bắt buộc có đăng ký hoặc là khách được duyệt (`assertManagedMeetingAdmission`).
- Nút "Reset WiFi" / "Ngắt tất cả" của chiến dịch gateway: xoay epoch, thu hồi trên router, rồi kick.
- Hành động `reset-wifi` của `/api/announcements` không còn bounce interface. Bản cũ tắt hotspot đầu tiên, chính là `bridge` của toàn LAN.
- Worker UniFi tự bỏ qua các SSID gateway. Roaming observer và prewarm không còn SSH vào AP.

## Rollback (1–2 phút)

1. UniFi: NXBST-2026 → `networkconf_id=6add6343f4e19be6f9e7ba91` (Default), `is_guest=true`, `l2_isolation=false`.
2. Khôi phục env từ `*.env.bak-before-hotspot-cutover`, rồi `deploy-app-container.sh backend|frontend wifimarketing:vlan11-20261117`. Container cũ được giữ lại với tên `*-prev-vlan11-20261117`.
3. Router để nguyên. Hotspot chỉ chặn trên VLAN 20/11, không ảnh hưởng mạng LAN.

## Theo dõi

- Router:
  - `/ip hotspot active print where server=hs-guest`
  - `/ip dhcp-server lease print count-only where server=dhcp-guest`
- Log backend: `docker logs wifi-marketing-backend | grep portal-connect`
- Worker: `redis-cli get hotspot-gateway:status`

## Kiểm tra cuối và bản final (17/11 23:15–23:25)

Image `wifimarketing:hotspot-final-20261117` đã thay `hotspot-main-20261117`. Container cũ giữ lại với tên `*-prev-hotspot-gw-20261117`. Bản này sửa các lỗi tìm thấy khi rà soát:

| Lỗi | Hậu quả nếu không sửa | Sửa |
|---|---|---|
| Worker WiFi phòng họp chỉ phát SSID khi `is_guest=true` và UniFi portal sẵn sàng | Buổi họp đầu tiên **không phát được WiFi** | Với SSID gateway: yêu cầu ngược lại, `is_guest=false` (`meeting-wifi-worker.ts`, `meeting-wifi-unifi.ts`) |
| Đọc AP để tính có mặt chỉ nhận VAP guest và đọc ipset guest | Điểm danh không ghi nhận có mặt/vắng mặt | Nhận VAP không phải guest (vẫn đối chiếu BSSID), bỏ đọc ipset; có mặt = hostapd AUTH/ASSOC (`ap-ssh.ts`, `live-presence.ts`) |
| Kết nối trong phút cuối trước mốc reset bị làm tròn thành 0 phút | Báo lỗi "Phiên WiFi đã hết thời hạn" lúc 13:29 và 00:58 | Ledger lưu đúng hạn; router làm tròn lên, tối thiểu 1 phút (`gatewayGrantWindow`) |
| CAPPORT với thiết bị miễn trừ (bypass) trả `captive:true` | Máy được miễn trừ vẫn hiện popup | Host `bypassed` → `captive:false` |
| Ledger không bao giờ dọn bản ghi đã thu hồi | Worker chậm dần theo thời gian | Lọc `active` ngay trong DB; xóa bản ghi `revoked` quá 7 ngày |
| Trang SSID cho phép bật UniFi Portal hoặc mạng khách trên SSID gateway | Bị chặn hai lớp | Từ chối với SSID gateway |

**Giả lập end-to-end:** `simulate.sh`, dùng IP VLAN 20 của AP T1-Sảnh, kết quả đạt:

1. CAPPORT `captive:true` (0,18 s).
2. Portal nhận đúng chiến dịch NXBCTQGST.
3. Bấm Kết nối → `authorized` (0,13 s); router có phiên; ledger hạn 00:59.
4. CAPPORT `captive:false`, `seconds-remaining` khớp.
5. Mở lại portal → bypass.
6. Tới hạn → worker thu hồi (`revoked|expired`).
7. CAPPORT `captive:true`.
8. Xoay epoch (Reset WiFi) → trang portal cũ bị từ chối (400).
9. Mở portal mới → cấp lại thành công.
10. Dọn thiết bị test.

**Còn tồn tại:** máy nhân viên (WFH/Management, mạng LAN) nhận `503` từ `/api/captive` sau khoảng 4 s. Lỗi này có từ trước, do `dhcp-lan` vẫn phát option 114. Có thể gỡ option này vì khách không còn dùng mạng LAN.
