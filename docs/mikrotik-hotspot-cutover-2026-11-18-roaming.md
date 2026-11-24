# Giữ phiên khi roaming và bảo vệ SSID nhân viên — 18/11/2026 01:00–01:30

Image `wifimarketing:hotspot-roam-20261118`. Container cũ giữ lại với tên `*-prev-hotspot-main-20261117`.

## Roaming giữa AP và giữa các tầng

**Vì sao không phải xác thực lại:**
- Phiên nằm trên ROUTER 1, không gắn với AP. Cả 72 AP phát NXBST-2026 trên cùng VLAN 20 / 192.168.16.0/21. Khi đổi AP hay đổi tầng, máy giữ nguyên MAC và IP, nên router coi là cùng một phiên.
- `hs-guest` / `hs-meeting` và user profile `wmk-guest` đặt `idle-timeout=none` và `keepalive-timeout=none`. Máy ngủ, vào thang máy hay ra khỏi vùng phủ sóng một lúc thì phiên vẫn còn.
- DHCP `dhcp-guest` cấp IP theo `client-mac,client-id`, lease 4h, dài hơn phiên tối đa 240 phút. Khi máy kết nối lại, nó nhận đúng IP cũ.
- Lớp bảo vệ thêm (mới): `resumeGatewaySession`. Nếu router mất phiên (đổi IP, router khởi động lại) mà ledger còn hạn cho **đúng MAC đó** (MAC lấy từ bảng host của router), thì `/api/captive` và `/api/portal` tự đăng nhập lại trên router với thời gian còn lại. Máy không thấy popup.
  - Không bao giờ khôi phục phiên đã bị thu hồi hoặc đã hết hạn (Reset 13:30/00:59, Reset WiFi, chiến dịch kết thúc, buổi họp kết thúc).
  - Không gia hạn phiên, không chuyển phiên sang hotspot server khác.
  - Mỗi lần khôi phục ghi log `[hotspot-gateway] resumed session without a new consent`.

**Giả lập (thiết bị test là IP VLAN 20 của AP T1-Sảnh):**
1. Kết nối → có Internet (0,15 s).
2. Xóa phiên trên router (mô phỏng roam mất phiên).
3. `/api/captive` → `captive:false` (0,08 s), router có lại phiên.
4. Xóa lần nữa, rồi mở portal → bypass thẳng tới trang đích, router có lại phiên.
5. Dọn dẹp → `revoked|expired`.

**Trường hợp vẫn phải đăng nhập (đúng thiết kế):**
- Chuyển giữa **hai SSID khác nhau** (NXBST-2026 ↔ WIFI PHÒNG HỌP). Hai mạng tách biệt, và phòng họp bắt buộc điểm danh.
- Máy tự đổi địa chỉ MAC riêng tư. Ví dụ iPhone đặt "Private Wi-Fi Address: Rotating" (khoảng 2 tuần một lần): với mạng, đó là một thiết bị mới.

## WFH và Management-Wifi: không bị thay đổi

- UniFi: cả hai SSID giống hệt baseline đầu tối 17/11 (WPA-PSK, network Default, nhóm "All APs", `is_guest=false`, fast roaming, min-rate).
- Router: diff `/export` hiện tại với `router1-before-vlan20-20261117.rsc`, sau khi loại các đối tượng hotspot VLAN 20/11. Chỉ khác 3 placeholder `place hotspot rules here` mà RouterOS tự tạo, đều ở trạng thái **disabled**. `dhcp-lan`, firewall/NAT/FastTrack của LAN và DNS không đổi.
- Sửa: lệnh kick sau khi thu hồi (`selectGatewayKickTargets`) giờ chỉ kick máy **đang kết nối SSID gateway**. Laptop giữ cùng MAC mà đang ở WFH/Management sẽ không bao giờ bị ngắt.
- Không gỡ DHCP option 114 khỏi `dhcp-lan` (đề xuất trước đó đã rút lại), vì việc đó đụng tới mạng của WFH/Management.

## Reset 00:59 thật đầu tiên

Phiên NXBST duy nhất (`ee:55:…`, cấp lúc 22:37) bị thu hồi lúc 00:58:53, lý do `expired`. Phiên này được cấp từ bản cũ còn làm tròn số phút; bản hiện tại thu hồi đúng 00:59:00.
