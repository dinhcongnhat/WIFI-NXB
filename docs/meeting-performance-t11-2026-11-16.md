# Tối ưu kết nối phòng họp T11 và CAPPORT — 16/11/2026 (tối)

Cửa sổ bảo trì 23:00–24:00 giờ Việt Nam, không có phiên họp READY/ACTIVE.

## Đo đạc trước khi sửa

- MikroTik CCR2004: CPU 0%, conntrack ~1.000; không phải nút thắt.
- AP T11-1/T11-2 (U6): SSH + `mca-dump` đo trực tiếp **0,27 s**, load ~0,1. AP không phải nút thắt.
- Backend 10 giờ: 3.844 lượt worker grant, 3.778 lượt `ASSOCIATION_PENDING`, 66 lượt ready. Lượt máy đã rời đi được retry tới 4 giờ (TTL attempt = thời lượng phiên), mỗi lượt ~3 s vì SSH đọc AP và đọc FDB của 6 switch MikroTik hai lần.
- Worker lấy lô 8 lượt và chờ cả lô (`Promise.allSettled`) → một lượt chậm giữ chân 7 lượt khác.
- `/api/captive` (09:34–15:33): p95 9,99 s, 11% HTTP 503, 4% client tự hủy (499). Mỗi request đọc lại `stat/device` (~1,9 MB), `get/setting`, `wlanconf` và **toàn bộ bảng DHCP** của router.

## Thay đổi mã

| Thay đổi | Tệp |
|---|---|
| Worker grant chạy liên tục, không chờ cả lô. Mặc định 24 lượt song song, 8 lượt/AP (`PORTAL_GRANT_MAX_INFLIGHT`, `PORTAL_GRANT_MAX_PER_AP`). Lượt bấm mới (retries=0) đi trước retry; lỗi bất thường không tạo vòng lặp nóng | `src/lib/network/portal-grant-worker.ts` |
| Lượt có 8 lần liên tiếp `ASSOCIATION_PENDING` (~90 s) **ngủ** (`DEVICE_AWAY`): giữ nguyên consent, không SSH. Worker đọc `stat/sta` live tối đa 3 s/lần cho tất cả lượt ngủ; MAC kết nối lại thì tự xử lý tiếp, người dùng không phải bấm lại. Bấm Kết nối cũng đánh thức ngay. Lượt ngủ không tính vào chỉ số pending | `portal-grant-attempts.ts`, `portal-grant-worker.ts` |
| Giới hạn SSH tới AP: 24 tác vụ toàn hệ thống, 4 lượt đọc/AP (trước 12 và 2); ghi vẫn độc quyền. Áp dụng cả bản Redis phân tán. Env `UNIFI_AP_SSH_MAX_ACTIVE`, `UNIFI_AP_SSH_MAX_READS_PER_AP`, `UNIFI_AP_SSH_MAX_BACKGROUND` | `ap-work-scheduler.ts`, `ap-distributed-admission.ts` |
| Phiên họp tạo mà không chọn chiến dịch: nếu đúng một chiến dịch thường nhắm cùng SSID/site thì tự coi là liên kết (tránh hai chiến dịch cùng khớp → WLAN phòng họp không bao giờ được bật) | `src/lib/attendance/runtime.ts`, `meeting-campaign.ts` |
| Cache dùng chung 3–5 s + single-flight cho `stat/device`, `get/setting`, `rest/wlanconf`; ghi qua client xóa cache của site; **không** cache `stat/sta`, `stat/guest`. Tắt khẩn: `UNIFI_CONTROLLER_READ_CACHE=false` | `src/lib/network/controller-read-cache.ts`, `campaign-hotspot.ts` |
| CAPPORT: đọc bảng DHCP router dùng chung 2 s (single-flight, lỗi không lưu); ngân sách chờ máy mới đến 10 s → 3,5 s (OS tự chuyển sang HTTP probe khi 503) | `src/lib/network/capport.ts` |
| Điểm danh: giữ trạng thái roaming 60 s chỉ áp dụng cho máy đã từng được AP ghi nhận; hết thời gian giữ thì mốc vắng là lần AP thấy máy cuối cùng (trước đây là thời điểm xác nhận, làm mất tới 15 phút vắng) | `src/lib/attendance/state-machine.ts` |

Không thay đổi điều kiện cấp quyền: MAC/BSSID/interface, association trên AP, forwarding, chữ ký consent, DHCP binding, bắt buộc điểm danh/khách vẫn như cũ.

## Test

HEAD ban đầu có 64 test lỗi do test chưa theo kịp chính sách đã chốt ngày 16/11 (cảnh báo vắng không chặn Internet, khách được chọn trên WiFi phòng họp, Excel 5 tab, mốc vắng liên tục, bước dọn forwarding AP). Đã cập nhật theo biên bản `meeting-return-access`, `meeting-guest-reconnect`, `meeting-absence-threshold`, `attendance-excel-layout`; thêm test cho worker, cache, CAPPORT. Kết quả: `tsc --noEmit` sạch; Vitest 191 file pass, 1.850 test pass, 11 skip.

## Thay đổi cấu hình mạng

- MikroTik: backup `nxb-pre-tuning-20261116.backup/.rsc` trên router; DNS `max-concurrent-queries` 100 → 1000, `max-concurrent-tcp-sessions` 20 → 100.
- UniFi: tắt tự nâng cấp firmware AP (`mgmt.auto_upgrade=false`).
- UniFi `WIFI PHÒNG HỌP`: tốc độ tối thiểu 5 GHz 6 → 12 Mbps. Không đổi `enabled`/AP group (do worker phòng họp quản lý).
- `T11-P.TrưngBày`: người quản trị đã hạ xuống low; đo được 6 dBm cả hai băng, min RSSI -80, kênh 5 GHz 40 nằm giữa 36/44 của hai AP họp. Không chỉnh thêm.

## Đo năng lực và giới hạn đã chốt (00:00–00:30 ngày 17/11)

Đo bằng chính mã production (đi qua bộ điều phối và Redis admission), chỉ đọc.

**Đọc bằng chứng AP (T11-1 + T11-2 đồng thời):**

| Song song/AP | Không dùng chung mca-dump: p50 / p95 / lượt/s/AP | Dùng chung mca-dump 1 s: p50 / p95 / lượt/s/AP |
|---|---|---|
| 2 | 0,36 / 0,59 s / 4,7 | 0,11 / 0,18 s / 13,9 |
| 4 | 0,60 / 0,90 s / 5,8 | 0,14 / 0,39 s / 15 |
| 8 | 1,26 / 1,45 s / 5,9 | **0,25 / 0,47 s / 24–27** |
| 12 | 1,92 / 2,04 s / 5,9 | 0,36 / 0,64 s / 26,7 |

- `mca-dump` được daemon `mcad` của AP xử lý tuần tự (~0,17 s), nên trần cũ chỉ khoảng 6 lượt/s/AP. Nay các thao tác đọc đồng thời trên cùng AP đã ghim host key dùng chung một bản dump trong 1 s. `hostapd_cli`/`ipset` của từng máy vẫn đọc tươi; thao tác ghi không dùng chung. Tắt bằng `UNIFI_AP_MCA_DUMP_SHARE_MS=0`.
- Tải tối đa liên tục 30 s (960 lượt, 0 lỗi): CPU AP T11-2 khoảng 55–60%, về ~1% khi dừng.
- Giới hạn chốt: 8 lượt đọc/AP, 32 tác vụ SSH toàn hệ thống, worker 24 lượt (8/AP).

**Controller `stat/sta`:** 70–77 request/s, p95 < 0,6 s ở mức 32 song song, không phải nút thắt.

**CAPPORT (60 request đồng thời, IP khách thật):**
- p50 2,9 s → 1,7 s nhờ dùng chung danh sách chiến dịch 2 s (`UNIFI_CAMPAIGN_SHARE_MS`) và bỏ việc sao chép cache 2 MB mỗi request (profiler: `structuredClone` chiếm 14% CPU; nay là object dùng chung đã đóng băng).
- Hạn trả lời cứng 4 s: quá hạn trả 503, hệ điều hành chuyển sang dò HTTP và UniFi chuyển hướng tới portal, nên popup vẫn hiện.
- Đuôi chậm còn lại đến từ máy mà Controller còn liệt kê nhưng AP không thấy (máy ngủ ban đêm); trường hợp này nay bị giới hạn ở 4 s.

## Trạng thái triển khai

- 00:03 17/11: áp 2 migration (`media_pipeline`, `attendance_identity_disambiguation`), không còn lệch schema; 278 đăng ký cũ có `identity_key=legacy:<id>`. Backup trước đó: `/home/nxb/wifimarketing-backups/wifimarketing-pre-perf-20261116.dump`.
- 00:26 17/11: backend và frontend chạy `wifimarketing:perf-t11-20261117`. Env backend có `connection_limit=40&pool_timeout=20`. Health nội bộ và công khai 200; mọi worker healthy; không có lỗi trong log sau triển khai.
- Rollback: `/home/nxb/wifimarketing-backups/deploy-app-container.sh <backend|frontend> wifimarketing:perf-t11-20261116b` (bản trước), hoặc `wifimarketing:meeting-return-20261116` / `meeting-guests-ui-final-20261116` (bản gốc; bản gốc cần khôi phục DB từ backup vì schema đã đổi).

## Kiểm tra đường popup (00:30)

1. DNS qua router: `wifi.nxbctqg.net` → 192.168.1.253.
2. DHCP option 114: `https://wifi.nxbctqg.net/api/captive`; HTTPS trả lời trong 0,1 s.
3. Chuyển hướng UniFi `http://192.168.1.253/guest/s/default/?ap=…&id=…&ssid=WIFI PHÒNG HỌP` → `https://wifi.nxbctqg.net/portal?mac=…&apMac=…&ssid=…` HTTP 200 trong 0,33 s.
4. Máy chưa điểm danh trên WiFi phòng họp: CAPPORT trả `captive:true` kèm URL portal (theo test); hoặc 503 trong ≤ 4 s rồi chuyển sang HTTP probe như mục 3.
5. Chưa có điện thoại thật để nghiệm thu popup iOS/Android sau triển khai.

## Cân bằng tải hai AP phòng họp (00:50 17/11)

Số liệu 16/11 lệch ổn định khoảng 2:1:

| Buổi | T11-1 | T11-2 | Số khoảng hiện diện (T11-1 / T11-2) |
|---|---|---|---|
| Sáng | 39 máy | 81 máy | 83 / 296 |
| Chiều | 37 máy | 67 máy | 195 / 1.635 |

Hai AP cùng model, cùng 10 dBm, nên nguyên nhân là vị trí: máy bắt WiFi ở gần T11-2 khi vào phòng rồi bám dính. Minimum RSSI không bật lại (quyết định 11/11). Hostapd của VAP phòng họp có `bss_transition=1`.

`src/lib/attendance/meeting-ap-balancer.ts` (chu kỳ 20 s, tắt bằng `MEETING_AP_BALANCER_ENABLED=false`):
- Chỉ chạy khi có phiên được quản lý và worker WiFi phòng họp báo `active`.
- Đọc VAP phòng họp 5 GHz trên cả hai AP bằng SSH đã ghim host key.
- Khi chênh ≥ 4 máy và ≥ 20% tổng, mời tối đa 3 máy mỗi lượt (không quá nửa chênh lệch). Chọn máy yếu sóng nhất trên AP đông (dưới -55 dBm), đã kết nối ≥ 2 phút, chưa được mời trong 15 phút.
- Lệnh: `hostapd_cli -i <vap> bss_tm_req <mac> pref=1 abridged=1 valid_int=200 neighbor=<bssid AP nhẹ>,0x00000000,<op class>,<kênh>,9`. Không có cờ disassociation-imminent: máy tự đo và chỉ chuyển nếu AP đích tốt hơn; máy không hỗ trợ 802.11v bỏ qua.
- Trạng thái ghi tại Redis `meeting-balancer:status`; log `[meeting-balancer]`.

Đã kiểm tra lệnh trên AP T11-2 (MAC giả trả FAIL, xác nhận lệnh tồn tại) và chạy thử không gửi lệnh với hai AP thật. Hiệu quả thực tế chỉ đo được trong buổi họp, vì phụ thuộc điện thoại có hỗ trợ và chấp nhận 802.11v.

## Sự cố 23:40 — WIFI PHÒNG HỌP không bật cho phiên 17/11

Phiên `2b921b91…` (08:30 17/11) được tạo không liên kết chiến dịch. Chiến dịch thường "PHÒNG HỌP TẦNG 11" và chiến dịch của phiên cùng khớp `WIFI PHÒNG HỌP` → hệ thống coi là mơ hồ, không nhận WLAN làm guest; worker phòng họp đứng ở "Đang chờ cổng WiFi riêng…". Ba phiên trước đều liên kết chiến dịch này. Đã liên kết phiên với chiến dịch (cập nhật `campaign_id`) lúc 23:44; 23:45:26 worker báo `active`, Controller xác nhận WLAN enabled + guest, phát RUN trên T11-1 và T11-2. Bản sửa mã ở trên ngăn tái diễn.

## Chính sách khi rời phòng và quay lại

- Điểm danh (registration) không bao giờ bị xóa vì lượt kết nối ngủ/hết hạn.
- Ví dụ điểm danh sớm 08:00 cho cuộc họp 08:30, ra ngoài, quay lại 08:35: không phải điểm danh lại, không phải bấm Kết nối lại. Quyền native UniFi còn hiệu lực (mặc định tới 240 phút hoặc hết phiên) nên vào lại là có Internet. Giám sát ghi vắng từ 08:30 (giờ bắt đầu) và tự chuyển Hiện diện khi AP thấy máy. Quyền sắp hết hạn được worker gia hạn cho máy đã đăng ký đang kết nối.
- Nếu máy rời đi trước khi kịp được cấp quyền, lượt ngủ và tự cấp tiếp khi máy quay lại, trong thời hạn consent.
- Ngoại lệ: điện thoại đổi MAC riêng tư (iOS/Android "địa chỉ WiFi riêng tư" xoay vòng) là thiết bị mới với hệ thống, phải điểm danh lại.

## Vận hành phiên họp

Worker bật `WIFI PHÒNG HỌP` khi phiên ở trạng thái READY hoặc ACTIVE. Việc chuyển WLAN làm AP provision lại và rớt client đang kết nối. Hãy đưa phiên về READY **ít nhất 15 phút trước khi đại biểu vào phòng**, tránh chuyển WLAN khi phòng đã đông.

## Sự cố 08:00–08:14 ngày 17/11 — kẹt 90% khi Kết nối trước giờ họp

- **Triệu chứng:** đại biểu đã điểm danh, bấm Kết nối thì dừng ở 90%. Có máy bấm lại hơn 40 lần. Lượt kết nối trên NXBST-2026 vẫn `ready` trong 1–2 s.
- **Bằng chứng:** từ 07:56 mọi lượt trên T11-1/T11-2 kết thúc `denied` với `SOURCE_OR_POLICY_CHANGED` (HTTP 403) sau 0,2 s. Chạy lại chỉ đọc các bước kiểm tra cho các lượt bị từ chối: máy đã điểm danh, chiến dịch khớp, Controller xác nhận đúng WLAN.
- **Nguyên nhân:** `assertManagedMeetingAdmission` (`src/lib/attendance/meeting-admission.ts`) chỉ nhận phiên có `startTime <= now`. Phiên bắt đầu 08:30, nên trước 08:30 không tìm thấy phiên và ném 403 "Chưa xác định được phiên điểm danh". Trong khi đó chiến dịch phòng họp, portal và điểm danh đều cho vào sớm (startTime hiệu lực = min(giờ bắt đầu, now)). Hôm 16/11 không lộ lỗi vì phần lớn người vào sau giờ bắt đầu.
- **Sửa:** bỏ điều kiện `startTime`, dùng cùng cửa sổ READY/ACTIVE và `endTime > now` như chiến dịch phòng họp. Vẫn bắt buộc điểm danh hoặc chủ động chọn khách. Test hồi quy: `tests/meeting-admission.test.ts`. Toàn bộ 1.865 test pass.
- **Triển khai:** image `wifimarketing:hotfix-prestart-20261117`, 08:14.

## Đối chiếu lúc 08:35 ngày 17/11 (chỉ đọc, không thay đổi hệ thống)

- **Controller 103–105 máy, điểm danh 80–84 người:** đúng thiết kế. 77 máy là đại biểu đã điểm danh; 26 máy chưa điểm danh và **không máy nào được Internet**. Trong 26 máy đó, 12 máy vừa kết nối dưới 5 phút (đang làm biểu mẫu); còn lại là laptop/máy phụ hoặc người chưa điền. Danh sách nằm ở mục "Thiết bị chưa điểm danh".
- **Lượt Kết nối phòng họp (08:14–08:35):** 82 `ready`, 0 `denied`. 89% được cấp dưới 5 s; các lượt chậm do AP chưa thấy máy khi đang chuyển AP.
- **8 lần submit trả 502 lúc 08:25–08:31** (5 máy): lỗi thoáng qua phía Controller khi đông. Chạy lại chỉ đọc cùng chế độ submit cho 109 máy đều đạt. 4/5 máy đã điểm danh và có Internet khi bấm lại; máy còn lại đã rời mạng.
- **CAPPORT trả 503 khoảng 27%**: điện thoại chuyển sang dò HTTP và UniFi chuyển hướng tới portal (350 lượt), nên popup vẫn hiện nhưng chậm hơn. Cần cải thiện sau buổi họp: trả `captive:true` ngay cho máy chưa điểm danh trên WiFi phòng họp; trả `captive:false` nhanh cho máy WFH/Management.
- **iPhone báo "đang hoạt động trên các kênh được mạng khác sử dụng":** đây là thông báo iOS khi một lần liên kết thất bại và máy thấy nhiều mạng cùng kênh. T11-2 phát thật trên kênh 44 (đã đọc `iw`; `hostapd_cli status` báo 36 là hiển thị sai), kênh bận 16%. Toàn tòa nhà dồn ~60 radio 5 GHz vào kênh 36–48, mỗi AP phát 4 SSID. Xử lý sau giờ họp (việc đổi kênh làm rớt toàn bộ máy): chuyển hai AP phòng họp sang UNII-3 (149/157) và giảm SSID trên hai AP này. Trong lúc họp, người dùng bấm OK rồi kết nối lại.

## Chuyển kênh hai AP phòng họp sang UNII-3 (08:43 ngày 17/11, người quản trị duyệt)

- **Chọn kênh:** AP gần nhất trong dải 149–165 là HL-T10 kênh 161 (tầng 10, 23 dBm), nên tránh 161. HL-T9 dùng 149 (cách 2 tầng); T8-808/HL-T7 dùng 157 (cách 3–4 tầng); T12 và T10-1003 đang ở 48. Chốt **T11-1 → 149**, **T11-2 → 157**, giữ HT20 và 10 dBm.
- **Cách làm:** đổi lần lượt từng AP qua `rest/device/<id>` (chỉ trường `channel` của radio `na`).
  - T11-1 chuyển trong ~1 s, giữ 35 máy.
  - T11-2 chuyển trong ~7 s.
  - Sau đó: T11-1 có 40 máy (34 có quyền Internet), T11-2 có 72 máy (60 có quyền); tổng 112 máy, bằng trước khi đổi. Máy theo AP sang kênh mới (CSA), không phải kết nối lại.
  - Worker phòng họp vẫn `active`; không có lượt Kết nối nào bị từ chối; bộ cân bằng gửi 802.11v thành công trên kênh mới (op class 124).
- **Tốc độ tối thiểu 6 Mbps: hoãn.** Đổi tham số SSID làm cả hai AP khởi động lại VAP cùng lúc (khoảng 110 máy mất 10–30 s), trái yêu cầu không ảnh hưởng kết nối đang dùng. Mức 12 Mbps cũng hỗ trợ chính sách mất sóng khi ra khỏi phòng. Chỉ hạ về 6 Mbps sau buổi họp nếu thông báo lỗi iOS còn lặp lại trên kênh mới.
- **Lưu ý:** thiết bị chỉ hỗ trợ dải 36–48 (rất cũ hoặc đặt vùng sai) sẽ không thấy WIFI PHÒNG HỌP. Thiết bị bán tại Việt Nam hỗ trợ 149–165.

## 09:33 ngày 17/11 — tắt bộ cân bằng 802.11v

Người dùng phản ánh bị đẩy ra khỏi WiFi phòng họp rồi không vào lại được. Log AP cho thấy AP gửi `disassoc reason 8` sau các lượt `sta_roam` (7 lượt chuyển AP trên 11 lượt kết nối trong 2 phút). WLAN `WIFI PHÒNG HỌP` đang bật Roaming Assistant -78 dBm, cấu hình đi kèm từ bản tune roaming toàn tòa nhà. Để giảm các lượt chuyển AP do hệ thống chủ động, đã đặt `MEETING_AP_BALANCER_ENABLED=false` trong env backend và khởi động lại backend (WiFi không rớt). Bộ cân bằng chạy lần cuối lúc 09:32:35; worker phòng họp, cấp quyền và roaming vẫn healthy. Đang chờ người quản trị chọn thời điểm tắt Roaming Assistant riêng cho `WIFI PHÒNG HỌP` (cả hai AP phải nạp lại, cả phòng rớt mạng 10–30 giây) và đưa T11-1 từ 12 về 10 dBm.

## Cấu hình cho phiên chiều 17/11 (áp dụng 11:57, giờ nghỉ trưa)

- **Nguyên nhân "bị đẩy ra rồi không vào lại được":** WLAN `WIFI PHÒNG HỌP` bật Roaming Assistant 5 GHz -78 dBm. Log driver AP T11-1: `ubnt_btm_roaming_assistant_handler … btm_dis_thld = -78 … decision = FORCE_TO_ROAM`, gửi BTM mỗi giây cho máy ở -80/-81 dBm (máy `…c8:84` thất bại nhiều lần sáng nay). Riêng đoạn log còn lại (07:28–08:13): 8 lệnh ép, 5 máy.
- **Đã đổi:** `roaming_assistant_na_enabled=false` chỉ trên `WIFI PHÒNG HỌP`; NXBST-2026 giữ nguyên để không ảnh hưởng roaming toàn tòa nhà. Bộ cân bằng 802.11v của hệ thống đã tắt từ 09:33.
- **Giữ nguyên (có số liệu):**
  - Kênh 149/157 HT20 (kênh bận 7–9%; 40 MHz giảm ~3 dB tín hiệu mỗi máy và đè lên kênh 161 của HL-T10).
  - Min rate 12 Mbps (10/10 lượt kết nối thành công, kể cả -79 dBm).
  - Công suất T11-1 12 dBm / T11-2 10 dBm (tín hiệu trung vị -52 đến -55 dBm; T11-1 mạnh hơn giúp chia tải).
  - Minimum RSSI tắt; BSS Transition bật.
- **Xác minh sau khi đổi:** hai AP `state=ENABLED`, kênh 149/157, 20 MHz; không còn lệnh roaming-assistant sau 11:57.
- **Quyền Internet:** 111 quyền đang `active`; worker gia hạn chạy bình thường (đã gia hạn 8, không quyền nào kẹt ở trạng thái hết hạn).
- **Vận hành phiên chiều:** không để hai phiên họp cùng mở trên `WIFI PHÒNG HỌP`. Bước kiểm tra quyền yêu cầu đúng một phiên, nên hai phiên chồng nhau sẽ làm mọi lượt Kết nối bị từ chối. Kết thúc phiên sáng trước, rồi tạo phiên chiều ở trạng thái READY ít nhất 15 phút trước khi đại biểu vào.

## Chuẩn giờ Việt Nam (12:25 ngày 17/11, image `wifimarketing:vn-time-20261117`)

- **Đồng hồ:** host, container và Postgres chạy UTC, đồng bộ NTP; MikroTik đặt Asia/Bangkok (UTC+7). Lưu UTC là đúng; mọi giờ hiển thị phải ghi rõ múi giờ.
- **Lỗi 1:** nhật ký "chốt dữ liệu đến …" và "bắt đầu tính giờ lúc …" được tạo ở backend bằng `toLocale*` không chỉ định múi giờ, nên in theo UTC (lệch 7 giờ). Sửa bằng `src/lib/vietnam-time.ts` (`Asia/Ho_Chi_Minh`). Các dòng nhật ký cũ đã lưu giữ nguyên văn bản cũ.
- **Lỗi 2:** ô `datetime-local` phụ thuộc múi giờ máy tính người nhập. `localDateTimeToIso`/`isoToLocalDateTime` nay luôn hiểu giờ nhập là UTC+7 (áp dụng cho phiên điểm danh và chiến dịch).
- **Lỗi 3:** phiên sáng được chốt lúc 23:30 VN (16:30Z) dù bấm Kết thúc lúc 12:05, nhiều khả năng do chọn 11:30 PM thay vì AM. API nay từ chối giờ kết thúc muộn hơn hiện tại quá 5 phút.
- **Lỗi 4:** thống kê theo giờ của dashboard và báo cáo dùng `getHours()` (UTC). Nay dùng `vietnamHour`. Việc nhóm theo ngày của dashboard/báo cáo vẫn theo mốc 0h UTC (07:00 VN); sẽ sửa sau giờ họp.
- **Kiểm tra:** 1.867 test pass (thêm `tests/vietnam-time.test.ts`); typecheck sạch; triển khai lúc 12:25, health 200, worker healthy.
- **Còn tồn:** dữ liệu ca sáng (`2b921b91…`) đang chốt đến 23:30. Cần người quản trị xác nhận giờ kết thúc thật rồi chạy lại bước chốt để tính lại thời lượng.

## Sửa giờ kết thúc phiên sáng 17/11 về 11:30 (theo xác nhận của người quản trị)

- **Backup trước khi sửa:** `/home/nxb/wifimarketing-backups/morning-session-before-1130-fix.sql`.
- **Cách làm:** API không cho chốt lại phiên đã ENDED, và bật lại ACTIVE sẽ làm hai phiên cùng mở trên WiFi phòng họp. Vì vậy dùng script một lần, chạy đúng vòng chốt của `PATCH /api/attendance/sessions/[id]` (cùng `attendanceDurations`/`effectiveDurationSeconds`) với closing = 11:30 VN (04:30Z), trong transaction có khóa phiên; chạy thử trước rồi mới áp dụng.
- **Kết quả:**
  - `end_time`/`ended_at` = 11:30; mọi khoảng hiện diện cắt tại 11:30 (không còn khoảng nào vượt 11:30).
  - Xóa 130 dòng nhật ký kết nối/ngắt sau 11:30.
  - Dòng SESSION_END: "chốt dữ liệu đến 11:30:00 17/11/2026".
  - Trạng thái: 58 Hiện diện, 55 Mất kết nối, 0 Vắng quá ngưỡng (trước là 112). Trung bình 113 phút hiện diện, 58 phút vắng trên khung 180 phút.
- Phiên chiều không bị ảnh hưởng; worker WiFi phòng họp vẫn `active`.

## 14:04 ngày 17/11 — gộp phòng họp về một AP (theo yêu cầu người quản trị)

- **T11-2:** kênh 149, độ rộng 40 MHz (149+153), công suất 10 → 14 dBm (iw báo 9 dBm conducted).
- **T11-1:** tắt radio 5 GHz (`tx_power_mode=disabled`); 2,4 GHz giữ nguyên.
- **Cách làm:** đổi T11-2 trước (máy tạm sang T11-1), sau đó tắt T11-1.
- **Kết quả:**
  - T11-2 gánh 66/66 máy, không máy nào rơi.
  - Tín hiệu trung vị -57 dBm; 2 máy dưới -72 dBm.
  - 57/57 máy đã điểm danh hoặc khách có forwarding; 29 lượt cấp quyền lại `ready` trong 5 phút.
- **Worker phòng họp** báo `applying` vì T11-1 không còn phát `WIFI PHÒNG HỌP` (phase `active` nên chỉ báo, không ghi cấu hình). Điểm danh, cấp quyền và giám sát không phụ thuộc trạng thái này.
- **Khôi phục:** backup radio_table trước khi đổi tại `/home/nxb/wifimarketing-backups/t1-before.json` và `t2-before.json`. Sau buổi họp, bật lại radio 5 GHz T11-1 để worker trở về `active`.

## 14:37 ngày 17/11 — chỉ dùng T11-2; khôi phục thời gian chờ CAPPORT

- **Phòng họp chỉ dùng T11-2** (kênh 149, 40 MHz, 14 dBm):
  - Code: `MEETING_ROOM_APS` chỉ còn T11-2; test fixture lấy theo danh sách cấu hình.
  - Controller: nhóm `WiFiMarketing meeting …` chỉ còn T11-2.
  - Bản ghi worker: `applied.meeting.members=[T11-2]`.
  - Phiên chiều: `target_ap_macs=[T11-2]`.
  - T11-1: tắt cả hai radio (`tx_power_mode=disabled` cho ng và na); thiết bị vẫn online để quản lý.
  - Worker phòng họp trở về `active`.
- **Lỗi popup:** với `CAPPORT_ARRIVAL_BUDGET_MS=3500` (đổi tối 16/11), máy mới vào thường nhận 503 sau ~3,2 s. iPhone dò HTTP nhưng **không mở cửa sổ đăng nhập** và báo "No Internet". Đo giờ 14:00: 52% lượt mở `/portal` không chạy được trang. Ví dụ máy `2a:f2…`: 503 lúc 14:21:28 và 14:23:03; khi nhận 200 lúc 14:26:14 thì cửa sổ mở ngay.
- **Đã sửa:** chờ tối đa 9 s (`CAPPORT_ARRIVAL_BUDGET_MS=9000`, `CAPPORT_RESPONSE_BUDGET_MS=9500`). Từ 14:37: `/api/captive` 35×200, 2×503; p50 0,6 s, p95 1,07 s.
- **Máy không gửi khung xác thực nào tới AP** (`72:57…`): lỗi phía iPhone (nhớ BSSID/kênh cũ của T11-1). Xử lý bằng Quên mạng rồi kết nối lại.
- Image: `wifimarketing:single-ap-20261117b`. 1.867 test pass.

## 14:51 ngày 17/11 — T11-2 chuyển sang kênh 157 (40 MHz); CAPPORT hỏi thẳng AP phòng họp

- **Lý do chọn kênh:** T11-2 nghe thấy 29 mạng trên kênh 149, trong đó 3 mạng mạnh hơn -75 dBm, mạnh nhất là một mạng ẩn bên ngoài ở -63 dBm. Kênh 157 chỉ có 10 mạng, mạnh nhất -95 dBm. Đổi qua CSA trong 6 s; số máy 60 → 53, hồi lại 56–57 sau khoảng 2 phút.
- **Code (image `wifimarketing:capport-arrival-20261117`):** khi máy mới vào chưa có trong `stat/sta` và chỉ mục gợi ý vị trí, mà phòng họp chỉ có một AP, CAPPORT đọc trực tiếp AP đó (vẫn bắt buộc bằng chứng hostapd/WLAN/IP). Thêm 2 test; 1.869 test pass.
- **Đo 2,5 phút sau khi đổi:** 8/8 lượt kết nối thành công, 0 bị từ chối. `/api/captive` trên WIFI PHÒNG HỌP: 22/22 trả 200 (trước đó từ 14:37 là 5/40 trả 503).
