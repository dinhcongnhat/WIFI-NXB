# Kế hoạch ổn định WiFi Marketing và luồng phiên họp — 16/11/2026

Phạm vi: SSID `NXBST-2026`, `WIFI PHÒNG HỌP` (AP `PHÒNG HỌP T11 - 1` 192.168.0.27, `PHÒNG HỌP T11 - 2` 192.168.0.28), router CCR2004 192.168.0.2, UniFi Network 10.6.109 (192.168.1.253:8443), backend/frontend Next.js trên cùng host 192.168.1.253.

Khảo sát chỉ đọc lúc 15:00–15:40, ngoài giờ họp. Không thay đổi cấu hình nào.

---

## 0. Kết luận ngắn

Router và đường truyền **không phải** nút thắt (CPU 0%, conntrack ~1.000 / 1.048.576, WAN ~6 Mbps lúc khảo sát). Nút thắt nằm ở **code cấp quyền và CAPPORT**: mỗi request kiểm tra một máy lại SSH vào AP chạy `mca-dump` (~3 giây). Mỗi AP chỉ cho 2 lượt đọc đồng thời. Vì vậy cả hệ thống chỉ xử lý được khoảng 1,3 lượt kiểm tra mỗi giây cho hai AP phòng họp. Hàng đợi này còn bị các "lượt ma" (máy đã rời đi) chiếm chỗ suốt 4 giờ.

Popup không hiện chủ yếu do `/api/captive` chậm và lỗi: p95 ≈ 10 giây, 11% trả 503. iOS/Android hỏi API này ngay khi kết nối. Nếu API chậm hoặc lỗi, máy có thể không bật popup.

---

## 1. Bằng chứng thu được

### 1.1 MikroTik CCR2004 (RouterOS 7.24.5)

| Hạng mục | Hiện trạng | Đánh giá |
|---|---|---|
| CPU / RAM | 0% / 3,6 GB trống | Dư năng lực |
| Conntrack | ~1.033 entry, FastTrack đang chạy | Tốt |
| DHCP `pool-lan` | 919 địa chỉ, dùng 312; lease 8h; option 114 CAPPORT `https://wifi.nxbctqg.net/api/captive` | Đủ |
| DNS | `max-concurrent-queries=100`, `max-concurrent-tcp-sessions=20`, upstream 1.1.1.1/8.8.8.8 | **Có thể nghẽn** khi hàng chục máy cùng kết nối |
| Queue | Không có queue nào (không QoS/fair-share trên WAN) | Một máy tải nặng có thể làm chậm cả phòng họp |
| NAT/walled garden | dst-nat và UniFi `allowed_subnet_3` **ghim cứng IP PPPoE 103.238.68.47** | Nếu ISP đổi IP, máy dùng DNS ngoài/Private DNS sẽ hỏng portal |
| Địa chỉ | `192.168.1.1/22` "TEMP… remove after AP migration" còn trên bridge | Cần dọn |
| Log DHCP | 5 switch (CORE, T2, T4, T6, T9) liên tục xin DHCP "without success" | Nhiễu log, switch đang bật dhcp-client thừa |
| Phần cứng | `psu2-state: fail`; firmware RouterBOOT 7.22.3 < 7.24.5 | Rủi ro vận hành |
| Mạng L2 | Một bridge phẳng /22 cho tất cả: AP, switch, server, khách, nhân viên | Broadcast/multicast của ~400 thiết bị đi tới mọi AP |

### 1.2 UniFi Controller (10.6.109, 75 AP)

| Hạng mục | Hiện trạng | Đánh giá |
|---|---|---|
| `NXBST-2026` | open, guest, 2,4 + 5 GHz, **min rate 2,4 GHz = 1 Mbps**, min rate 5 GHz tắt, `l2_isolation=false`, `proxy_arp=false`, `bc_filter=false`, `mcastenhance=false` | Tốn airtime cho beacon/broadcast tốc độ thấp; khách thấy nhau trên L2 |
| `WIFI PHÒNG HỌP` | open, 5 GHz, l2 isolation, min rate 6 Mbps; **được worker bật/tắt và đổi `ap_group_ids` lúc vào/ra họp** | Mỗi lần đổi WLAN, AP reprovision và ngắt toàn bộ client → kết nối lại ồ ạt |
| Kênh 5 GHz toàn fleet | 60/74 radio dùng 36/40/44/48 (UNII-1), 72 radio HT20; chỉ 12 radio dùng 149–161 | Đồng kênh dày đặc giữa các tầng |
| T11-1 / T11-2 | 5 GHz ch36 / ch44, HT20, 12 dBm; min RSSI tắt | Hợp lý. Lần họp sáng: **T11-2 gánh 62 máy, T11-1 chỉ 18–20** → lệch tải |
| `T11-P.TrưngBày` | Công suất `high` (21 dBm 5 GHz, 17 dBm 2,4 GHz), trong khi AP khác 12/6 dBm | Dễ hút client trong phòng họp, gây nhiễu đồng kênh |
| Tự cập nhật firmware AP | `mgmt.auto_upgrade=true` lúc 03:00 | **Nguy hiểm**: code đọc trực tiếp `hostapd_cli`/`mca-dump`. Lỗi 97% sáng 16/11 chính là do định dạng SSID của hostapd |
| Guest portal | custom IP 192.168.1.253, hết hạn 480 phút, `portal_use_hostname=false` | Ổn, xem lại khi xử lý hostname |
| Image controller | `linuxserver/unifi-network-application:latest` | Tag `latest` có thể tự nhảy phiên bản khi pull lại |

### 1.3 Host 192.168.1.253 và ứng dụng

- 4 vCPU / 23 GB. Trên cùng host có backend, frontend, Postgres, Redis, UniFi + Mongo, Zabbix và **toàn bộ Greenbone/OpenVAS**.
- Backend dùng ~70% một core **ngay cả buổi tối khi gần như không có khách**. Tất cả worker nền (attendance 3s, meeting-wifi 5s, grant 1s, roaming 2s, prewarm 2s, exempt 3s, hotspot 15s, monitor 30s) chạy chung event loop với API phục vụ điện thoại (`src/instrumentation.ts`).

**Log backend 10 giờ gần nhất:**

| Chỉ số | Giá trị |
|---|---|
| Lượt worker xử lý grant | 3.844 |
| Kết quả `ASSOCIATION_PENDING` (máy không còn trên AP) | **3.778** |
| Kết quả `ready` | 66 |
| `apSnapshot1Ms` (SSH + `mca-dump` + `ipset` + `hostapd_cli`) | p50 **2.991 ms**, p95 3.305 ms |
| `queuedMs` của lượt retry | tới ~1.690.000 ms (28 phút) |

**Bảng `portal_grant_attempts` (24h):**

- TTL trung bình của một lượt là **240 phút**. `expiresAt = min(campaign end, now + sessionMinutes)` tại [src/app/api/connect/route.ts:113](src/app/api/connect/route.ts#L113).
- Số retry lớn nhất của một lượt là 953.
- Thời gian accepted→ready: p50 5,5s, p90 **187s**, p95 **743s**.

**Access log Caddy (09:34–15:33):**

| Endpoint | Số request | Kết quả | Độ trễ |
|---|---|---|---|
| `/api/captive` | 1.110 | 503 = 124 (11%), 499 (client bỏ) = 42 | p50 0,67s, p95 **9,99s**, p99 11,9s |
| `/api/portal` | — | — | p50 1,0s, p95 3,8s |
| `/portal` | — | — | p95 15 ms |
| `/api/connect` | — | — | p95 0,5s |
| `/api/connect/status` | — | — | p95 0,12s |

Phần HTML và static không chậm. Chậm nằm ở các API phải lấy bằng chứng từ AP/controller.

---

## 2. Phân tích gốc rễ

### RC1 — Mỗi request đều SSH vào AP, không gộp, không cache (nguyên nhân chính của nghẽn phiên họp)

Các đường đều gọi `readUnifiPortalAssociation` / `readManagedApSnapshot` ([src/lib/network/ap-ssh.ts:80](src/lib/network/ap-ssh.ts#L80)):

- `/api/captive` ([src/lib/network/capport.ts](src/lib/network/capport.ts))
- `/api/portal`, `inspectUnifiPortal` ([src/lib/network/campaign-hotspot.ts](src/lib/network/campaign-hotspot.ts))
- submit điểm danh ([src/app/api/attendance/portal/submit/route.ts:41](src/app/api/attendance/portal/submit/route.ts#L41))
- worker grant (`apSnapshot1` + `apSnapshot2`)
- roaming observer, prewarm

Mỗi lần đọc chạy `mca-dump` toàn AP, mất ~3 giây. Bộ điều phối [src/lib/network/ap-work-scheduler.ts](src/lib/network/ap-work-scheduler.ts) và bản Redis [src/lib/network/ap-distributed-admission.ts](src/lib/network/ap-distributed-admission.ts) cho **tối đa 2 lượt đọc / AP, 12 toàn hệ thống**.

Ước lượng một máy trong phiên họp cần khoảng 5 lượt đọc AP: mở portal, ≥1–2 lần CAPPORT, submit, grant, confirm. Phép tính: 60 máy × 5 lượt × 3 s ÷ (2 AP × 2 slot) ≈ **225 giây chỉ để lấy bằng chứng**. Con số này chưa tính lượt ma và worker nền. Nó khớp với p90 187s đo được.

`mca-dump` chạy liên tục còn ăn CPU của chính AP đang phục vụ ~60 client. Đây là ứng viên cho triệu chứng "mạng chậm trong phòng họp", cần xác nhận bằng đo CPU AP (xem mục 6).

### RC2 — Lượt ma chiếm hàng đợi worker

Máy đã rời đi vẫn được retry tới 4 giờ: backoff tối đa 15s, mỗi lượt tốn ~3s SSH. Worker lấy `take:8` theo `retryAt` rồi `Promise.allSettled` **chờ cả batch** ([src/lib/network/portal-grant-worker.ts](src/lib/network/portal-grant-worker.ts)). Một lượt chậm làm cả 7 lượt khác phải chờ. Không có ưu tiên cho lượt mới so với lượt retry.

### RC3 — CAPPORT API nặng và có thể kéo dài 10 giây

Mỗi GET `/api/captive` làm các việc sau:

- Đọc `stat/sta`, `stat/device` (**1,9 MB JSON**), `get/setting`, `wlanconf`
- Đọc **toàn bộ bảng DHCP lease** qua REST MikroTik
- Có thể thêm `stat/guest` và SSH vào AP
- Khi máy mới đến, retry tới 10 giây

Hệ điều hành chờ API này để quyết định bật popup. Chậm hoặc 503 dẫn tới popup không hiện, hiện "Không có Internet", hoặc hiện muộn. Option 114 còn được phát cho cả máy WFH/Management-Wifi (cùng DHCP phẳng), làm tăng tải vô ích.

### RC4 — Đổi WLAN lúc họp gây "bão kết nối lại"

Worker meeting-wifi bật `WIFI PHÒNG HỌP` và đổi `ap_group_ids` / tắt `NXBST-2026` trên AP phòng họp khi phiên bắt đầu ([src/lib/attendance/meeting-wifi-unifi.ts](src/lib/attendance/meeting-wifi-unifi.ts)). Mỗi lần provision, AP khởi động lại hostapd và rớt mọi station. Nếu điều này xảy ra khi người đã ngồi trong phòng, toàn bộ phòng cùng kết nối lại một lúc, đúng kịch bản RC1 tệ nhất.

### RC5 — RF và cấu hình WLAN chưa tối ưu cho mật độ cao

- Basic rate 1 Mbps (2,4 GHz)
- Không lọc broadcast / không proxy ARP trên mạng phẳng /22
- Lệch tải T11-2 so với T11-1
- `T11-P.TrưngBày` phát công suất cao
- Đồng kênh UNII-1 dày

### RC6 — Rủi ro vận hành (lỗ hổng giữa code và hệ thống)

- Firmware AP tự nâng cấp trong khi code phụ thuộc định dạng đầu ra nội bộ của AP.
- Image backend production từng được **vá trực tiếp compiled chunk** trong container (biên bản 16/11). Image đang chạy không chắc tái tạo được từ git.
- Worker và API chung một process. OpenVAS chạy cùng host với portal và controller.
- IP public ghim cứng ở 2 nơi (dst-nat MikroTik, walled garden UniFi).
- Biến `PORTAL_DURABLE_CONNECT_CANARY_MACS` chỉ có 1 MAC, nhưng countdown POST vẫn đi đường durable. Cấu hình dễ hiểu sai.

---

## 3. Kế hoạch xử lý

Thứ tự ưu tiên: **P0 code** (giảm tải AP và hàng đợi), sau đó **P1 cấu hình mạng** (cửa sổ bảo trì), cuối cùng **P2 kiến trúc**. Mọi thay đổi code phải giữ nguyên các điều kiện bảo mật hiện có: MAC/BSSID/interface, association, forwarding, chữ ký consent, DHCP binding, bắt buộc điểm danh. Chỉ thay **cách lấy** bằng chứng, không nới **điều kiện** chấp nhận.

### P0 — Code: xử lý nghẽn phiên họp (trước buổi họp kế tiếp)

**P0.1 Bộ đệm và gộp snapshot AP (single-flight + micro-cache)** — tác động lớn nhất

- Thêm lớp `ApSnapshotHub` trong `src/lib/network/`. Mỗi AP có **tối đa 1 `mca-dump` + 1 `ipset list guest_authorized_mac` đang chạy**. Mọi request cùng AP trong cửa sổ ~1,5s dùng chung kết quả.
- Bằng chứng riêng từng máy (`hostapd_cli sta <mac>`, `hostapd_cli status`) vẫn chạy **riêng và tươi** cho máy đó. Lệnh này nhẹ (vài chục ms), có thể gộp nhiều MAC vào một phiên SSH.
- Phạm vi dùng chung: chỉ trong backend, khóa theo `connectionId:site:apMac`, kèm `observedAt` để nơi dùng tự quyết định độ tươi (grant cần ≤ 2s, CAPPORT negative có thể ≤ 5s).
- Đổi `ap-work-scheduler`: lượt "đọc snapshot" không còn chiếm slot theo từng request, chỉ chiếm một slot theo từng lần refresh.
- Kỳ vọng: số `mca-dump` giảm từ O(số máy × số lần) xuống **≤ 1 lần/1,5s mỗi AP**. Đường bằng chứng 225s ước tính giảm xuống vài giây.
- Test: unit test cho single-flight (N lời gọi đồng thời → 1 lệnh SSH), stale/expiry, lỗi lan truyền đúng cho mọi waiter; test cũ của `ap-ssh` phải pass nguyên.

**P0.2 Dọn lượt ma trong worker grant**

- Tách TTL: `expiresAt` của **lượt kết nối** đặt ≈ 3–5 phút. Hạn phiên Internet giữ nguyên ở ledger/session. Sửa tại `acceptPortalGrant` (gọi từ [src/app/api/connect/route.ts:113](src/app/api/connect/route.ts#L113)).
- Khi `ASSOCIATION_PENDING` lặp ≥ N lần (ví dụ 6 lần ≈ 1 phút) mà AP **không** thấy MAC: chuyển sang `dormant`. Không SSH nữa.
- Chỉ đánh thức lượt `dormant` khi (a) người dùng bấm Kết nối lại, hoặc (b) observer/snapshot hub thấy MAC associate lại (đã có association hints).
- Script dọn một lần cho các bản ghi đang retry quá 10 phút. Đánh dấu `expired`, không xóa, giữ audit.

**P0.3 Worker grant chạy liên tục, công bằng**

- Thay `take:8` + `allSettled` bằng pool liên tục: luôn giữ K tác vụ chạy. Tác vụ nào xong thì lấy tiếp (claim CAS như hiện tại).
- Thứ tự lấy việc: `retries=0` (click mới) trước, retry sau. Round-robin theo `apMac` để AP này không chặn AP kia.
- Giới hạn K theo AP (ví dụ 4 lượt grant đồng thời / AP) thay cho giới hạn toàn batch.
- Kiểm tra chỉ mục `@@index([state, retryAt])` vẫn phù hợp với truy vấn mới. Cân nhắc thêm `retries` nếu dùng để sắp xếp.

**P0.4 CAPPORT nhanh và rẻ**

- Mục tiêu: trả lời **< 1 giây**, kể cả lúc 60 máy cùng vào.
- Cache dùng chung, single-flight, TTL ngắn cho `stat/device`, `wlanconf`, `get/setting`, ownership, danh sách campaign (5–10s), và `stat/sta` (2s). Áp dụng cho capport, portal, roaming worker. Hiện mỗi request tải lại 1,9 MB `stat/device`.
- DHCP: thay đọc toàn bảng lease bằng truy vấn lọc theo địa chỉ (REST `?address=`/`active-address=`), hoặc cache bảng lease 2–3s dùng chung.
- Đường phủ định ("còn captive"): nếu máy chưa có session active, chưa điểm danh hoặc chưa có grant, trả `captive:true` ngay từ DB/cache, **không cần SSH AP**. Logic đã có một phần, cần đi trước mọi đọc nặng.
- Đường khẳng định (`captive:false`): dùng snapshot hub (P0.1) thay SSH riêng.
- Máy thuộc WLAN không có portal (WFH, Management-Wifi), nhận diện từ cache `stat/sta`: trả `captive:false` ngay. Đúng RFC, giảm tải. Cần thống nhất với yêu cầu bảo mật hiện tại trước khi làm.
- Bỏ vòng retry 10 giây trong `handleCapportRequest`. Trả nhanh `captive:true` kèm `user-portal-url` khi chưa đủ bằng chứng. Với OS, "captive + URL" luôn an toàn hơn 503.

**P0.5 Ưu tiên luồng tương tác trong giờ họp**

- Khi có phiên họp ACTIVE: roaming observer và prewarm **bỏ qua hai AP phòng họp**, hoặc chỉ đọc qua snapshot hub. Giữ slot cho người đang bấm Kết nối.
- Submit điểm danh ([submit/route.ts:41](src/app/api/attendance/portal/submit/route.ts#L41)) gọi `inspectUnifiPortal` (đọc AP). Dùng snapshot hub để không thành một lượt SSH riêng.

**P0.6 Đo lường để nghiệm thu**

- Bổ sung timing có cấu trúc: `apWaitMs` (chờ slot), `apExecMs`, `capportMs`, `attemptAgeAtReady`, số `dormant`/`pending` theo AP.
- Đẩy vào Zabbix hoặc trang monitor hiện có: `portal-grant:status` trong Redis đã có `pending` / `pendingOldestAgeMs`, cần thêm cảnh báo.
- Công cụ tải giả lập (vitest/autocannon với AP/controller giả) mô phỏng 60–100 máy vào trong 2 phút. Chạy trước mỗi lần phát hành.

### P1 — Cấu hình mạng (cửa sổ bảo trì, ngoài giờ họp, có rollback)

**MikroTik (làm trước)**

1. Backup: `/export file=pre-tuning-YYYYMMDD` và `/system backup save`.
2. DNS: `max-concurrent-queries=1000`, `max-concurrent-tcp-sessions=100`. Theo dõi `cache-used` và độ trễ phân giải lúc họp.
3. Bỏ ghim IP PPPoE:
   - dst-nat dùng `in-interface=pppoe-out1` hoặc `dst-address-type=local` + `dst-address-list` cập nhật theo IP PPPoE.
   - Ở UniFi, thay `allowed_subnet_3=103.238.68.47/32` bằng tên miền hoặc cơ chế cập nhật khi IP đổi.
4. QoS WAN: đo băng thông thực tế của gói ISP, rồi áp CAKE/fq_codel với fair-share theo IP. Dùng queue tree gắn interface để tương thích FastTrack (queue gắn `global` hoặc simple queue sẽ bị FastTrack bỏ qua). Thử nghiệm trước ngoài giờ.
5. Dọn dẹp:
   - Gỡ `192.168.1.1/22` TEMP sau khi xác nhận không AP/thiết bị nào còn dùng gateway này (kiểm tra ARP và cấu hình AP trước khi gỡ).
   - Tắt dhcp-client thừa trên 5 switch.
   - Nâng RouterBOOT 7.22.3 → 7.24.5 (cần reboot, ngoài giờ).
   - Xử lý PSU2 báo `fail`.
6. Rà soát rule `input default deny` (4,5 triệu gói): bật log tạm thời trong 5 phút để chắc không chặn nhầm luồng hợp lệ.

**UniFi Controller**

1. Tắt `auto_upgrade` firmware AP. Ghim tag image controller (không dùng `latest`). Nâng firmware theo quy trình: lab trên 1 AP, chạy test hostapd/mca-dump parser, rồi mới đến fleet.
2. `WIFI PHÒNG HỌP`: **không bật/tắt/đổi AP group lúc bắt đầu họp**. Lựa chọn:
   - (a) Phát cố định trên T11-1/T11-2 và chỉ đổi chính sách ở tầng ứng dụng. Ưu tiên phương án này.
   - (b) Nếu bắt buộc chuyển, thực hiện ≥ 15 phút trước giờ họp, khi phòng còn trống.
   - Cần sửa logic `meeting-wifi-worker` tương ứng và cập nhật biên bản.
3. Data rate tối thiểu:
   - `WIFI PHÒNG HỌP`: 5 GHz 12 Mbps (hoặc 24 Mbps nếu đo RSSI trong phòng ≥ -65 dBm).
   - `NXBST-2026`: 2,4 GHz tối thiểu 12 Mbps (bỏ 1/2/5,5/11 Mbps), 5 GHz 12 Mbps.
   - Làm từng bước, kiểm tra máy cũ.
4. Giảm broadcast trên guest:
   - `NXBST-2026`: bật `l2_isolation` (cũng là vá bảo mật khách-khách), `proxy_arp`, broadcast filter.
   - `WIFI PHÒNG HỌP`: bật `proxy_arp`.
   - Kiểm tra lại flow portal sau khi bật.
5. Cân tải hai AP họp:
   - Đặt giới hạn client mỗi radio (ví dụ 45) hoặc load balance.
   - Chỉnh công suất T11-1/T11-2 theo khảo sát thực tế trong phòng để chia đều.
   - Đưa `T11-P.TrưngBày` về công suất custom như các AP khác (đang `high`).
6. Kênh: cân nhắc dùng thêm 149–165 (và DFS 52–64 nếu được phép và an toàn) cho tầng 10–12, để T11-1/T11-2 không đồng kênh với AP lân cận. Sau đó mới xét 40 MHz cho hai AP họp.
7. `NXBST-2026` bật 802.11r? Giữ nguyên. Roaming hiện đã ổn; không đụng các tham số roaming đã tune.

### P2 — Kiến trúc (sau khi P0/P1 ổn định)

1. Tách worker nền khỏi process API: container `wifi-marketing-worker` dùng cùng image, `APP_SERVER_MODE=worker`. Backend chỉ phục vụ HTTP. Đã có Redis distributed admission (`UNIFI_AP_SSH_DISTRIBUTED_LIMITS=true`) nên giới hạn AP vẫn đúng giữa các process.
2. Chuyển Greenbone/OpenVAS sang máy khác, hoặc chỉ chạy ngoài giờ hành chính.
3. Tách VLAN: Guest (NXBST-2026, phòng họp), Staff (WFH/Management), Management AP/switch. Mỗi VLAN có DHCP riêng. Option 114 chỉ phát cho VLAN guest. Đây là thay đổi lớn: lập kế hoạch riêng, thử trên 1 tầng.
4. Quy trình phát hành tái lập được: commit toàn bộ, build image từ git có tag, cấm vá chunk trực tiếp trong container production (trừ sự cố khẩn, và phải đồng bộ ngược ngay).
5. Làm rõ cờ `PORTAL_DURABLE_CONNECT_*`: một nguồn sự thật, ghi vào tài liệu vận hành.

---

## 4. Luồng phiên họp sau tối ưu

```
Trước giờ họp ≥15'  : WLAN phòng họp đã phát ổn định, snapshot hub bắt đầu theo dõi 2 AP
Máy vào phòng       : associate → DHCP → OS gọi /api/captive
                      → trả captive:true + URL < 300 ms (từ DB/cache, không SSH)
Mở portal / submit  : đọc controller/AP qua cache + hub (≤ 1 mca-dump / 1,5 s / AP)
                      → hostapd_cli sta <mac> riêng cho máy này
Bấm Kết nối         : attempt mới được ưu tiên → authorize-guest → confirm qua hub
                      → ready (mục tiêu p95 < 15 s)
Máy rời phòng       : sau ~1 phút pending → dormant, không còn tốn SSH
```

---

## 5. Chỉ tiêu nghiệm thu

| Chỉ số | Hiện tại | Mục tiêu |
|---|---|---|
| `/api/captive` p95 | 9,99 s | < 1 s |
| `/api/captive` 503 | 11% | < 0,5% |
| Click Kết nối → ready, p50 / p95 | 5,5 s / 743 s | < 5 s / < 15 s (60 máy vào trong 2 phút) |
| Lượt pending > 2 phút | có, tới 28 phút | 0 |
| Retry `ASSOCIATION_PENDING` / 10h ngoài giờ | 3.778 | < 100 |
| `mca-dump` mỗi AP | theo từng request | ≤ 1 lần / 1,5 s |
| CPU backend lúc rảnh | ~70% / core | < 15% (sau khi tách worker) |
| Lệch tải T11-1/T11-2 | 18–20 / 62 | chênh ≤ 30% |

---

## 6. Trình tự triển khai và diễn tập

1. **Tuần 1:** P0.2 + P0.3 (ít rủi ro, giảm ngay tải ma). Sau đó P0.1 + P0.4 + P0.5. Mỗi bước có unit test và chạy toàn bộ `vitest` + `tsc --noEmit`.
2. **Diễn tập trước họp:** dựng phiên họp thử trên T11 với 10–20 điện thoại (iOS và Android, có/không Private DNS). Đo bằng các chỉ số mục 5. Có kịch bản rollback image.
3. **Cửa sổ bảo trì tối/cuối tuần:** P1 MikroTik (backup → thay đổi → kiểm tra → rollback nếu cần), rồi P1 UniFi từng WLAN một.
4. **Theo dõi 1–2 buổi họp thật** với dashboard. Chỉ sau đó mới tăng concurrency SSH nếu số liệu cho phép.
5. **P2** theo kế hoạch riêng.

## 7. Những điểm chưa xác minh được

- **SSH vào AP:** chưa được cấp quyền trong đợt khảo sát này, nên chưa đo trực tiếp thời gian `mca-dump` và CPU/load của U6 khi có 60 client. Số 3s lấy từ log backend (`apSnapshot1Ms`).
- **Băng thông gói ISP** và lưu lượng đỉnh WAN trong giờ họp: cần lấy từ Zabbix hoặc ISP trước khi cấu hình QoS.
- **Khảo sát RF tại chỗ** (RSSI/SNR trong phòng T11) để chốt min-rate, công suất, kênh.
- **Số liệu dưới tải thật:** khảo sát diễn ra ngoài giờ họp nên số liệu tải đỉnh lấy từ log và biên bản 16/11, không phải đo trực tiếp.
