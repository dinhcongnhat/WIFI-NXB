# Sự cố: người dùng bị ngắt và hiện popup giữa chừng — 18/11/2026

## Hiện tượng

Một số người đang dùng NXBST-2026 thì bị mất mạng và popup đăng nhập hiện lên, dù không đến giờ reset 13:30 hay 00:59.

## Số liệu từ ledger `hotspotGateway:session:*` (07:00–18:05)

| Nhóm | Số lượt thu hồi | Thời điểm | Nhận xét |
|---|---|---|---|
| Reset 13:30 theo thiết kế | 19 | 13:32:04 → 13:48:30 | **Đúng.** Mốc 13:30 cộng offset riêng mỗi máy (2–21,5 phút) để không ngắt tất cả cùng lúc. Trễ trung bình 4 giây |
| Reset 00:59 | 1 | 00:58:53 | Đúng (phiên do bản cũ cấp, làm tròn sớm 7 giây) |
| **Hết 240 phút (lỗi)** | **91** | 11:30:17 → 18:03:38 | **Sai.** Mỗi lượt đúng 240 phút sau khi đăng nhập, ví dụ 07:30 → 11:30, 08:01 → 12:01 |

Số lần đăng nhập của mỗi thiết bị trong ngày (log `[portal-connect]`):

| Số lần | Số thiết bị | Đánh giá |
|---|---|---|
| 1 | 89 | Bình thường |
| 2 | 74 | Bình thường: sáng và sau 13:30 |
| 3 | 36 | Bị cắt sai ít nhất 1 lần |
| 4 | 11 | Bị cắt sai 2 lần |

Có 13 lượt tự khôi phục phiên khi roaming và không hiện popup, đúng thiết kế. Không có lỗi worker hay portal nào.

## Nguyên nhân

Chiến dịch NXBCTQGST có chính sách `{sessionMinutes: 240, workSessionEnabled: true}`, với `UNIFI_WORK_RESET_DRAIN/NIGHTLY/ROLLING_ENABLED=true`.

Ở luồng UniFi cũ (`campaign-sessions.ts:160`), khi bật **"Phiên làm việc"**, hạn phiên là **mốc reset kế tiếp** (13:30 cộng offset, hoặc 00:59). "Thời hạn phiên 240 phút" **không áp dụng**.

Khi chuyển sang MikroTik Hotspot, hàm `gatewayGrantWindow` lại lấy `min(240 phút, mốc reset)`. Kết quả:
- người đăng nhập buổi sáng bị cắt sau 4 giờ, rồi bị reset tiếp lúc 13:30;
- người đăng nhập sau 13:30 bị cắt lúc 17:30–18:00, rồi bị reset tiếp lúc 00:59.

Mỗi lần cắt, worker kick máy (đúng thiết kế cho lúc reset), nên popup hiện ra giữa lúc đang dùng.

Router cũng nhận `limit-uptime=240m`, nên tự cắt dù backend có sai hay không.

## Cách sửa (image `wifimarketing:hotspot-deadline-20261118`)

1. `gatewaySessionDeadline` (`src/lib/network/hotspot-gateway.ts`) tính hạn giống hệt luồng UniFi:
   - Phiên làm việc **bật**: tới mốc reset kế tiếp (13:30 + offset / 00:59) hoặc ngày kết thúc chiến dịch.
   - Phiên làm việc **tắt**: tới `sessionMinutes` hoặc ngày kết thúc chiến dịch.
   - Phiên họp: tới hết giờ họp. Bản UniFi trước đây tự gia hạn tới mốc này.
2. Worker phiên gateway tự hiệu chỉnh các phiên đang chạy. Phiên nào có hạn ngắn hơn hạn đúng thì được nới:
   - ghi ledger trước;
   - rồi đăng nhập lại trên router với thời gian còn lại (khoảng 0,1 s, không popup).

   Worker **không bao giờ rút ngắn** phiên. Log: `[hotspot-gateway] extended sessions to the policy deadline`.
3. Test: `tests/hotspot-gateway.test.ts` và `tests/hotspot-gateway-sessions.test.ts` (23 test). Toàn bộ 1896 test pass.

Lúc 18:13 có 82 phiên đang chạy, tất cả mang hạn 240 phút (18:15–22:12). Sau khi deploy, chúng sẽ được nới tới **00:59**.

## Sau khi sửa, người dùng chỉ thấy popup khi

- tới mốc reset 13:30 (từ 13:32 đến khoảng 13:52 tùy máy) hoặc 00:59;
- admin bấm "Reset WiFi" hoặc "Ngắt tất cả";
- chiến dịch kết thúc;
- đổi sang SSID khác, hoặc điện thoại tự đổi địa chỉ MAC riêng tư.

## Đã deploy (18/11 ~18:55)

- Image `wifimarketing:hotspot-deadline-20261118`. Container cũ giữ lại với tên `*-prev-hotspot-final-20261117`.
- Worker nới hạn 68 phiên đang chạy (lượt 60 phiên rồi lượt 8 phiên). Tất cả hết hạn lúc 00:59. Trên router, `session-time-left` khoảng 6h01m, cũng khớp 00:59.

## Rà soát WIFI PHÒNG HỌP trước buổi họp 19/11 lúc 9:00

**Test logic** (`tests/meeting-gateway-flow.test.ts`, 7 test). Với máy trên VLAN 11:
- Form điểm danh hiện ra dù không có AP MAC; phiên ký mang `gateway=hs-meeting`.
- Máy chưa điểm danh bị từ chối cấp Internet; máy đã điểm danh được cấp.
- Phiên kéo dài tới hết giờ họp, không bị cắt sau 240 phút.
- Worker UniFi không bao giờ bật guest cho WLAN phòng họp.
- Worker phòng họp xác nhận SSID đã phát khi `is_guest=false`.

Toàn bộ 1903 test pass.

**Hạ tầng:**
- UniFi: WIFI PHÒNG HỌP đang tắt chờ buổi họp, open, `is_guest=false`, VLAN 11, nhóm chỉ có T11-2. T11-2, HL-T11 và T11-P.TrưngBày đều online.
- Router: `hs-meeting` đang chạy, `dhcp-meeting` hoạt động, walled garden tới portal, firewall VLAN 11 → Internet/portal, không đi FastTrack.
- CAPPORT cho IP 192.168.8.x trả `captive:true` trong 0,05 s.

**Chạy thử thật** (buổi họp `e94c3f64` "CHẠY THỬ MIKROTIK - WIFI PHÒNG HỌP", 19:02–19:04):

| Bước | Kết quả |
|---|---|
| Bật buổi họp | Worker phát WIFI PHÒNG HỌP trên T11-2 (5 GHz và 2.4 GHz, RUN, `is_guest=false`) sau khoảng 30 s. Trong lúc AP provision, trạng thái tạm hiện "blocked … phải trực tuyến" 2 lần rồi tự chuyển sang `active` |
| Tắt NXBST tầng 11 | HL-T11 và T11-P.TrưngBày đã gỡ NXBST |
| Đọc AP tính có mặt | `attendance:sync` báo `healthy: true` |
| Kết thúc buổi họp | Sau khoảng 25 s: SSID phòng họp tắt, NXBST phát lại trên 2 AP, nhóm AP của WLAN trả về như cũ, không còn bản ghi treo |

Phần chưa thử được bằng máy thật: điện thoại vào VLAN 11 rồi điểm danh và bấm Kết nối, vì tối nay không có ai ở phòng họp. Phần này đã có test tự động; sáng mai cần một máy thử trước giờ họp.

**Checklist sáng 19/11:**
1. Tạo buổi họp như thường lệ, **trước 8:30**: SSID WIFI PHÒNG HỌP, chiến dịch PHÒNG HỌP TẦNG 11. Worker bật WiFi ngay khi buổi họp ở trạng thái READY hoặc ACTIVE.
2. Chờ khoảng 1 phút. Nếu trang quản trị tạm hiện "AP … phải trực tuyến" thì đó là lúc AP đang nhận cấu hình, sẽ tự hết.
3. Dùng 1 điện thoại thử: kết nối WIFI PHÒNG HỌP → nhận IP 192.168.8.x → popup hiện form điểm danh → điểm danh → Kết nối → có Internet.
4. Kiểm tra trạng thái WiFi phòng họp: `redis-cli get attendance:meeting-wifi:status` phải là `active`.
