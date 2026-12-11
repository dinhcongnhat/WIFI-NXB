# Báo cáo kiểm tra WiFi: phản ánh phòng 503 gọi Zalo chập chờn

- **Ngày kiểm tra:** 09/12/2026, 08:45–09:00 (giờ VN, UTC+7)
- **Phạm vi log:** 02/12 10:13 → 09/12 08:50 (7 ngày, gồm 5 ngày làm việc)
- **Thiết bị đã kiểm tra:**
  - UniFi controller (100.122.50.90:8443), 75 thiết bị
  - AP T5 - 503: SSH, đọc `/var/log/messages` (154.444 dòng)
  - Router hotspot 192.168.0.2
  - SWITCH CORE 192.168.0.4
  - SWITCH T4 192.168.0.6, là switch cấp cổng cho AP 503
- **Cách làm:** chỉ chạy lệnh đọc (`print`, `monitor … once`, `ping`, đọc log, API GET). **Không thay đổi cấu hình nào.**

---

## 1. Kết luận ngắn

| # | Vấn đề | Mức độ | Liên quan 503 |
|---|---|---|---|
| 1 | **Roaming "ping-pong"**: điện thoại ở 503 liên tục nhảy sang AP khác dù sóng 503 vẫn mạnh, rồi quay lại | **Cao** | **Nguyên nhân khả dĩ nhất** |
| 2 | Sáng sớm máy đã bắt WiFi nhưng chưa có phiên hotspot (do reset 00:59), nên không vào được mạng cho tới khi mở lại portal | Trung bình | Có. Ví dụ hôm nay một máy mất mạng khoảng 27 phút |
| 3 | Một số AP khác có tỉ lệ phát lại hoặc rớt gói cao (HL-T10, PHÒNG HỌP 702, T2-204, HL-T4) | Trung bình | Không |
| 4 | Sợi quang dự phòng T4 sfp2 ↔ CORE sfp9 có 4,3 triệu lỗi FCS; Router 1 vẫn hỏng PSU2 | Rủi ro | Gián tiếp: nếu sợi chính đứt, tầng 3–5 chuyển sang sợi lỗi |
| 5 | Log hệ thống không được thu tập trung; router bị nhiễu log DHCP | Thấp | Gây khó điều tra |

**Đã loại trừ:**
- Chất lượng sóng của AP 503: tốt.
- Cáp và cổng switch của AP 503: 0 lỗi.
- Uplink tầng: đang khỏe, không có lỗi mới.
- STP: không có thay đổi topology trong 11 ngày.
- Đường WAN: PPPoE không rớt từ 27/10; ping 8.8.8.8 trung bình 17 ms, mất 0%.
- CPU router: 3%.
- Giới hạn băng thông: không có queue hay rate-limit nào.
- Phiên hotspot ban ngày: không bị đá, và IP của client không đổi.

---

## 2. Phòng 503: chi tiết

### 2.1 AP T5 - 503 bản thân hoạt động tốt

| Chỉ số (giờ làm việc T2–T6, 08–18h) | Giá trị |
|---|---|
| Model / firmware | U6 (UAPA6B3) / 8.0.76 |
| Uptime | 34 ngày, không khởi động lại |
| Kênh 5 GHz / công suất | 36 (20 MHz) / 17 dBm; 2,4 GHz tắt |
| Client trung bình | 11,4 (đỉnh 18) |
| Channel utilization | trung bình 7,4%, đỉnh 13,2% |
| Tỉ lệ phát lại (retry) | 3,0% |
| Tỉ lệ rớt gói (drop) | 0,00% |
| RSSI client hiện tại | −46 đến −65 dBm; satisfaction 96–100% |
| Cổng switch | SWITCH T4 `ether5`, 1 Gbps full duplex, 0 lỗi FCS |
| Uplink T4 → CORE | `sfp4` ↔ CORE `sfp10` (root-port), 0 lỗi FCS trên CORE, không tăng thêm trong lúc đo |

**Nhận xét:** Đường truyền vô tuyến và đường dây có dây của 503 đều sạch. Vấn đề **không** nằm ở chỗ AP 503 yếu hay quá tải.

### 2.2 Vấn đề chính: client 503 roam qua lại liên tục

Lấy từ log STA-TRACKER trên AP 503, SSID NXBST-2026, 7 ngày:

- Có **480 lần** client roam rời AP 503.
- Trong đó **377 lần (79%)** xảy ra khi tín hiệu tới 503 **vẫn mạnh hơn −60 dBm**. Với tín hiệu này, máy lẽ ra không cần chuyển AP.
- **115 lần (30%)** client **quay lại 503 trong vòng 5 phút**, tức là nhảy qua rồi nhảy lại (ping-pong).
- Trong giờ làm việc, trung bình khoảng **7 lần roam rời 503 mỗi giờ**.
- Các AP mà client 503 thường nhảy sang: **HL - T5** (hành lang), **T5 - 506**, **T5 - 504**, **T5 - 505**, **T5-501-2**.

Ví dụ thực tế, một điện thoại (`72:23:6a:ac:57:1d`) ngày 02/12 lúc 16:09–16:11 roam **7 lần trong 2 phút**:

```
16:09:00 HL-T5 → 16:09:12 501-2 → 16:09:23 HL-T5 → 16:10:34 501-2
→ 16:10:43 HL-T5 → 16:10:56 505 → 16:11:00 504
```

**Vì sao ảnh hưởng tới cuộc gọi Zalo:**
- Mỗi lần roam, thiết bị tách khỏi AP cũ và kết hợp lại với AP mới. Kết nối bị gián đoạn từ vài chục tới vài trăm ms.
- Tải web hay xem video không nhận ra khoảng gián đoạn này. Cuộc gọi thoại/video thời gian thực (UDP) thì bị **mất tiếng, đứng hình hoặc "đang kết nối lại"**.
- Nếu roam nhiều lần liên tiếp như ví dụ trên, cuộc gọi có thể bị ngắt hẳn.

**Nguyên nhân gốc (đánh giá):**
- Tất cả AP phòng tầng 5 phát 5 GHz ở **17 dBm**, AP hành lang HL-T5 phát 12 dBm.
- Vì vậy điện thoại trong 503 nghe thấy nhiều AP với cường độ gần bằng nhau. Thuật toán roam của điện thoại (nhất là Android) liên tục đổi qua lại.
- NXBST-2026 đang bật BSS Transition (802.11v). Roaming Assistant đang tắt.
- Ngoài ra, AP 505 và 501-2 dùng **trùng kênh 157**.

**Giới hạn của kết luận:**
- Roam là quyết định của điện thoại, và log không ghi lại cuộc gọi Zalo nào.
- Để khẳng định chắc chắn, cần phòng 503 cung cấp **giờ cụ thể bị rớt cuộc gọi và tên/model máy** để đối chiếu với log roam (xem mục 5).

### 2.3 Vấn đề phụ: buổi sáng chưa có phiên hotspot

- Ví dụ: OPPO-A18 (`FA:3A:BE:41:A9:38`) ở 503 bắt WiFi từ khoảng 08:23 sáng nay, nhưng phiên hotspot chỉ được cấp lúc **08:50:48**. Khoảng 27 phút đó máy có WiFi nhưng **không có Internet**.
- Đây là hành vi đã biết của cơ chế reset phiên lúc 00:59 hằng đêm: máy vẫn kết hợp với AP nhưng phải mở lại portal.
- Người dùng dễ hiểu nhầm là "WiFi chập chờn" vào đầu giờ sáng.
- Ban ngày phiên không bị đá: profile `wmk-guest` có idle-timeout và keepalive-timeout đều là `none`; IP DHCP của client 503 giữ nguyên.

---

## 3. Toàn tòa nhà: những điểm có vấn đề nhiều nhất

### 3.1 Roaming (log FT nhận trên AP 503, phủ toàn tòa)

Trong 7 ngày có **54.343 lần roam** của **687 thiết bị**. Trong số đó, **6.414 lần** là ping-pong (A→B→A trong 2 phút).

AP có nhiều "bão roam" nhất (≥5 lần roam trong 2 phút):

| AP | Số lần | Số thiết bị |
|---|---|---|
| HL - T6 | 391 | 65 |
| T1 - Sảnh | 369 | 121 |
| **HL - T5** | **279** | **88** |
| HL - T4 | 230 | 75 |
| HL - T3 | 223 | 83 |
| HL - T2 | 220 | 64 |
| T2 - 205 | 198 | 68 |
| T8 - 807 | 188 | 23 |
| T2 - 202 | 186 | 77 |
| T3 - 306 | 181 | 24 |
| **T5 - 506** | **176** | **68** |

Cặp AP ping-pong nhiều nhất:
- T3-306 ↔ (BSSID khác của khu T3): 394 lần
- HL-T6 ↔ T6-605: 307 lần
- HL-T2 ↔ T2-203: 205 lần
- T1-Sảnh ↔ T2-202: 154 lần
- HL-T5 ↔ T5-501-2: 110 lần
- HL-T5 ↔ T5-506: 96 lần

**Nhận xét:** AP **hành lang (HL)** có mặt ở hầu hết các điểm nóng. Nhiều tầng có thể đang gặp vấn đề giống phòng 503, chỉ là chưa ai phản ánh.

### 3.2 AP chất lượng kém trong giờ làm việc (T2–T6, 08–18h)

| AP | Client TB | CU TB / đỉnh | Retry | Drop | Ghi chú |
|---|---|---|---|---|---|
| HL - T10 | 11,2 | 6,5 / 11,1 | **27,9%** | 0,19% | Retry rất cao |
| PHÒNG HỌP 702 | 2,5 | 7,7 / 42,1 | **23,1%** | **12,13%** | Rớt gói rất cao |
| T2 - 204 | 4,0 | 10,0 / 37,8 | **22,1%** | 0,04% | |
| HL - T4 | 9,7 | 20,1 / **75,3** | 15,3% | 0,58% | |
| T4 - 407 | 0,9 | 20,0 / 27,8 | 13,3% | 0,08% | |
| Tầng Hầm - Bảo Vệ | 16,6 | 3,1 / 4,3 | 12,4% | 0,06% | |
| T12 - Phòng Thể Thao | 2,2 | 14,6 / 25,2 | 10,4% | **3,31%** | Mất kết nối controller ngày 03/12 lúc 20:25 |
| T1 - Sảnh | 19,1 | 11,3 / 23,8 | 10,2% | 0,04% | Đông client nhất |

Kênh 5 GHz có lúc gần bão hòa (CU đỉnh): T5-502 82%, T6-603 80%, PHÒNG HỌP 906 80%, T2-205 76%, HL-T4 75%.

### 3.3 Hạ tầng có dây và router

| Hạng mục | Trạng thái | Đánh giá |
|---|---|---|
| Router 1 CCR2004 (192.168.0.2) | Uptime 6 tuần, CPU 3%, 138 phiên hotspot, 4.189 kết nối | Tốt |
| Router 1: nguồn | **`psu2-state = fail`** (đã biết từ 23/11, chưa thay) | **Rủi ro**: chỉ còn 1 nguồn |
| WAN `pppoe-out1` | 0 lần rớt kể từ 27/10; ping 8.8.8.8 trung bình 17 ms, mất 0% | Tốt (đo lúc ít tải, chưa đo giờ cao điểm) |
| CORE ↔ T4 sợi chính (CORE sfp10 ↔ T4 sfp4) | 0 FCS trên CORE; T4 có 3.192 FCS tích lũy, không tăng trong lúc đo | Tốt |
| CORE ↔ T4 sợi dự phòng (CORE sfp9 ↔ T4 sfp2) | **4.301.713 FCS** (CORE), 588.614 (T4); rx −7,2 dBm | **Hỏng**. Đang ở alternate nên chưa gây sự cố |
| CORE ↔ T2 (sfp11/sfp12) | 1.406 / 1.647 FCS, không tăng trong lúc đo | Theo dõi |
| STP | Thay đổi topology gần nhất cách đây 11 ngày | Ổn định |

Lưu ý: chú thích trên T4 `sfp-sfpplus2` vẫn ghi "current uplink Core SFP+15". Thực tế cổng này đang là alternate từ 27/11, nên chú thích đã cũ.

### 3.4 Log và giám sát

- **Log DHCP nhiễu:** 5 switch (CORE, T2, T4, T6, T9) liên tục xin IP từ `dhcp-lan` mà không nhận. Mỗi switch khoảng 4 phút một lần, tổng 11.849 cảnh báo trong 7 ngày (IP 192.168.3.199–203). Log này không ảnh hưởng người dùng nhưng làm ngập log, che mất sự kiện thật.
- **Không có log tập trung:**
  - AP gửi syslog về `192.168.1.253:5514` nhưng **thất bại liên tục** (20.825 dòng lỗi trên riêng AP 503). Log chỉ còn khoảng 7 ngày trên từng AP.
  - Router chỉ giữ 1.000 dòng log chung trong RAM, tương đương vài giờ.
  - Lịch sử client-connection trên controller không có dữ liệu.
- **Rogue AP:** ngày 07/12 lúc 18:45, T9-907 phát hiện một AP lạ phát tên **NXBST-2026** trên kênh 40 (tín hiệu yếu).
- **Cấu hình khác ghi nhận trước đây:**
  - Ngày 01/12 đã đặt `no2ghz_oui = false` cho NXBST-2026. Hiện tại giá trị này đang là **`true`**.
  - Nhật ký admin có nhiều thay đổi vào 02/12 10:10 và 05/12 21:46 (giờ VN).
  - Cần xác nhận đây là thay đổi có chủ đích. Ở tầng 5, chỉ AP 507 còn bật 2,4 GHz.
- **WFH / Management-Wifi:**
  - Log kernel có 115 lỗi PMF/FT khi máy roam vào lại.
  - Đây là SSID nội bộ, chỉ ghi nhận, **không đề xuất thay đổi**.

---

## 4. Đề xuất (cần anh/chị duyệt trước khi thực hiện)

Các đề xuất xếp theo mức ưu tiên.

### Ưu tiên 1: Phòng 503 / tầng 5

1. **Thu thập bằng chứng trực tiếp (không đổi cấu hình):**
   - Hẹn một khung giờ trong ngày, người dùng 503 gọi Zalo thử.
   - Tôi theo dõi log AP 503, HL-T5 và 506 theo thời gian thực để khẳng định cuộc gọi rớt đúng lúc roam.
   - Đồng thời xin phòng 503 tên/model máy và giờ bị lỗi.
2. **Giảm chồng lấn sóng tầng 5 (thay đổi RF, cần duyệt):**
   - Hạ công suất 5 GHz của 504, 505, 506, 501-2 từ 17 xuống khoảng 14 dBm. Giữ 503 ở 17 dBm.
   - Đổi kênh để tách 505 và 501-2 khỏi kênh 157.
   - Sao lưu cấu hình radio trước khi đổi. Sau khi đổi, đo lại số lần roam và ping-pong của 503 trong 1–2 ngày.
   - Lưu ý: ngày 01/12 đã nâng 502 lên 17 dBm vì phòng thiếu sóng. Vì vậy hạ công suất từng AP một, mỗi lần đổi đều đo lại.
3. **Máy cố định trong 503** (MAY70, MAY148, MAY150…, là máy bàn dùng WiFi): nếu có cổng mạng, nên dùng dây để không bị ảnh hưởng roam.

### Ưu tiên 2: Toàn tòa

4. Áp dụng cách đánh giá tương tự cho các AP hành lang có bão roam (HL-T6, HL-T5, HL-T4, HL-T3, HL-T2) và T1-Sảnh.
5. Kiểm tra tại chỗ AP **HL-T10, PHÒNG HỌP 702, T2-204** (retry 22–28%, PH702 rớt gói 12%) và **T12 - Phòng Thể Thao** (rớt gói 3,3%, từng mất kết nối).
6. **Vệ sinh hoặc thay SFP và dây nhảy** sợi CORE sfp9 ↔ T4 sfp2 trước khi phải dùng tới sợi dự phòng.
7. **Thay PSU2** cho Router 1.

### Ưu tiên 3: Giám sát

8. Dựng lại bộ thu syslog tại `192.168.1.253:5514`, hoặc trỏ AP và router về nơi khác, để giữ log dài hơn 7 ngày.
9. Tắt DHCP client thừa trên 5 switch (các switch đã có IP tĩnh) để hết nhiễu log `dhcp-lan`.
10. Đo băng thông WAN vào giờ cao điểm (10–11h, 14–16h). Lần kiểm tra này chỉ đo được lúc 09h sáng, khi tải còn thấp (rx 9,6 Mbps).

---

## 4b. Thay đổi đã thực hiện (09/12/2026 09:10–09:14, đã được duyệt)

Phạm vi: chỉ thay đổi radio 5 GHz của AP trên controller. **Không** sửa SSID, router hay switch.

| Nhóm | Trước | Sau | Số AP |
|---|---|---|---|
| AP phòng và phòng họp, tầng 2–10 | 17 dBm (502: medium) | **14 dBm** | 56 |
| AP hành lang HL-T2 … HL-T10 | 12 dBm | **9 dBm** | 9 |
| T5 - 505 (trùng kênh 157 với 501-2) | ch157 | **ch56** | |
| PHÒNG HỌP 702 (192.168.0.23), trùng ch161 với AP "Phòng họp 702" | ch161 | **ch60** | |
| PHÒNG HỌP 806 (trùng ch36 với PH802) | ch36 | **ch64** | |
| PHÒNG HỌP 906 (trùng ch153 với PH902) | ch153 | **ch52** | |

**Lý do hạ cả hành lang 3 dB:**
- Hạ đều 3 dB giữ nguyên chênh lệch giữa sóng phòng và sóng hành lang, đồng thời giảm phần sóng lọt qua tường sang phòng bên cạnh và sang tầng khác.
- Nếu chỉ hạ AP phòng, trong phòng sóng hành lang sẽ mạnh lên tương đối, và máy sẽ nhảy ra hành lang nhiều hơn. Đó chính là lỗi đang gặp ở 503.

**Không thay đổi:**
- T1 (Sảnh, Phòng sách)
- T11: phòng họp T11-1/T11-2, HL-T11, P.Trưng Bày
- T12 - Phòng Thể Thao
- Tầng Hầm, T3-Bãi Xe

**Kiểm tra sau khi đổi:**
- Thử trước trên T5-504: thay đổi được áp dụng nóng (fastapply), client không bị rớt.
- Cả 65 AP đều online, đúng công suất và đúng kênh. Kênh được xác nhận trực tiếp trên AP qua `iwconfig`.
- `br0.20` (VLAN20) còn đủ trên 65/65 AP.
- Client: 174 (trước 173), phiên hotspot: 150. Client sóng yếu (< −72 dBm): 10 (trước 8), 3 trong đó ở T1 là tầng không đổi.

**Lưu ý vận hành:**
- Các kênh 52/56/60/64 là kênh DFS. Nếu AP phát hiện radar, nó sẽ tự chuyển kênh khoảng 30 phút.
- Cần theo dõi xem 4 AP này có tự đổi kênh hay không.

**Sao lưu và hoàn tác:**
- Cấu hình trước khi đổi: `/home/nxb/wifimarketing-backups/unifi-ap-radio-before-20261209.json`
- Kế hoạch đã áp dụng: `/home/nxb/wifimarketing-backups/unifi-radio-plan-20261209.json`
- Hoàn tác: `bash /home/nxb/wifimarketing-backups/rollback-unifi-radio-20261209.sh ["Tên AP" …]`. Nếu không truyền tên AP, script khôi phục toàn bộ AP theo bản sao lưu.

**Việc còn lại:**
- Sau 1–2 ngày làm việc, đo lại số lần roam, ping-pong, retry và drop rồi so với mục 2.2 và 3.
- Đặc biệt cần xem T5-503, HL-T5 và PH702.

---

## 5. Thông tin cần từ phòng 503

- Giờ cụ thể (càng chính xác càng tốt) các lần gọi Zalo bị chập chờn hoặc rớt.
- Tên và model điện thoại hoặc máy tính, và đang dùng WiFi nào (NXBST-2026, WFH hay Management-Wifi).
- Gọi thoại hay gọi video; vị trí ngồi trong phòng (gần cửa hay gần hành lang).

---

## Phụ lục: số liệu gốc

- Thời gian trong log AP và router: AP ghi theo UTC, router theo giờ VN. Báo cáo đã quy đổi về giờ VN.
- Dữ liệu tạm dùng để phân tích (không lưu trong repo): log AP 503, dữ liệu theo giờ của controller (`stat/report/hourly.ap`), log router.
- Client trên AP 503 lúc 08:48:
  - 8 máy NXBST-2026: MAY70, MAY148, MAY150, OPPO-A18, Galaxy-A57-5G và 3 máy MAC ngẫu nhiên
  - 1 iPhone trên Management-Wifi
- Kênh 5 GHz tầng 5 (20 MHz):
  - 501-1: 48
  - 501-2: 157
  - 502: 153
  - 503: 36
  - 504: 161
  - 505: 157
  - 506: 40
  - 507: 44
  - HL-T5: 149 (12 dBm)
