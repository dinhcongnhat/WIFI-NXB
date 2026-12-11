# Kiểm tra NXBST-2026 tầng 1 và tầng 7 (báo không kết nối được, chậm) — 27/11/2026 13:20

## 1. Lõi hệ thống: bình thường

| Hạng mục | Kết quả |
|---|---|
| AP T1 / T7 | Online hết; chạy liên tục 7–23 ngày; uplink 1 Gbps |
| DHCP VLAN 20 | 279/2.033 IP; 306 lượt cấp hôm nay; router trả lời trong 1 s; chỉ 2 lượt "offering without success" |
| DNS router | 0–55 ms; cache 933 KiB / 4 MiB |
| Portal | `/api/captive` 4.712 lượt; Kết nối 153/153 `authorized` (p50 78 ms, p95 126 ms); 0 lỗi 5xx; worker gateway healthy (155 phiên) |
| WAN | Đỉnh tuần khoảng 175 Mbps, hôm nay < 125 Mbps (đường truyền khoảng 375 Mbps). Không nghẽn |

## 2. Nguyên nhân: sóng 2.4 GHz

- **T1 - Phòng sách** thấy 246 mạng lạ, 233 trong đó ở **kênh 6**: chủ yếu camera hành trình ô tô (70mai, CarDV, Vietmap…), mạnh tới −52 dBm.
  - Tỷ lệ phát lại gói (retry) 20–82% ở nhiều giờ trong ngày.
  - Lúc 7 giờ, mỗi AP tầng 1 có khoảng 35 máy.
  - Thiết bị bị IP timeout nhiều nhất hôm nay (6 lần) nằm trên AP này.
- **Tầng 7:** 4/6 AP (701, 704, 707, HL-T7) cùng **kênh 6**. HL-T7 bận 46–55% kể cả lúc 4 giờ sáng không có máy, nghĩa là bị nhiễu ngoài (camera hành trình, mạng FTU).
- Phần lớn máy dùng 5 GHz (76/85). 5 GHz tầng 7 tốt: retry 3–7%, satisfaction 95–100.
- Tầng 7 phát 5 GHz 12 dBm, có min-RSSI −80. Cấu hình này có từ trước 19/11 và vẫn được giữ.

## 3. Đã đổi (27/11, người dùng duyệt áp dụng ngay)

| AP | 2.4 GHz cũ | Mới |
|---|---|---|
| T1 - Phòng sách | 6 | **11** (T1 - Sảnh giữ kênh 1) |
| T7 - 701 | 6 | **1** |
| T7 - 707 | 6 | **11** |

- Tầng 7 sau khi đổi: kênh 1 có 701 và 705; kênh 6 có 704 và HL-T7; kênh 11 có 703 và 707.
- Sao lưu trước khi đổi: `/home/nxb/wifimarketing-backups/unifi-t1-t7-radio-before-20261127.json`.
- Không đổi WLAN, WFH, Management, router.
- Cách áp dụng và kiểm chứng:
  - Sau khi lưu cấu hình, AP vẫn phát kênh 6. Đã chạy `force-provision`, khoảng 3–4 phút sau cả 3 AP phát đúng kênh mới (kiểm tra bằng `vap_table`).
  - **Không cần khởi động lại AP.** Số máy trên từng AP giữ ổn định trong lúc đổi.

## 4. Theo dõi tiếp

- Sáng 28/11 lúc 7–9 giờ: xem retry của T1 - Phòng sách và mức bận (CU) 2.4 GHz tầng 7, so với số liệu ở mục 2.
- Tầng 1 chỉ có 2 AP cho sảnh và phòng sách, lại đông người qua lại lúc 7 giờ. Nếu vẫn chậm, nên thêm AP ở sảnh, hoặc nâng tốc độ tối thiểu 2.4 GHz của NXBST từ 1 lên 6 Mbps (áp cho toàn tòa, cần duyệt riêng).

## 5. Thử thực tế iPhone tầng 1 (T1 - Sảnh, 5 GHz −48 dBm)

**Lần 1 (13:39–13:41, xoay khoảng 1 phút):**

| Thời điểm | Sự kiện |
|---|---|
| 13:39:41 | Kết nối AP |
| 13:39:42 | Nhận IP |
| 13:39:45 | CAPPORT trả `captive:true` (0,045 s) |
| 13:39:45 → 13:40:54 | **70 s máy không gửi request nào tới portal**, rồi tự xin DHCP lại (vẫn bám AP, không rớt sóng) |
| 13:40:59 | Portal mở (< 0,5 s) |
| 13:41:17 | Kết nối thành công (0,085 s) |

**Lần 2 (13:52, bắt gói trên router, phiên đã thu hồi trước):**

| Thời điểm | Sự kiện |
|---|---|
| 13:52:16.35 | Nhận IP |
| 13:52:17.23 | CAPPORT trả lời |
| 13:52:17 → 13:52:26 | iOS chờ khoảng 9 s rồi mới mở màn hình portal |
| 13:52:27.47 | Portal hiện đủ |
| 13:52:33.07 | Bấm Kết nối, có Internet |

Tổng khoảng 17 s, phần hệ thống xử lý < 0,5 s.

**Kết luận từ bản bắt gói:**
- Router chặn traffic của máy chưa đăng nhập bằng TCP reset ngay lập tức, không làm máy phải chờ timeout.
- DNS trả lời ngay.
- Khoảng chờ nằm trong iOS (lúc máy đã có IP và đã nhận phản hồi CAPPORT).

**Thống kê 26–27/11:** khoảng 1/3 lượt có thời gian từ CAPPORT tới mở portal trên 50 s. Không tách được theo loại máy vì Caddy cố ý không ghi User-Agent.

**Máy Windows 13:42 ("Connecting"):** không có DHCP nào gửi tới router và UniFi không ghi nhận lượt kết nối NXBST, tức là máy dừng ở bước kết nối WiFi của chính nó. Lúc 13:42:42 máy này đang ở Management-Wifi.

## 6. Nguyên nhân gốc tầng 1: AP thiếu bridge VLAN 20 (27/11 15:20)

- iPhone `5e:83:d3:51:44:14` bắt T1 - Phòng sách lúc 15:05:54 (−62 dBm). Log AP ghi `[DHCP-SM] d-d-d-d`, `dhcp_noresp`: máy gửi 4 gói xin IP mà không có phản hồi, sau đó tự đặt IP 169.254. Máy kẹt 6,5 phút cho tới khi chuyển sang AP Sảnh, nhận IP sau 2 giây.
- Bắt gói đồng thời trên SWITCH T2 và router: cổng ether24 (Sảnh) có gói xin IP và phản hồi; **cổng ether23 (Phòng sách) không có gói nào**.
- Trong AP Phòng sách **không có `br0.20`**: VAP NXBST `ra1` và `rai1` không được nối với `eth0.20`. Theo log DHCP-SM từ 26/11, gần như mọi lượt xin IP tại AP này đều thất bại (`r-r-r-d-d-d`), còn ở AP Sảnh gần như đều thành công. Lỗi có từ trước lần đổi kênh 13:29; lần đó chỉ áp dụng nhanh phần kênh (`fastapply`).
- Quét SSH (chỉ đọc) 73 AP: thêm **T10 - 1003** và **T3 - 306** bị lỗi giống hệt.
- Đã khởi động lại (người dùng duyệt):
  - T1 - Phòng sách lúc 15:22;
  - T10 - 1003 lúc 15:28.

  Cả 2 AP đã có `br0.20` gồm `ra1, rai1, eth0.20`. Switch đã thấy máy NXBST đi ra từ cổng Phòng sách.
- T3 - 306: hẹn khởi động lại 22:00 27/11, vì đang có máy Management. Script `scratchpad/restart_t3306.sh`, log `restart_t3306.log`.
- Cách kiểm tra lại: SSH vào AP, chạy `brctl show`, bridge `br0.20` phải có `eth0.20`, `ra1`, `rai1`. Trong `/var/log/messages`, các dòng `[DHCP-SM]` phải có `o`/`a`.

## 7. Sửa T3 - 306 và rà soát toàn bộ AP (27/11 21:07)

- Người dùng duyệt sửa ngay: đã hủy lịch 22:00 và khởi động lại T3 - 306 lúc 21:07. AP có `br0.20` ngay sau khi chạy lại.
- Quét SSH chỉ đọc 74 AP (`scratchpad/ap_scan.py`, `ap_probe.sh`, kết quả `ap_scan.json`):
  - Mọi VAP NXBST nằm trong bridge có `eth0.20`; WFH và Management nằm trong `br0` có `eth0`. **0 AP lệch.**
  - Không AP nào thiếu RAM hay tải cao. Không có lỗi firmware/driver thật; các dòng log khớp bộ lọc chỉ là quét kênh RRM định kỳ.
  - T6 - 605 và T6 - 607 bị đếm "DHCP fail" do bản ghi `B(R)`/`B(A)`, không phải lỗi. Lượt xin IP gần nhất ở cả 2 AP đều thành công.
- Còn tồn tại, chờ duyệt:
  1. **CORE sfp-sfpplus9 ↔ SWITCH T4 sfp-sfpplus2** (trục cho các AP tầng 3–5): CORE đếm 4,3 triệu FCS từ 15/11 và vẫn tăng (+25 trong 2 phút lúc 21:10). T4 đếm 588 nghìn. Công suất quang tốt (−6,3 dBm), nên nghi module SFP hoặc dây nhảy bẩn/hỏng.
  2. **T3 - 305** chỉ link 100 Mbps ở SWITCH T4 ether18, đáng lẽ phải 1 Gbps. Nghi dây mạng hoặc đầu bấm hỏng.
  3. **"AC LR"** (U7LR, 192.168.1.136) đang chờ adopt, không phục vụ khách.
  4. Cũ: Router 1 hỏng PSU2; FCS cũ của CORE sfp11 ↔ T2 sfp4 hiện không còn tăng.
- 2.4 GHz ở một số phòng họp bận 50–57% dù không có máy kết nối: nhiễu từ bên ngoài, chỉ theo dõi.

## 8. Chọn đường uplink chính cho từng switch (27/11 21:38)

RSTP: SWITCH CORE là root (priority 0x1000). Mỗi switch tầng có 2 đường quang lên CORE. Tình trạng đo lúc 21:20 (FCS / link-downs ở hai đầu):

| Switch | Đường | FCS (CORE / switch tầng) | Link-downs | Quyết định |
|---|---|---|---|---|
| T2 | sfp4↔CORE11 | 1.406 / 0 | 3 / 20 | Giữ làm chính |
| T2 | sfp2↔CORE12 | 1.647 / 30.483 | 30 / 399 | Dự phòng, kém |
| T4 | sfp2↔CORE9 | 4.301.710 / 588.614, vẫn tăng | 4 / 73 | **Hạ xuống dự phòng** |
| T4 | sfp4↔CORE10 | 0 / 3.192 | 1 / 6 | **Chọn làm chính** |
| T6 | sfp4↔CORE7 | 1 / 201 | 0 / 7 | Giữ làm chính |
| T6 | sfp2↔CORE8 | 0 / 2 | 5 / 4 | Dự phòng; công suất nhận ở CORE8 −12,3 dBm, yếu |
| T9 | sfp4↔CORE5 | 0 / 7 | 2 / 7 | Giữ làm chính |
| T9 | sfp2↔CORE6 | 0 / 14 | 1 / 6 | Dự phòng, tốt |

- Thay đổi duy nhất: trên SWITCH T4, `/interface bridge port set [find interface=sfp-sfpplus2] path-cost=20000`. Root-port chuyển sang sfp-sfpplus4 lúc 21:38:29.
  - Gián đoạn: mất 1 gói ping tới AP T3 - 305 (khoảng 1 s); switch T4 không mất gói nào.
  - Lệnh tự hoàn tác sau 5 phút đã được đặt trước khi đổi và gỡ sau khi kiểm tra ổn.
- Kiểm chứng: sau 2 phút không có FCS mới trên đường mới; lưu lượng đi qua sfp4. DHCP qua AP sau T4 vẫn thành công (T4 - 405 lúc 21:40, 21:43, 21:46). 25/25 AP tầng 3–5 online.
- Hoàn tác: `/interface bridge port set [find interface=sfp-sfpplus2] path-cost=2000` trên 192.168.0.6. Hoặc `unset path-cost` để trở về giá trị tự động.
- Đường CORE9↔T4 sfp2 vẫn cần vệ sinh hoặc thay dây/SFP trước khi dùng lại làm dự phòng tin cậy. T2 sfp2↔CORE12 rớt link 399 lần, cũng nên kiểm tra.

## 9. Audit 01/12: rớt mạng, "No Internet", chập chờn (807, 502, tầng 1)

**Đã loại trừ:**
- Router không tự cắt máy ngủ: `wmk-guest` có idle-timeout và keepalive-timeout đều là none.
- DNS router trả lời 26–55 ms.
- Portal: 329/329 lượt Kết nối authorized trong 8 giờ.
- Bridge VLAN trên 74 AP đều đúng; lỗi `br0.20` không tái phát.

**Phát hiện:**
1. **Reset 00:59 hằng đêm** (đúng chính sách) thu hồi mọi phiên. Sáng ra, máy vẫn tự bắt WiFi nhưng không ai mở lại portal, nên máy báo "No Internet". Lúc 12:30 có 17 máy NXBST bắt sóng mà không có phiên; 11 máy trong số đó có phiên hôm qua hết hạn lúc 00:59.
2. **807:** máy `aa:12:d3:7c:01:25` lặp vào 2.4 GHz rồi bị ngắt ngay hàng nghìn lần (1.504 deauth reason 6; deny mỗi khoảng 2 phút trong 11:27–12:24), do NXBST bật `no2ghz_oui` (chặn 2.4 GHz với thiết bị hỗ trợ 5 GHz). 5 GHz ở 807 và 502 chỉ phát 12 dBm (2.4 GHz 6 dBm), có min-RSSI −80.
3. NXBST bật Roaming Assistant 5 GHz −75 dBm, `bss_transition` bật, fast roaming tắt. T1 - Sảnh có 5 lần xác thực thất bại khi roaming kiểu FT.
4. 11:16: thu hồi hàng loạt 162 máy WiFi phòng họp (192.168.8.x) — khả năng do kết thúc buổi họp, chưa đối chiếu lịch họp.

**Đã làm (người dùng yêu cầu cấp Internet hôm nay):**
- Ghi sổ phiên `hotspotGateway:session:hs-guest:<mac>` (active, campaign NXBCTQGST, hết hạn 02/12 00:59, cùng resetEpoch) cho 15 máy. Đã đăng nhập ngay trên router cho 8 máy.
- 7 máy đang ngủ (chưa có host trên router): `scratchpad/grant_retry.sh` thử đăng nhập mỗi 30 giây tới 00:57, log ở `grant_retry.log`.

**Đã áp dụng 01/12 12:39 (người dùng duyệt "áp dụng ngay"):**
- NXBST-2026: `no2ghz_oui` true→false; `roaming_assistant_na_enabled` true→false.
- T8 - 807 và T5 - 502: 5 GHz tx_power 12→17 dBm (custom).
- Sao lưu cấu hình cũ: `/home/nxb/wifimarketing-backups/unifi-nxbst-rf-before-20261201.json`. Hoàn tác bằng cách PUT lại các giá trị trong file này.
- Kiểm chứng: 74/74 AP online sau khoảng 15 s provisioning. Số máy NXBST giữ 103–108. Quét SSH 74 AP: không AP nào lệch bridge. Sau khi đổi, 807 và 502 có 0 lượt deny.

## 10. Tăng công suất phát (01/12 12:44–12:49, người dùng yêu cầu)

- 56 AP: 5 GHz custom 12/16 → 17 dBm, áp dụng theo đợt 10 AP. Không đổi PHÒNG HỌP T11 - 1/2 (AP điểm danh) và T11-P.TrưngBày (cố ý để thấp cạnh phòng họp). Sao lưu: `/home/nxb/wifimarketing-backups/unifi-radio-before-power-20261201.json`.
- T1 - Sảnh và T1 - Phòng sách: cả 2 băng tần đặt `high`. Thực tế 2.4 GHz 10 → 16 dBm; 5 GHz ở kênh 44/48 vẫn 17 dBm, có thể do giới hạn VN của dải kênh thấp (chưa xác minh).
- Sau đổi: 74/74 AP online, 106 máy NXBST, không AP nào lệch bridge.
- Tầng 1 hay mất sóng:
  - Phòng sách phủ yếu: máy rời AP ở tín hiệu trung vị −75 dBm, 24/48 lượt dưới −75 (Sảnh trung vị −66).
  - Không có radio reset. Chỉ có quét nền RRM khoảng 1 phút mỗi giờ (Sảnh phút :29–30, Phòng sách :23–24).
  - 2.4 GHz nhiễu nặng do camera hành trình.

## 11. Kiểm tra 01/12 14:18: máy "không có Internet"

- 144 máy NXBST, 140 có phiên. Đã cấp cho 4 máy còn thiếu (sổ phiên + login router, tới 02/12 00:59):
  - `46:58:f4:cb:d3:35` — PHÒNG HỌP 802, −79 dBm;
  - `ec:ed:04:d9:2b:d7` — LAPTOP, T11-P.TrưngBày;
  - `92:f0:70:08:32:ef` — Redmi, T5 - 501-1;
  - `7e:56:ea:d8:12:2e` — Tầng hầm.
- 7 máy đang ngủ từ đợt 12:30 đều đã tự có Internet trong khoảng 12:38–13:40 (`grant_retry.log`).
- Hôm nay không có phiên NXBST nào bị thu hồi giữa ngày: chỉ có `expired` 70 phiên lúc 00:59 và `meeting-ended` 169 phiên lúc 11h (WiFi phòng họp). Portal: 335/335 lượt Kết nối authorized; backend không có lỗi.
- Luồng portal từ 00:59 (Caddy, theo IP khách): 251 IP; 169 IP đã bấm Kết nối; 24 IP mở portal mà không kết nối; 58 IP chỉ hỏi CAPPORT (phần lớn là phiên được resume).
- Máy tính Windows (ví dụ 192.168.17.124 mở `/portal` 84 lần, 192.168.16.150 mở 21 lần): chỉ có các lần GET `/portal` theo chùm khoảng 10 lần/2 giây, không bao giờ gọi `/api/portal`. Đây là ứng dụng nền bị hotspot chuyển hướng, không phải trình duyệt. Người dùng chưa từng mở portal trên trình duyệt; Windows không hỗ trợ CAPPORT nên không có popup tin cậy.
- Service Worker PWA (`public/sw.js`) loại trừ `/portal` và `/api/`, nên không liên quan.

## 12. Đổi DNS upstream của Router 1 (01/12 15:28, người dùng duyệt)

- Trước khi đổi: `servers=1.1.1.1,8.8.8.8`. Đo từ controller: Cloudflare 1.1.1.1 và 1.0.0.1 trả lời trong 191–239 ms, từng timeout (theo audit); Google 8.8.8.8 và 8.8.4.4 trả lời trong 15–63 ms.
- Sau khi đổi: `/ip dns set servers=8.8.8.8,8.8.4.4,1.1.1.1`. Cache giữ nguyên (1352→1354 KiB), không gián đoạn; 196 phiên hotspot vẫn active.
- Kiểm chứng qua 192.168.0.1 và 192.168.16.1:
  - tên có cache: 0 ms;
  - tên chưa có cache (NXDOMAIN): 55–75 ms;
  - `wifi.nxbctqg.net` vẫn trỏ 192.168.1.253.
- Sao lưu: `/home/nxb/wifimarketing-backups/router-dns-before-20261201.rsc`. Hoàn tác: `/ip dns set servers=1.1.1.1,8.8.8.8`.
- Theo dõi: so số sự kiện `dns timeout` trong STA-TRACKER của AP (HL-T9, HL-T8, T8-807) sau 24 giờ với số liệu audit (209 sự kiện trên 42 AP).

## 13. Tầng 1: 5 GHz Phòng sách medium → high (03/12 00:40, người dùng duyệt)

- Trước khi đổi: Phòng sách 5 GHz `medium` (thực phát 11 dBm); Sảnh `high` (17 dBm), giữ nguyên. 2.4 GHz tắt trên ít nhất 64 AP (người dùng chủ động tắt vì nhiễu).
- Sao lưu: `/home/nxb/wifimarketing-backups/unifi-radio-before-phongsach-*.json`.
- Lúc máy nhảy AP, tín hiệu trung vị ở AP mới khoảng −67 tới −73 dBm (01/12 và 02/12): máy nhảy ở vùng sóng yếu. Chưa đo được hai AP nghe nhau mạnh cỡ nào.
- Cần so lại khung 15–18h: 02/12 có 154 lượt nhảy (71 lượt của một máy), 69 lượt mất sóng.
