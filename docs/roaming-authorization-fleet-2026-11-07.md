# Khôi phục quyền Internet khi chuyển AP — 07/11/2026

## Lỗi đã tái hiện

Máy 192.168.2.51 / 3a:10:9b:c5:37:d7, NXBST-2026, di chuyển HL-T6 → T6-601. Chủ máy đồng thời xác nhận timeout. Lượt này đã bắt trên `any` gồm phía WiFi và đường ra dây, thay cho chỉ quan sát br0 theo các cửa sổ trước.

- 13:43:31 giờ Việt Nam: trên T6-601, STA uptime 3 giây, RSSI -53 dBm, mca `authorized=false`, MAC không có trong `guest_authorized_mac`. Hostapd xác nhận AUTH/ASSOC; cờ AUTHORIZED của hostapd là quyền liên kết radio, không đủ chứng minh đã qua guest firewall.
- 13:43:32–13:43:40: gói ping TTL 64 từ điện thoại chỉ thấy ở phía nhận (`P`), không có bản chuyển tiếp `Out` và không có echo reply.
- 13:43:41: còn `authorized=false`, -52 dBm; tới 13:43:45.577 mới thấy echo reply đầu tiên từ 8.8.8.8.
- 13:43:52: mca authorized=true, membership=true. Hạn và thời điểm consent gốc trong ledger không thay đổi.

Thời điểm liên kết khoảng 13:43:28 được suy ra từ uptime; khoảng gián đoạn bắt được trong lượt này khoảng 17 giây. Không dùng con số này phủ nhận phản ánh có lượt kéo dài khoảng hai phút. Hai đoạn T4 → T3 và T2 → T1 do người dùng phản ánh, chưa có cùng bộ chứng cứ trực tiếp như lượt 601.

**Nguyên nhân đã chứng minh ở lượt 601: đã liên kết radio với AP mới nhưng quyền guest Internet trên AP mới chưa được đồng bộ.** Sóng mạnh không loại được loại lỗi này. Cơ chế phát hiện AP mới trước sửa chỉ đọc độc lập HL-T9 (`UNIFI_ROAMING_OBSERVER_APS=a4:f8:ff:32:b8:74`); nơi khác dựa vào Controller stat/sta. Trước đó đã chứng minh Controller còn báo HL-T5 trong khi hostapd trực tiếp xác nhận máy đang ở HL-T4.

Đây chưa phải bằng chứng mọi timeout đều có cùng nguyên nhân. Ảnh TTL exceeded của lượt trước chưa tái hiện; traceroute có dây T4/T5 đi qua gateway rồi PPPoE peer và đến 8.8.8.8, không có hop lặp trong phép đo đó. Xem báo cáo `roaming-path-audit-2026-11-07.md` để phân biệt hai lượt kiểm tra.

## Bản sửa

- `src/lib/network/roaming-ap-observer.ts`: bổ sung chế độ opt-in `all`, tự tìm AP online phát guest WLAN trong đúng site được cấu hình. Giới hạn 96 AP, tối đa 8 SSH song song; giữ chế độ pilot tối đa 4 MAC và chế độ tắt khi biến trống. Từ chối MAC lỗi/trùng và fleet vượt giới hạn.
- `src/lib/network/ap-ssh.ts`: bổ sung deadline tổng cho phiên đọc observer; khi quá hạn hủy SSH, từ chối đọc tiếp. Observer dùng 6 giây/AP, các thao tác khác giữ thời hạn hiện hành.
- Từng observation vẫn phải qua pin SSH đã tồn tại, MAC AP, ánh xạ guest WLAN/BSSID, trạng thái control socket và STA AUTH/ASSOC. Không lấy riêng MAC/IP trong URL để cấp mạng.
- Kết quả đưa vào worker roaming hiện hữu: chỉ khôi phục consent đang active, đúng WLAN/campaign, còn hạn, đúng reset epoch. Giữ khóa MAC và kiểm tra lại AP trước/sau UniFi API. Không tạo phiên, gia hạn consent hoặc bỏ qua reset.
- AP lỗi được ghi nhận failed, không tạo giả observation và không ngăn AP khác trả kết quả; AP offline được bỏ qua trong chế độ fleet.
- Không thay công suất, kênh, RSSI, cấu hình SSID, NAT, DHCP hoặc radio T11 trong bản sửa này.

## Kiểm thử và đo trước triển khai

Tests mới đã chạy thất bại trên bản trước sửa rồi chạy thành công sau sửa: fleet discovery/concurrency, tiếp tục sau lỗi một AP, deadline hủy SSH. Giữ kiểm thử vượt giới hạn và các kiểm tra định danh/SSID/BSSID/control socket hiện hữu.

- 237 tests / 9 suites pass: roaming worker, timed session/roaming, reset worker, reconnect, AP SSH và association.
- TypeScript `tsc --noEmit --incremental false`: pass.
- Lượt đọc thử code mới trong môi trường thật: 71 AP online có guest WLAN, read=71, failed=0, 44 station được xác minh, khoảng 7,57 giây. AP Phòng họp 702 `70:a7:41:e8:d3:f2` hiện chỉ phát Management-Wifi/WFH, không có guest WLAN nên được bỏ qua. Có 72 AP online tổng cộng, một AP khác offline.
- So sánh source ứng dụng với backend đang chạy trước build: chỉ hai file app trên khác nhau. Không đưa thay đổi app ngoài phạm vi vào đợt này.

**Giới hạn:** đây là đối soát có chu kỳ, không phải cam kết handoff không mất gói. Thời gian khôi phục phụ thuộc thời điểm đến AP trong chu kỳ quét, độ trễ SSH/API và số máy chờ. Lượt đo trước triển khai không chứng minh độ gián đoạn sau triển khai. Vùng phủ/đường uplink vật lý và độ trễ nhà mạng vẫn cần phân biệt bằng bắt gói khi tái diễn.

## Triển khai và rollback

Image mới: `wifimarketing:roaming-fleet-20261107`. Chỉ recreate service backend sau build thành công, giữ frontend và các dịch vụ mạng. Đặt `UNIFI_ROAMING_OBSERVER_APS=all`; không reset hoặc ngắt thiết bị để thử.

Image trước: `wifimarketing:roaming-observer-20261106`, digest `sha256:3f108ec102f00dfce560f450a73807391345357fa762ea511f41292727d0aa79`. Rollback chỉ phục hồi hai key `APP_IMAGE` và `UNIFI_ROAMING_OBSERVER_APS` từ backup private, rồi `docker compose up -d --no-deps --no-build backend`. Không chép đè toàn bộ .env nếu có thay đổi vận hành khác sau đợt này.

Backup private `.tmp/route-20261107/`: source trước, env trước, snapshot session/native grant trước, capture và log kiểm thử/build. Không commit dữ liệu thô. Patch riêng `outputs/roaming-fleet-2026-11-07.patch` gồm hai file app và hai file test; hướng dẫn biến môi trường trong `.env.example`.

## Kết quả production sau triển khai

- Backend recreate lúc **13:55:00 ngày 07/11/2026**, image `wifimarketing:roaming-fleet-20261107`, image ID `sha256:986a26d7358c096d0630b551e6379758ca5e037ec787d8b9a4e37117df6c560e`.
- Frontend giữ nguyên image `wifimarketing:roaming-guard-20261106`, thời điểm khởi động 06/11 không đổi. HTTP nội bộ backend và HTTPS domain `/admin/campaigns` đều trả 200.
- Worker nhiều lượt liên tiếp: `healthy`, observerReads=71, observerFailed=0; có lượt considered=9/restored=9/pending=0/failed=0. Các lượt đã lấy mẫu khoảng 9,3–11,4 giây/tick, cộng khoảng nghỉ 2 giây giữa tick. **Không mô tả đây là cơ chế tức thời.**
- 25/25 phiên active đã chụp trước triển khai vẫn active, giữ nguyên authorizedAt và expiresAt. Toàn bộ 25 native grant trước triển khai còn tồn tại; không grant nào trong số đó bị kéo dài end. Snapshot native sau có 28 MAC do trạng thái hoạt động thay đổi trong lúc theo dõi.
- Không block/deauth/reset thiết bị, không xóa DHCP lease trong đợt triển khai.
- Khoảng 13:57:26 máy sang 601; snapshot 13:57:28 thấy RSSI -51, authorized=true, membership=true, hostapd AUTH/ASSOC. Các cửa sổ bắt được ping có cả request/reply; cũng bắt được gói trên 602 sau đó.
- MAC trên 601 đã có quyền được lưu từ lượt trước. Do đó lượt trở lại cùng AP **không đủ** chứng minh latency của lần đầu đến AP chưa có cache đã hết. Bộ test kiểm tra discovery khi AP đích chưa có quyền; vẫn cần thêm phản hồi/walk test mới, nhất là các đoạn T4→T3 và T2→T1 người dùng phản ánh.

Capture mới dùng `any`, một gói có thể hiện cả bản nhận P và bản chuyển tiếp Out; không cộng các bản này thành số ping độc lập hoặc lấy đó làm phần trăm mất gói trên điện thoại. Dữ liệu `continuous-after.jsonl` và `postdeploy.json` lưu private trên host.


## Bổ sung sau phản hồi 601 ổn nhưng 607 còn rớt (07/11)

Người dùng xác nhận HL-T6 → 601 ổn, nhưng vào 607 vẫn rớt. Chưa bắt được bộ gói tin đồng thời ở thời điểm 607 rớt; không coi lượt quay lại 601 có cache là bằng chứng đã sửa mọi lần chuyển AP. Observer toàn bộ AP vẫn có khoảng quét 9–12 giây, nên bổ sung chuẩn bị quyền trước khi client liên kết AP đích.

### Cơ chế chuẩn bị quyền

- Worker mới chỉ xét consent thông thường đang active, còn hạn, thuộc guest WLAN/campaign do hệ thống quản lý. Không tự tạo consent cho MAC lạ, không thay chính sách miễn xác thực.
- Tự tìm AP online đang thực sự phát đúng WLAN; đọc snapshot bằng SSH pin hiện hữu, xác minh định danh và ánh xạ VAP. AP offline/không phát WLAN được bỏ qua. Không sửa radio, DHCP, route hoặc firewall AP bằng lệnh thủ công.
- Gọi action UniFi `authorize-guest` với MAC, `ap_mac` AP đích và số phút còn lại đã làm tròn xuống, dự phòng 15 giây. Thử nghiệm riêng cho thấy action có thể đưa MAC vào cache AP trước khi MAC liên kết AP đó. Lệnh không có `ap_mac` đã thử riêng trên T10-1003; tại lần đọc lại không thấy quyền ở AP này, nên không sử dụng giả định broadcast toàn site.
- Giữ khóa theo MAC, đọc lại consent generation, exemption và reset epoch trước/sau API. Không đổi authorizedAt/expiresAt của consent, không kick/reset các máy khác. Native end có thể đổi khi gửi lại quyền nhưng không được vượt hạn Portal/mốc reset/campaign.
- Kiểm tra native guest grant tồn tại duy nhất, chưa hết hạn và end không vượt deadline. API timeout/ack không đủ được tính pending; không báo thành công giả.
- Tối đa 4 nhóm xử lý song song và 32 lệnh mỗi vòng; ưu tiên phiên mới, AP cùng tầng và hành lang. Có vòng quay công bằng, backoff, đối soát lại khi cache mất. Chuẩn bị hết fleet cần thời gian, đặc biệt ngay sau login mới hoặc khi có nhiều phiên mới cùng lúc.
- Chỉ tính confirmed khi vừa có dấu xác nhận theo đúng generation/deadline vừa đọc thấy MAC trong cache AP. API accepted chỉ là queued. Snapshot cache tối đa 30 giây; bằng chứng mục tiêu quá 45 giây bị từ chối.
- Biến `UNIFI_ROAMING_PREWARM_ENABLED=true` bật worker ở backend; observer `UNIFI_ROAMING_OBSERVER_APS=all` vẫn giữ để xử lý sự cố sau đó.

### Mã nguồn và kiểm thử

Bổ sung `campaign-session-prewarm.ts`, `campaign-prewarm-policy.ts`, `campaign-prewarm-worker.ts` trong `src/lib/network/`, đăng ký worker tại `src/instrumentation.ts`, hướng dẫn flag trong `.env.example`. Ba file test cùng tên kiểm tra reset/race, session generation, exemption, API timeout, native deadline, định danh AP, giới hạn song song, ưu tiên và retry. Không cần migration database.

Kết quả kiểm thử trước build: **297 tests / 12 suites**, TypeScript pass và Docker build thành công. Patch riêng: `outputs/roaming-prewarm-2026-11-07.patch`.

### Triển khai đợt hai

Backend khởi động **14:26:57 giờ Việt Nam ngày 07/11/2026**, image `wifimarketing:roaming-prewarm-20261107`, ID `sha256:3b6f583cc99bf8e5bc16cd7c7e9a46b41eb89d0edc94f08810afa49989d0f639`. Chỉ recreate backend; frontend giữ thời điểm khởi động cũ. HTTP nội bộ và HTTPS `/admin/campaigns` trả 200.

Lượt kiểm tra 14:27:39: 25/25 consent đã chụp trước vẫn active, authorizedAt/expiresAt không đổi, không native grant cũ nào mất. Một số native end tăng so với snapshot ban đầu do gửi lại thời lượng còn lại; phép kiểm tra độc lập không phát hiện end vượt expiresAt Portal. Không mô tả việc này là native end giữ nguyên tuyệt đối.

Đang hoàn tất lượt chuẩn bị quyền toàn bộ AP/consent; trạng thái theo dõi private Redis `campaign-prewarm:status`, `campaign-roaming:status`. Không công khai trạng thái theo MAC ra portal. Có lượt observer lỗi đọc 2 AP trong lúc vừa triển khai/đo bổ sung, lượt 14:28:12 đã đọc lại 71/71, failed=0; không coi một lượt đọc lỗi là AP bị sửa cấu hình.

### Rollback đợt hai và nghiệm thu

Tắt `UNIFI_ROAMING_PREWARM_ENABLED`, đổi riêng APP_IMAGE về `wifimarketing:roaming-fleet-20261107`, rồi `docker compose up -d --no-deps --no-build backend`. Giữ observer all. Backup private `.tmp/route-20261107/env-before-prewarm`; chỉ phục hồi key liên quan, không chép đè toàn bộ .env. Quyền native đã chuẩn bị vẫn có deadline hữu hạn; rollback không chủ động thu hồi hàng loạt người đang dùng.

Nghiệm thu bằng walk test giữ cùng phiên và ping gateway/Internet: HL-T6 → 601 → HL-T6 → 607, T4 → T3, T2 → T1; đối chiếu AP thực, RSSI, guest cache và gói nhận/chuyển tiếp khi có lỗi. Không cam kết không mất gói ở mọi góc chỉ từ kiểm thử phần mềm/cache: vùng phủ thực tế, roaming quyết định bởi client và đường uplink vẫn cần đo.


### Xác nhận sau lượt chuẩn bị đầu tiên

**14:30:25 giờ Việt Nam:** worker prewarm healthy, đọc 71 AP, failed=0, confirmed=2.898 cặp consent–AP, remaining=0, pending=0, không còn lệnh phải gửi trong vòng này. Đây là tổng các cặp đủ điều kiện, không phải 2.898 thiết bị. Observer 14:30:19 đọc 71/71 AP, considered/restored=9/9, pending=failed=0. Phép kiểm tra native deadline không có vi phạm; có 45 record active, số cặp đủ điều kiện còn qua bộ lọc ownership, thời hạn và trạng thái phiên.

Chạy lại bộ 12 suites sau triển khai: **297/297 tests pass**, exit 0. Dữ liệu kiểm tra và log lưu private `.tmp/route-20261107/`. Trạng thái healthy là kết quả đọc tại thời điểm đo; cần walk test mới để nghiệm thu gián đoạn thực tế HL-T6→607.


Đọc độc lập trực tiếp 14:30:27 với MAC máy thử `3a:10:9b:c5:37:d7`: có quyền guest trên **69/69 AP online phát NXBST-2026**, bao gồm T6-601 và T6-607. Hai AP PHÒNG HỌP T11-1/2 còn lại trong fleet guest chỉ phát WIFI PHÒNG HỌP, WLAN khác; MAC máy thử không được đưa vào cache hai AP này. Đã kiểm tra lại danh sách VAP Controller để phân biệt khác WLAN với lỗi cấp quyền; không cấp nhầm sang WLAN phòng họp.
