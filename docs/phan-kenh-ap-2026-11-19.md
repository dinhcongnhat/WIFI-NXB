# Phân kênh lại toàn bộ AP — đề xuất 19/11/2026

Phương pháp:
- Lấy dữ liệu từ UniFi lúc 16:00: 75 AP, kênh, độ rộng kênh, công suất, số máy cao điểm hôm nay, mức chiếm dụng kênh.
- Ước lượng nhiễu theo vị trí:
  - AP cùng tầng: nhiễu mạnh.
  - Hai phòng cùng số ở tầng kề nhau (ví dụ 403/503/603): nhiễu vừa.
  - Các AP còn lại ở tầng kề: nhiễu nhẹ.
- Script tính toán: `chanplan.py` (lưu trong thư mục tạm của phiên).

## 1. Hiện trạng

| Hạng mục | Thực tế | Vấn đề |
|---|---|---|
| Kênh 5 GHz | 58/74 radio dồn vào 4 kênh 36/40/44/48. Kênh 40 có 16 AP, kênh 44 có 18 AP. Dải 149–161 chỉ có 13 AP | **36 cặp AP cùng tầng trùng kênh, 11 cặp phòng chồng tầng trùng kênh** |
| Độ rộng kênh | Hầu hết 20 MHz. T3-305 dùng 40 MHz; T12 và Tầng hầm để `auto/40` | Kênh `auto` có thể tự nhảy; T3-305 chiếm 2 kênh giữa tầng đông AP |
| Công suất | AP phòng 12 dBm; **AP hành lang HL 23 dBm**; T5-504 10 dBm; T3-304 8 dBm | Máy trong phòng bám AP hành lang: HL-T10 42 máy, HL-T2…T9 mỗi AP 12–19 máy, trong khi nhiều AP phòng 0–7 máy. Vạch sóng đầy nhưng chậm |
| Tải 5 GHz | Phần lớn AP < 25% thời gian kênh (T3-Bãi Xe 51% do nhiễu ngoài) | Dư dung lượng; vấn đề là **trùng kênh và phân bổ máy**, không phải thiếu băng thông |
| Tải 2.4 GHz | 30–60% dù AP phòng chỉ phát 6 dBm | 2.4 GHz đã chật (3 kênh 1/6/11, mạng ngoài, tốc độ tối thiểu 1 Mbps) |

Kênh hợp lệ ở Việt Nam (mã 704): 36–48, DFS 52–64 và 100–144, 149–161. **Không có kênh 165.**

## 2. Có nên tăng từ 20 lên 40 MHz?

**Không nên cho các AP phòng và hành lang.** Lý do:
1. 40 MHz chiếm 2 kênh. Không dùng DFS thì chỉ còn **4 cặp** (36+40, 44+48, 149+153, 157+161), trong khi mỗi tầng có 7–9 AP. Mỗi tầng sẽ có 2–3 AP trùng kênh, nhiễu nặng hơn hiện tại.
2. Mỗi AP chỉ có 3–13 máy cao điểm (hành lang tới 42), và 5 GHz còn trống hơn 75%. 20 MHz với Wi-Fi 6 2×2 đã cho mỗi máy tới khoảng 287 Mbps, cao hơn nhiều so với phần WAN chia cho mỗi người (WAN đang dùng khoảng 34 Mbps).
3. Với mật độ AP dày, 20 MHz cho nhiều kênh sạch hơn. Điều đó giảm độ trễ và giảm lỗi phát lại, và đây chính là các bất thường UniFi đang báo (`USER_LOW_PHY_RATE`, `USER_HIGH_TCP_LATENCY`).

**Chỉ dùng 40 MHz ở chỗ biệt lập:**
- **Tầng hầm** (39 máy, không có AP khác cùng tầng): cố định 36/40 MHz.
- **PHÒNG HỌP T11-2** (giữ 157/40 MHz).

## 3. Đề xuất phân kênh (phương án A, không dùng DFS)

| Phương án | Cặp cùng tầng trùng kênh | Phòng chồng tầng kề trùng kênh |
|---|---|---|
| Hiện tại | 36 | 11 |
| **A: chỉ kênh thường** (36–48, 149–161) | **5** (đều là AP ít tải: phòng họp ít dùng, 0–7 máy) | **0** |
| B: thêm DFS (52–64, 100–116, 132–140) | 0 | 0 |

**Chọn phương án A.** DFS có rủi ro:
- Khi AP phát hiện radar, nó phải bỏ kênh, máy rớt kết nối và AP không quay lại kênh đó trong 30 phút.
- AP phải im lặng 60 giây mỗi khi khởi động hoặc đổi kênh.
- Một số máy cũ hoặc thiết bị IoT không hỗ trợ DFS.

Nếu sau phương án A vẫn còn chỗ chậm, thử DFS 52–64 cho các AP ít tải ở tầng 3, 5, 8, 9.

Các nguyên tắc của phương án A:
- AP hành lang: mỗi tầng một kênh trong dải 149–161, tầng kề nhau khác kênh (HL-T2 149, HL-T3 157, HL-T4 153, HL-T5 149, HL-T6 161, HL-T7 157, HL-T8 153, HL-T9 149).
- AP hành lang: hạ công suất **23 → 17 dBm** để máy trong phòng chuyển về AP phòng.
- T5-504 (10 dBm) và T3-304 (8 dBm) nâng lên 12 dBm cho đồng đều.
- T3-305 về 20 MHz, 12 dBm.
- T12 và Tầng hầm bỏ `auto`, dùng kênh cố định.
- 2.4 GHz giữ 1/6/11, 20 MHz.

## 4. Điểm cần anh/chị kiểm tra

- **Hai AP cùng tên "Phòng họp 702"**: `70:a7:41:e8:d3:f2` (192.168.2.39) và `70:a7:41:eb:a4:8e` (192.168.0.23). Nếu thật sự cùng một phòng thì một AP thừa; nếu khác phòng thì cần đặt lại tên.
- **2.4 GHz chật (30–60%).** Có thể nâng tốc độ tối thiểu 2.4 GHz của NXBST-2026 và WIFI PHÒNG HỌP từ 1 lên 12 Mbps để bớt chiếm thời gian phát.
  - WFH và Management-Wifi cũng đang ở 1 Mbps nhưng **không được đụng**, nên chỉ đổi cho 2 SSID khách.
  - Thiết bị rất cũ chỉ hỗ trợ 802.11b sẽ không kết nối được 2.4 GHz của 2 SSID này.

## 5. Cách triển khai

- Đổi kênh hoặc công suất là thao tác trên **radio của AP**. Mỗi AP sẽ provision lại, và **mọi máy trên AP đó (kể cả WFH/Management) rớt 5–10 giây** rồi tự kết nối lại. Cấu hình của WFH và Management-Wifi không thay đổi.
- Làm sau 22:00, **theo từng tầng**. Sau mỗi tầng, kiểm tra AP online và có máy kết nối lại rồi mới làm tầng tiếp theo.
- Trước khi làm, sao lưu cấu hình radio hiện tại của cả 75 AP để rollback.
- Ngày hôm sau, so sánh satisfaction, số bất thường `USER_LOW_PHY_RATE` / `HIGH_TCP_LATENCY` và số máy trên AP hành lang với hôm nay.

## 6. Bảng chi tiết (✱ = có thay đổi)

| Tầng | AP | 5 GHz hiện tại | 5 GHz đề xuất | Công suất hiện tại | Công suất đề xuất | Đổi |
|---|---|---|---|---|---|---|
| 0 | Tầng Hầm - Bảo Vệ | auto/40 | 36/40 | high | giữ | ✱ |
| 1 | T1 - Phòng sách | 48/20 | 48/20 | custom 20 dBm | — |  |
| 1 | T1 - Sảnh | 44/20 | 44/20 | high 20 dBm | — |  |
| 2 | HL - T2 | 149/20 | 149/20 | custom 23 dBm | custom 17 dBm | ✱ |
| 2 | T2 - 202 | 36/20 | 36/20 | custom 12 dBm | — |  |
| 2 | T2 - 203 | 44/20 | 161/20 | custom 12 dBm | — | ✱ |
| 2 | T2 - 204 | 36/20 | 40/20 | custom 12 dBm | — | ✱ |
| 2 | T2 - 205 | 40/20 | 153/20 | custom 12 dBm | — | ✱ |
| 3 | HL - T3 | 157/20 | 157/20 | custom 23 dBm | custom 17 dBm | ✱ |
| 3 | T3 - 302 | 44/20 | 149/20 | custom 12 dBm | — | ✱ |
| 3 | T3 - 303 | 44/20 | 44/20 | custom 12 dBm | — |  |
| 3 | T3 - 304 | 44/20 | 161/20 | custom 8 dBm | custom 12 dBm | ✱ |
| 3 | T3 - 305 | 40/40 | 40/20 | high 12 dBm | custom 12 dBm | ✱ |
| 3 | T3 - 306 | 44/20 | 48/20 | custom 12 dBm | — | ✱ |
| 3 | T3 - 308 | 36/20 | 153/20 | custom 12 dBm | — | ✱ |
| 3 | T3-301 | 40/20 | 44/20 | custom 12 dBm | — | ✱ |
| 3 | T3-Bãi Xe | 48/20 | 36/20 | custom 12 dBm | — | ✱ |
| 4 | HL - T4 | 153/20 | 153/20 | custom 23 dBm | custom 17 dBm | ✱ |
| 4 | T4 - 401 | 48/20 | 161/20 | custom 12 dBm | — | ✱ |
| 4 | T4 - 402 | 44/20 | 48/20 | custom 12 dBm | — | ✱ |
| 4 | T4 - 403 | 36/20 | 149/20 | custom 12 dBm | — | ✱ |
| 4 | T4 - 404 | 48/20 | 40/20 | custom 12 dBm | — | ✱ |
| 4 | T4 - 405(Phòng họp) | 44/20 | 44/20 | custom 12 dBm | — |  |
| 4 | T4 - 407 | 40/20 | 36/20 | custom 12 dBm | — | ✱ |
| 5 | HL - T5 | 149/20 | 149/20 | custom 23 dBm | custom 17 dBm | ✱ |
| 5 | T5 - 501-1 | 40/20 | 48/20 | custom 12 dBm | — | ✱ |
| 5 | T5 - 502 | 40/20 | 153/20 | custom 12 dBm | — | ✱ |
| 5 | T5 - 503 | 36/20 | 36/20 | custom 12 dBm | — |  |
| 5 | T5 - 504 | 40/20 | 161/20 | custom 12 dBm | — | ✱ |
| 5 | T5 - 505 | 44/20 | 157/20 | custom 12 dBm | — | ✱ |
| 5 | T5 - 506 | 36/20 | 40/20 | custom 12 dBm | — | ✱ |
| 5 | T5 - 507 | 40/20 | 44/20 | custom 12 dBm | — | ✱ |
| 5 | T5-501-2 | 36/20 | 157/20 | custom 12 dBm | — | ✱ |
| 6 | HL - T6 | 161/20 | 161/20 | custom 23 dBm | custom 17 dBm | ✱ |
| 6 | PHÒNG HỌP 602 | 44/20 | 157/20 | custom 12 dBm | — | ✱ |
| 6 | PHÒNG HỌP 606 | 40/20 | 149/20 | custom 12 dBm | — | ✱ |
| 6 | T6 - 601 | 44/20 | 44/20 | custom 12 dBm | — |  |
| 6 | T6 - 603 | 40/20 | 153/20 | custom 12 dBm | — | ✱ |
| 6 | T6 - 605 | 36/20 | 48/20 | custom 12 dBm | — | ✱ |
| 6 | T6 - 607 | 149/20 | 40/20 | custom 16 dBm | — | ✱ |
| 7 | HL - T7 | 157/20 | 157/20 | custom 23 dBm | custom 17 dBm | ✱ |
| 7 | PHÒNG HỌP 702 | 44/20 | 161/20 | custom 12 dBm | — | ✱ |
| 7 | PHÒNG HỌP 706 | 44/20 | 153/20 | custom 12 dBm | — | ✱ |
| 7 | T7 - 701 | 36/20 | 48/20 | custom 12 dBm | — | ✱ |
| 7 | T7 - 703 | 40/20 | 44/20 | custom 12 dBm | — | ✱ |
| 7 | T7 - 704 | 48/20 | 40/20 | custom 12 dBm | — | ✱ |
| 7 | T7 - 705 | 36/20 | 149/20 | custom 12 dBm | — | ✱ |
| 7 | T7 - 707 | 36/20 | 36/20 | custom 12 dBm | — |  |
| 8 | HL- T8 | 153/20 | 153/20 | custom 23 dBm | custom 17 dBm | ✱ |
| 8 | PHÒNG  HỌP 802 | 40/20 | 36/20 | custom 12 dBm | — | ✱ |
| 8 | PHÒNG HỌP 806 | 40/20 | 36/20 | custom 12 dBm | — | ✱ |
| 8 | T8 - 801 | 44/20 | 40/20 | custom 12 dBm | — | ✱ |
| 8 | T8 - 803 | 40/20 | 48/20 | custom 12 dBm | — | ✱ |
| 8 | T8 - 804 | 48/20 | 149/20 | custom 12 dBm | — | ✱ |
| 8 | T8 - 805 | 44/20 | 157/20 | custom 12 dBm | — | ✱ |
| 8 | T8 - 807 | 48/20 | 44/20 | custom 12 dBm | — | ✱ |
| 8 | T8 - 808 | 157/20 | 161/20 | custom 12 dBm | — | ✱ |
| 9 | HL - T9 | 149/20 | 149/20 | custom 23 dBm | custom 17 dBm | ✱ |
| 9 | PHÒNG HỌP 902 | 44/20 | 153/20 | custom 12 dBm | — | ✱ |
| 9 | PHÒNG HỌP 906 | 44/20 | 153/20 | custom 12 dBm | — | ✱ |
| 9 | T9 - 901 | 36/20 | 36/20 | custom 12 dBm | — |  |
| 9 | T9 - 903 | 161/20 | 161/20 | custom 12 dBm | — |  |
| 9 | T9 - 904 | 36/20 | 157/20 | custom 12 dBm | — | ✱ |
| 9 | T9 - 905 | 40/20 | 44/20 | custom 12 dBm | — | ✱ |
| 9 | T9 - 907 | 36/20 | 40/20 | custom 12 dBm | — | ✱ |
| 9 | T9 - 908 | 40/20 | 48/20 | custom 12 dBm | — | ✱ |
| 10 | HL - T10 | 44/20 | 44/20 | custom 22 dBm | custom 17 dBm | ✱ |
| 10 | T10 - 1003 | 48/20 | 40/20 | custom 12 dBm | — | ✱ |
| 11 | HL - T11 | 48/20 | 48/20 | custom 18 dBm | custom 17 dBm | ✱ |
| 11 | PHÒNG HỌP T11 - 1 | 149/20 | tắt (giữ nguyên) | disabled 12 dBm | — | ✱ |
| 11 | PHÒNG HỌP T11 - 2 | 157/40 | 157/40 | medium 14 dBm | — |  |
| 11 | T11-P.TrưngBày | 40/20 | 36/20 | low | — | ✱ |
| 12 | T12 - Phòng Thể Thao | auto/40 | 40/20 | auto | custom 12 dBm | ✱ |
| 99 | Phòng họp 702 | 48/20 | 161/20 | custom 12 dBm | — | ✱ |

---

## 7. ĐÃ TRIỂN KHAI (19/11 22:08–22:47)

**Sao lưu:** cấu hình radio và IP của 75 AP trước khi đổi nằm ở `/home/nxb/wifimarketing-backups/unifi-ap-radio-ip-before-20261119.json`. Rollback một AP bằng cách PUT lại `radio_table` / `config_network` cũ qua `rest/device/<_id>`.

**Kênh và công suất:**
- 62 AP đổi theo bảng trên. Làm từng tầng (T12 thử trước, rồi T0, T2–T11); mỗi tầng xác nhận kênh **thực tế** (vap_table/radio_table_stats) trước khi sang tầng sau.
- 3 AP đã nhận cấu hình nhưng radio không đổi kênh (T5-507, T4-404, T7-704) được khởi động lại; lúc đó cả 3 không có máy nào.
- T11-2 (phòng họp, 157/40) và T11-1 (tắt radio) giữ nguyên.

**Kết quả (cấu hình thật):**
- Cặp AP cùng tầng trùng kênh: **36 → 5**; phòng chồng tầng trùng kênh: **11 → 0**.
- 10 AP hành lang phát 17 dBm (trước 18–23 dBm).

**IP static** (UniFi `config_network`, mask /22, gateway và DNS 192.168.0.1; không sửa DHCP LAN):

| AP | IP cũ (DHCP động) | IP static mới |
|---|---|---|
| T12 - Phòng Thể Thao | 192.168.2.15 | 192.168.0.85 |
| Phòng họp 702 (`70:a7:41:e8:d3:f2`) | 192.168.2.39 | 192.168.0.86 |
| Tầng Hầm - Bảo Vệ | 192.168.3.155 | 192.168.0.88 |
| T9 - 903 | 192.168.1.126 | 192.168.0.64 |
| T7 - 704 | 192.168.1.168 | 192.168.0.65 |

Các IP mới được chọn khi ARP ở trạng thái `failed`, không có lease, không AP nào dùng và không trả lời ping.

**Không đổi:**
- Cấu hình SSID: NXBST-2026 giữ 802.11v bật, Roaming Assistant −75 dBm.
- WFH và Management-Wifi giống hệt trước khi đổi.
- 2.4 GHz.
- AC LR (vẫn chưa adopt).

**Phiên làm việc NXBCTQGST:** bật, Reset **1 lần/ngày (00:59)**. Anh/chị đã lưu qua giao diện lúc 16:35.

**Kiểm tra sau triển khai:**
- 74/74 AP online (AC LR chưa adopt, có từ trước).
- Mọi AP trong nhóm NXBST đều phát NXBST.
- Máy NXBST đều có IP VLAN 20.
- Hotspot `healthy`, 149 phiên.

Ngày 20/11 cần so sánh satisfaction, `USER_LOW_PHY_RATE`, `HIGH_TCP_LATENCY`, `AP_LONG_MAX_ASSOCIATION_TIME` và số máy trên AP hành lang với ngày 19/11.
