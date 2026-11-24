# Rà soát toàn hệ thống (ứng dụng, router, switch) — 23/11/2026 23:30–23:55

## 1. Kết quả theo lớp

### Ứng dụng (dữ liệu thật 4 ngày, access log Caddy và log backend)

| Chỉ số | Kết quả | Đánh giá |
|---|---|---|
| `/api/captive` từ mạng khách VLAN 20 | 12.786 lượt, **0 lỗi**, 0 lượt > 2 s | Rất tốt |
| `/api/captive` từ LAN nhân viên | 386 lượt, **100% 503**, 226 lượt > 2 s (tới 8,4 s) | **Lỗi.** Đã sửa (mục 2) |
| Bấm Kết nối | 531/531 thành công; p50 98 ms, p95 157 ms | Rất tốt |
| Lỗi hoặc cảnh báo trong log backend | 0 | — |
| Tự khôi phục phiên | 129 lần, **cả 129 do máy đổi IP** (DHCP khách 4 h < phiên tới 00:59) | Đã giảm nguyên nhân (mục 2) |
| CPU backend lúc vắng | 13% (worker roaming vẫn gọi `stat/sta` 2 s/lần) | Đã sửa → 4,5% |
| DB | 371 MB; `operational_logs` 331 MB là dữ liệu cũ, dừng từ 31/10 | Không gây nghẽn; có thể dọn sau |
| Máy chủ | load 0,3; RAM trống 14 GB | Dư |

### Router 1 (CCR2004)

| Hạng mục | Kết quả |
|---|---|
| CPU / nhiệt độ / quạt | 0% / 57 °C / bình thường |
| PPPoE | Kết nối liên tục 3 tuần 6 ngày, MTU 1492 |
| Lỗi cổng (ether1, ether2, sfp1) | 0 |
| Kết nối / DNS | 479 / 1.048.576; DNS cache 364 KB / 4 MB |
| Hotspot | 183 phiên; bảng host 1.126 mục, trong đó 943 máy chưa đăng nhập (820 im lặng > 1 h) → đã dọn (mục 2) |
| **Nguồn PSU2** | **`fail`.** Router chạy bằng 1 nguồn duy nhất → cần thay hoặc kiểm tra phần cứng |
| QoS | Chưa có. WAN đo được khoảng 375/172 Mbps; chưa có lịch sử lưu lượng → đã bật Graphing để thu số liệu |

### Switch (CORE, T2, T4, T6, T9, ROUTER 2)

| Hạng mục | Kết quả |
|---|---|
| CPU / thời gian chạy | 0–12% / 3–4 tuần không khởi động lại |
| Cấu hình | Đồng nhất: RSTP, `vlan-filtering=no`, DHCP snooping bật, trusted đúng 2 uplink SFP |
| Rớt link | Toàn bộ là chuyện cũ (3–11/11) hoặc do chủ động khởi động lại AP khi phân kênh (17/11, 19/11). **Không có cổng nào rớt link sau 20/11** |
| Cổng đồng | Đều 1 Gbps full-duplex; tx-drop vài trăm gói trong 3 tuần (không đáng kể) |
| **CORE sfp-sfpplus11 ↔ T2 sfp-sfpplus4** | **Đang phát sinh lỗi FCS** (+6/90 s, khoảng 0,02% gói lúc ban đêm). Đây là **root-port đang mang toàn bộ lưu lượng của T2**. Công suất quang tốt (thu −4,5 dBm), nên khả năng cao do đầu nối bẩn hoặc dây nhảy. Đường dự phòng T2 sfp2 ↔ CORE sfp12 từng rớt link 399 lần (tới 5/11), nên **không** chuyển RSTP sang đó |

## 2. Đã sửa trong đợt này

| # | Sửa | Kết quả kiểm chứng |
|---|---|---|
| 1 | Code `capport.ts`: không còn chiến dịch UniFi guest thì máy không thuộc gateway (LAN nhân viên) được trả `captive:false` ngay. Có chiến dịch UniFi trở lại (rollback) thì đường cũ tự chạy lại | LAN: 200 trong 0,2 s (trước: 503 sau 4–9 s). Khách: không đổi |
| 2 | Code `campaign-roaming-worker.ts`: không có chiến dịch UniFi guest thì ghi `idle` và không gọi controller | CPU backend 13% → 4,5% |
| 3 | Router: `dhcp-guest` lease 4 h → **1 ngày**, `dhcp-meeting` 2 h → **8 giờ** | Máy rời đi rồi quay lại trong ngày giữ IP cũ, nên ít phải khôi phục phiên |
| 4 | Router: `hs-guest` và `hs-meeting` idle-timeout **10 phút** (chỉ máy chưa đăng nhập; profile `wmk-guest` vẫn none) | Bảng host 1.126 → 185; phiên active giữ nguyên 183 |
| 5 | Router: Graphing cho `pppoe-out1` (không ghi flash) | Có số liệu lưu lượng WAN theo ngày/tuần để quyết định QoS |

Code: 1911 test pass; image `wifimarketing:tuning-20261123` (container cũ giữ tên `*-prev-hotspot-deadline-20261118`). Sao lưu router: `/home/nxb/wifimarketing-backups/router1-before-tuning-20261123.rsc`.

## 3. Việc cần người làm tại chỗ hoặc cần quyết định

1. **Thay hoặc kiểm tra PSU2 của Router 1** (phần cứng). Hiện router không có nguồn dự phòng.
2. **Vệ sinh hoặc thay dây nhảy quang CORE sfp11 ↔ T2 sfp4** (hoặc module SFP-10G-SM13-10) trong giờ vắng. Sau đó đọc lại bộ đếm `rx-fcs-error` của CORE sfp-sfpplus11 xem còn tăng không.
3. **QoS:** sau 3–5 ngày Graphing, nếu đường WAN chạm trần vào giờ cao điểm thì áp chia đều băng thông theo từng máy (PCQ) cho dải khách.
4. Sáng 24/11: đọc log `nxbdhcp` trong khoảng 07:00–10:00 để kết luận lỗi `USER_IP_TIMEOUT`.
5. AC LR chưa adopt; 2 AP cùng tên "Phòng họp 702".
6. (Không gấp) Dọn `operational_logs` cũ (331 MB).

## 4. Dọn ổ đĩa máy chủ (24/11 ~00:10)

- Trước: `/` 371 GB / 466 GB (84%). Sau: **105 GB (24%)**, trống 342 GB.
- Đã xóa:
  - 13 container rollback cũ đã dừng;
  - 95 image `wifimarketing` / `wifimarketing-monitor-collector` cũ không còn container dùng;
  - image dangling (90 GB);
  - toàn bộ Docker build cache (122 GB).
- Giữ lại:
  - image đang chạy `tuning-20261123`;
  - 2 bản rollback `reset-mode-20261119` (`*-prev`) và `hotspot-deadline-20261118`;
  - mọi volume (DB, Greenbone, UniFi), image Greenbone/Zabbix/UniFi;
  - `/home/nxb/wifimarketing-backups`.
- Lưu ý: mỗi lần build tạo thêm khoảng 3 GB image và cache. Sau vài lần deploy nên chạy lại `docker builder prune -a -f` và xóa image rollback cũ, chỉ giữ 2 bản gần nhất.

## 5. WFH / Management-Wifi

- Sau bản sửa `capport.ts`, máy LAN hỏi `/api/captive` nhận `captive:false` trong khoảng 0,2 s (trước: 503 sau 4–9 s).
- dhcp-lan: 35 lease động + 71 static, lease 8 h.
- Máy Management: −60 dBm, satisfaction 99–100.
- 0 cảnh báo UniFi cho máy nhân viên trong 20 h.
- Cấu hình WFH, Management-Wifi và dhcp-lan **không thay đổi**.
- Còn lại: dhcp-lan vẫn phát option 114 (CAPPORT), nên máy nhân viên vẫn hỏi portal server. Có thể gỡ option này khỏi network 192.168.0.0/22 để 2 mạng không phụ thuộc portal. Việc này cần anh/chị duyệt.

## 6. Gỡ option 114 khỏi DHCP LAN (24/11, anh/chị đã duyệt)

- `/ip dhcp-server network set [find address="192.168.0.0/22"] dhcp-option=""`.
- Sao lưu trước khi đổi: `/home/nxb/wifimarketing-backups/router1-before-remove-opt114-lan-20261124.rsc`.
- Mạng khách VLAN 11 (192.168.8.0/22) và VLAN 20 (192.168.16.0/21) **giữ** option 114.
- Máy nhân viên nhận cấu hình mới khi gia hạn IP (lease 8 h). Trong thời gian chờ, máy nào còn hỏi `/api/captive` vẫn được trả `captive:false` ngay nhờ bản sửa code.
- Rollback: `/ip dhcp-server network set [find address="192.168.0.0/22"] dhcp-option=nxb-capport-114`.
