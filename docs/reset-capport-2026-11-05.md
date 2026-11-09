# Reset Captive Portal và CAPPORT — bàn giao 05/11/2026

> Cập nhật 06/11/2026: CAPPORT API và DHCP Option 114 đã được bật; trạng thái mới nhất, kiểm chứng và rollback nằm trong [biên bản triển khai Option 114](capport-option114-deployment-2026-11-06.md). Các mô tả “chưa bật” bên dưới là ghi nhận tại thời điểm audit trước đó.

## Trạng thái bàn giao

Bản vá ứng dụng đã triển khai lúc **17:40 ngày 05/11/2026 (giờ Việt Nam)** bằng image `wifimarketing:reset-capport-20261105`, manifest `sha256:0c4e8334625b32f8b9d3cf24e69fff7013499ac3ba9811cc042de9f17baec518`. Đã backup database và kiểm tra archive, giữ bản `.env` trước triển khai. **Chưa bật CAPPORT, chưa đổi cấu hình UniFi/MikroTik/DNS/DHCP/NAT.** Các thay đổi Caddy/Compose trong repository là cấu hình chuẩn bị, chưa reload vào proxy đang chạy. Không Reset cả SSID để thử trên người dùng đang làm việc.

Bằng chứng production đọc lúc 17:02–17:04 giờ Việt Nam nằm trong [báo cáo audit thực tế](reset-capport-live-audit-2026-11-05.md). Dữ liệu thô chứa thông tin thiết bị được giữ riêng trong `.tmp/reset-capport-20261105/`, không dùng làm tài nguyên public.

## 1. Nguyên nhân và giới hạn bằng chứng

| Phát hiện | Bằng chứng | Cách sửa |
|---|---|---|
| Snapshot công việc cũ chỉ so scope, chưa đủ phân biệt lượt xác thực mới trên cùng SSID/MAC | Regression cho phiên thay thế và cùng millisecond/reset epoch; `expireTimedGuest` | So generation trong MAC lease trước tác động; epoch xác thực và reset intent được lưu bền |
| Reset phát epoch rồi duyệt target; một đăng nhập mới hoàn tất giữa hai bước có thể bị ghi đè | Regression điều khiển thứ tự đọc/ghi của `queueCampaignDisconnect` | Giữ phiên đã xác thực bằng epoch vừa công bố; sweep cũ không thu hồi phiên mới sau mốc |
| AP trả offline nhưng controller vẫn còn station row; code cũ có thể ghi `revoked` từ row cũ | Regression reconnect trả offline; native snapshot khác controller | Chỉ coi đã ngắt khi adapter xác nhận rời AP hoặc association uptime mới; offline giữ `waiting` |
| Client mới hết hạn bị controller bỏ station row có thể xếp sau hàng đợi lịch sử | Regression tại hai mốc UTC, worker foreground/offline queue | Ưu tiên phiên vừa hết hạn/reset gần đây dù controller không còn row; pool tối đa 4; lịch sử xử lý theo lô xoay vòng |
| `Math.ceil` và validator cũ chấp nhận native expiry tới gần 60 giây sau Portal | Source cũ; grant thực tế kết thúc 00:59:04 so Portal 00:59:00 | Cap phút nguyên làm tròn xuống, chừa ngân sách RPC, kiểm tra native end; không khai báo active khi bằng chứng cho thấy quá hạn |
| API lỗi bị thử lại theo tick và chỉ có số đếm tổng, thiếu trạng thái backoff theo phiên | Worker/status trước vá; regression timeout/refusal | Retry metadata bền theo generation; tối đa 3 lượt nhanh rồi reconciliation cách ít nhất 60 giây; reason enum không chứa token |
| Chưa có DHCP Option 114; hairpin HTTPS xóa IP thật | RouterOS readback: chỉ Option 43, chưa split DNS, có masquerade LAN → server443 | CAPPORT mặc định tắt; cần đường LAN giữ IP nguồn hoặc cơ chế URI riêng được xác thực trước khi quảng bá |

Không có receipt thu hồi/ngắt AP theo từng client tại đúng 13:00 trong log được giữ. Hai client được lấy mẫu vẫn associated nhưng đã mất quyền Internet; association hiện tại của chúng bắt đầu **sau** 13:00. Do đó không khẳng định hai máy này chính là lần ngắt bị bỏ sót lúc 13:00. Những lỗi code nêu trên được tái hiện bằng automated tests; việc iPhone tự mở popup cần kiểm thử đầu cuối.

### API thực sự đang dùng

UniFi Network **10.6.109**, AP mẫu firmware **8.0.76.16823**. Adapter hiện tại dùng phiên đăng nhập legacy:

```http
POST /api/s/default/cmd/stamgr
Content-Type: application/json

{"cmd":"unauthorize-guest","mac":"<MAC được server xác minh>"}
```

Dispatcher/action này được đối chiếu với JAR đang cài, không suy đoán từ API phiên bản khác. JAR cũng chứa integration action `UNAUTHORIZE_GUEST_ACCESS`, nhưng chưa có kiểm thử API key/scope/client UUID cho việc chuyển adapter; bản vá **không tự chuyển** sang endpoint đó. Revoke acknowledgement chưa đủ: đọc lại native grants và AP, xóa cache đúng MAC, rồi ngắt association đúng VAP. Cơ chế fallback `UnknownStation` đã có được giữ lại.

## 2. Thời gian, state machine và race

| Mốc địa phương | UTC tương ứng |
|---|---|
| 13:00 ngày 05/11/2026 | `2026-11-05T06:00:00.000Z` |
| 00:59 ngày 06/11/2026 | `2026-11-05T17:59:00.000Z` |

Lịch được tính độc lập timezone của host, theo Asia/Ho_Chi_Minh (UTC+07:00, không DST). Database lưu UTC epoch milliseconds. Đăng nhập trước mốc chỉ dùng tới mốc tiếp theo; đăng nhập sau mốc thuộc kỳ mới. Roaming/retry không gia hạn deadline đã chấp nhận.

```text
ý định pending được ghi bền → UniFi nhận grant → AP + native end được xác minh → active
Reset/hết hạn → ý định thu hồi → revoke → native readback → cache đúng MAC → reconnect xác nhận → revoked
lỗi/timeout/thiếu bằng chứng → pending hoặc waiting + retry metadata → reconciliation
```

MAC lease bảo vệ cả login, revoke, reconnect và ghi ledger. Snapshot generation/epoch được so lại sau khi lấy lease. Reset intent có `resetQueuedAt`; phiên mới có `authorizationResetEpoch`. Marker sweep chỉ hoàn tất khi queue thành công; lần chạy lại không kéo phiên mới vào kỳ cũ. Lease bận được tính là deferred, không đếm thành lỗi controller.

Ba lỗi đầu được thử lại qua tick bình thường; từ lỗi thứ ba, `retryAt` lùi ít nhất 60 giây. Một lượt đối soát chỉ làm một lần thu hồi/ngắt cho generation đó; không có vòng retry HTTP vô hạn. Session mới không nhận retry metadata của phiên cũ. Các lý do cố định: unknown-station, ap-timeout, controller-timeout, revoke-readback, controller-refused, other.

### Độ chính xác của native timeout

UniFi API đang dùng nhận **phút tương đối**, không có bằng chứng endpoint này nhận một deadline UTC tuyệt đối. Với phiên làm việc và các grant tiếp tục, bản vá gửi:

```text
minutes = floor((PortalDeadline - now - 15 giây) / 60 giây)
```

Không cấp một phút nếu không đủ thời gian an toàn. Vì vậy truy cập có thể kết thúc sớm khoảng 15–75 giây; trong khoảng sát mốc, Portal yêu cầu thử lại sau mốc Reset. Không mô tả đây là ngắt chính xác tới millisecond.

Phiên thời lượng thông thường mới vẫn nhận đầy đủ số phút đã cấu hình, kể cả **1 phút**. Deadline Portal được chốt từ native `end` tuyệt đối đã đọc lại, bị chặn bởi thời gian kết thúc chiến dịch. Khi thiếu native end, phiên tiếp tục pending; không bịa một native expiry đã xác minh. Reconnect phiên đó không làm mới deadline.

Nếu controller báo native end vượt deadline, hoặc grant phản hồi quá ngân sách dispatch, xử lý thu hồi đúng MAC và đối soát, không báo active thành công. Tuy nhiên request tương đối đang bay có thể vẫn được controller xử lý sau timeout; đồng hồ controller cũng có thể sai. **Không thể bảo đảm tuyệt đối trước mọi lệnh trễ/clock skew chỉ bằng API phút tương đối.** Cần NTP đồng bộ, native readback và worker hoạt động. Không che hạn chế này bằng một marker trong database. Chính sách miễn xác thực hiện hành được giữ; không biến CAPPORT GET thành tác vụ tự cấp quyền.

## 3. File bản vá và migration

| File | Trách nhiệm |
|---|---|
| `src/lib/network/campaign-session-policy.ts` | Hai mốc giờ, native cap an toàn |
| `src/lib/network/campaign-sessions.ts` | Generation fence, native readback, retry metadata, trạng thái reconnect |
| `src/lib/network/campaign-session-management.ts` | Reset epoch và queue, bảo vệ login mới |
| `src/lib/network/campaign-session-worker.ts` | Ưu tiên phiên mới đến hạn, pool/lô, backoff và reason counters |
| `src/lib/network/campaign-session-roaming.ts` | Giữ deadline khi đổi AP, từ chối grant quá hạn |
| `src/lib/network/capport.ts` | CAPPORT read-only evidence và response riêng từng client |
| `src/lib/network/capport-identity.ts` | Trust proxy, CIDR/infra, DHCP active IP/MAC binding |
| `src/app/api/captive/route.ts` | GET động, Node runtime, không ISR |
| `src/lib/network/ap-ssh.ts` | Chế độ bắt buộc pin đã tồn tại cho CAPPORT; không TOFU từ GET |
| `src/lib/network/campaign-hotspot.ts`, `src/lib/unifi.ts` | Request-wide abort signal tùy chọn, dừng login retry khi hủy |
| `src/lib/mikrotik.ts` | Giữ timeout tới khi body REST đọc xong; không để header thành công che body treo |
| `deploy/Caddyfile.wifi-domain`, `compose.wifi-domain.yml`, `.env.example` | Ghi đè/seal header nguồn và cờ triển khai mặc định tắt |

**Không cần DDL migration.** Các trường được thêm tùy chọn vào JSON `systemSetting` hiện hữu: epoch/reset timestamp, retry count/time/reason và metadata chốt grant thời lượng. Bản ghi cũ được kiểm tra và nâng cấp khi đối soát dưới lease. Không xóa, truncate, hay bulk sửa deadline để “làm sạch” cảnh báo. Trước rollout cần backup DB và giữ nguyên image đang chạy.

## 4. RFC 8908 / RFC 8910

Endpoint chuẩn bị: **`https://wifi.nxbctqg.net/api/captive`**. Option 114 phải trỏ API này, không trỏ landing page. [RFC 8908](https://www.rfc-editor.org/rfc/rfc8908.html) mô tả JSON/TLS/cache; [RFC 8910](https://www.rfc-editor.org/rfc/rfc8910.html) dùng DHCPv4 code 114 để quảng bá URI API.

Response thành công có `Content-Type: application/captive+json`, `Cache-Control: private, no-store, no-cache, max-age=0, must-revalidate`; không ETag/ISR/shared authenticated response cache. Ví dụ rút gọn:

```json
{"captive":true,"user-portal-url":"https://wifi.nxbctqg.net/portal?...ngữ-cảnh-được-server-xác-minh..."}
```

```json
{"captive":false,"user-portal-url":"https://wifi.nxbctqg.net/portal?...","seconds-remaining":326}
```

`seconds-remaining` chỉ xuất hiện khi không captive và có deadline phù hợp, là số nguyên không vượt phần thời gian còn lại của Portal/native. Không trả session bearer/token, tên người dùng, hay trạng thái của client khác. Response lỗi là generic **503 + Retry-After: 5**, không giả vờ `captive:false` khi không đủ bằng chứng. Không redirect tới trang đích trong CAPPORT GET.

Danh tính: Caddy ghi đè toàn bộ `X-Capport-Client-IP`, `X-Capport-Proxy-Token`, `X-Capport-Proto`, `X-Capport-Authority`. Backend kiểm tra secret tối thiểu 32 byte bằng so sánh constant-time và seal authority; Host nội bộ có thể bị frontend relay đổi. Query MAC/IP, cookie, X-Forwarded-For không được dùng làm danh tính.

Peer IP phải nằm trong CIDR cho phép, không phải router/server/AP. Server đối chiếu **DHCP lease bound active-address/active-mac-address**, một station UniFi mới duy nhất, đúng owned guest WLAN/campaign, AP đã có SSH pin và snapshot trực tiếp. Active ledger, Reset epoch và quyền native/AP được đọc lại trước `captive:false`. Không tự tạo host pin, import connection legacy, authorize, resume, reset hoặc ghi session trong GET.

UniFi reads dùng abort signal chung 15 giây, kể cả login retry và body; MikroTik timeout 5 giây, SSH connect/command mỗi bước 5 giây. Các tác vụ song song phải settle trước khi trả lỗi. Tổng network worst-case có thể khoảng 25 giây, chưa tính database; đây không phải cam kết endpoint luôn phản hồi trong 15 giây. Đã tái hiện và sửa thêm lỗi adapter MikroTik xóa timeout trước khi đọc body; regression dùng HTTP server thật trả header rồi treo body, xác minh abort đóng socket.

## 5. Checklist cấu hình và rollout có kiểm soát

### Hiện trạng đã xác minh

- UniFi external/custom portal đang managed, site default ready; giữ nguyên các WLAN/guest policy và RF T11.
- MikroTik HotSpot trên bridge **đang tắt**; enforcement hiện tại ở UniFi AP. Không bật thêm HotSpot MikroTik chồng lên.
- DNS LAN là gateway 192.168.0.1, chưa có split record wifi.nxbctqg.net.
- Option 43 hiện hữu phục vụ UniFi discovery; phải giữ nguyên byte value, matcher/option set và ưu tiên hiện có.
- Chưa có Option 114. DHCP 192.168.0.0/22 dùng chung nhiều loại client/SSID, nên **không gắn Option 114 vào toàn network một cách mù quáng**.
- HTTPS hairpin masquerade hiện xóa client IP. Một header proxy không thể khôi phục thông tin đã mất do NAT.

### Điều kiện trước khi bật API

1. Backup và triển khai image ứng dụng đã kiểm thử, ban đầu `CAPPORT_ENABLED=false`, `CAPPORT_SOURCE_PRESERVED=false`.
2. Tạo secret ngẫu nhiên tối thiểu 32 byte; cùng giá trị chỉ ở backend và Caddy. Không đặt trong NEXT_PUBLIC, DHCP, query, log hay Git. Caddy Compose chỉ nhận secret này, không nhận toàn bộ `.env`.
3. Duyệt split DNS **riêng hostname wifi.nxbctqg.net → 192.168.1.253** trên resolver LAN. Không đổi DNS toàn domain. Trước khi áp dụng phải đối chiếu bản ghi hiện có; không ghi đè record của người khác. Route LAN cùng /22 phải thật sự đi trực tiếp, giữ peer IP. Với subnet/VLAN khác phải kiểm tra cả rule hairpin hiện hữu và route hai chiều.
4. Kiểm tra HTTPS/chain/hostname/time, truy cập API/portal/static assets trước auth và DNS/NTP/certificate validation theo policy. Không mở toàn bộ Internet hay wildcard broad CDN để “sửa popup”; không allowlist captive.apple.com thành Internet-success trước auth.
5. Test một client qua đường LAN: peer được Caddy seal phải là IP riêng của client; DHCP/UniFi/AP MAC phải trùng. Gửi forged X-Capport headers không thay được identity. Public hairpin/router source phải bị từ chối.
6. Chỉ khi các kiểm tra này đạt mới đặt `CAPPORT_SOURCE_PRESERVED=true`, `CAPPORT_ENABLED=true`, CIDR/infra IP đầy đủ, `CAPPORT_DHCP_SERVER=dhcp-lan`, rồi reload cấu hình đã validate. Không suy ra source preservation chỉ vì ping hoặc TLS thành công.

### DHCP Option 114: proposal chưa chạy

Theo [tài liệu DHCP RouterOS](https://help.mikrotik.com/docs/spaces/ROS/pages/24805500/DHCP), tạo một option riêng, không thay Option 43:

```routeros
/ip dhcp-server option print detail without-paging where code=114
# Chỉ add khi chưa có option114 cần giữ; command dưới là thay đổi, chưa được chạy.
/ip dhcp-server option add name=nxb-capport-114 code=114 value="'https://wifi.nxbctqg.net/api/captive'" force=yes
```

Bắt đầu bằng **một lease pilot đã xác minh thuộc NXBST-2026**, không đưa option vào `/ip dhcp-server network`. Nếu dùng per-lease option, lưu giá trị `dhcp-option` cũ và chỉ thêm tên mới; không xóa option cũ/43. Không tự chuyển dynamic lease thành static hoặc sửa lease-script trên toàn hệ thống. Cần chọn lease tĩnh pilot rõ ràng, hoặc triển khai một cơ chế DHCP phân loại theo trusted WLAN association đã được kiểm thử riêng. RouterOS không tự biết SSID từ một DHCP request bridged thông thường.

Sau khi attach đúng pilot, renew DHCP trên máy pilot và **bắt gói ACK để thấy option code 114, URI đúng**. Nếu không thấy URI hoặc client vẫn dùng DNS public/NAT source, dừng rollout. Những máy đang giữ lease 8 giờ chưa chắc nhận option mới ngay. Các SSID/password và client ngoài phạm vi phải giữ nguyên hành vi. DHCPv6/RA CAPPORT không nằm trong proposal DHCPv4 này; mạng IPv6 cần audit riêng trước khi quảng bá.

Lệnh read-only chi tiết nằm trong [audit RouterOS](reset-capport-live-audit-2026-11-05.md#exact-routeros-7-read-only-checklist). Kiểm tra cả option43 matcher, option114 ACK, DNS, NAT/filter counters và forwarding thật trước/sau auth; DHCP có IP không có nghĩa đã được cấp Internet.

## 6. Kiểm thử tự động và trên iPhone

Automated suites bao phủ 00:59/13:00; ngay trước/sau mốc; snapshot cũ sau login mới; cùng millisecond khác epoch; worker catch-up; native timeout/refusal/offline/readback quá hạn; retry/backoff/lease busy; AP roaming không gia hạn; hết hạn không dùng lại consent cũ; offline không giả nhận đã ngắt; miễn xác thực; CAPPORT trust/cross-client/cache/reset; request cancellation. Caddy wire test tái hiện header giả khi không seal và xác minh production header policy ghi đè đúng.

Kiểm thử iPhone pilot sau khi triển khai bản vá ứng dụng và xác minh đường CAPPORT:

1. Bật Auto-Join và Auto-Login cho NXBST-2026 một lần; ghi MAC riêng hiện tại, IP, AP và giờ UTC/Vietnam. Tắt cellular khi kiểm tra quyền Internet để tránh nhầm 4G/5G.
2. Trước xác thực: có DHCP/DNS, API `captive:true`, portal/assets mở được, một website Internet ngoài whitelist không truy cập được.
3. Bấm Kết nối: native authorization và AP được xác minh, API `captive:false`; Internet hoạt động và chuyển trang đích. Ghi native `end` cùng Portal deadline.
4. Đi qua các AP cùng SSID, không Forget: MAC giữ nguyên, deadline không đổi, chưa hết phiên thì không yêu cầu xác thực lại.
5. Để qua mốc 13:00 hoặc 00:59 tự nhiên: ghi reset intent UTC, revoke readback, AP association mới/đã ngắt, trạng thái API và iOS. Không cần xóa DHCP lease; IP có thể giữ nguyên. Nếu popup chưa mở, thử HTTP `http://captive.apple.com/` để phân biệt interception với quyết định UI của iOS; không dùng HTTPS website bất kỳ làm probe captive.
6. Đăng nhập ngay sau mốc trong lúc sweep/retry cũ còn chạy: session epoch mới phải tồn tại, không bị tác vụ cũ revoke. Kiểm tra lại sau ít nhất một tick/backoff.
7. Trên môi trường test, mô phỏng controller timeout/offline; không chặn controller production để thử. Sau khôi phục, reconciliation phải hội tụ, không cấp Internet do GET CAPPORT và không thu hồi phiên thay thế.

iOS quyết định lịch poll và popup; RFC không buộc popup xuất hiện đúng thời điểm server đổi state. Không hứa Auto-Join luôn bật từ phía web/UniFi. [Apple captive Wi-Fi](https://support.apple.com/en-gb/102554) mô tả tùy chọn trên thiết bị. Không dùng việc chưa popup làm bằng chứng DHCP hỏng hoặc kết luận revoke đã thất bại.

## 7. Rollback

Lưu image ID đang chạy, `.env`, Caddy/Compose hiện hữu và database snapshot trước rollout. Không xóa volume hoặc session ledger.

1. Nếu đã bật pilot CAPPORT, tắt `CAPPORT_ENABLED`/`CAPPORT_SOURCE_PRESERVED` và gỡ riêng option114 khỏi lease pilot, khôi phục nguyên danh sách option đã lưu. Chỉ xóa object `nxb-capport-114` nếu chính rollout này tạo và không còn reference; không đụng Option 43.
2. Nếu đã thêm split DNS trong rollout, khôi phục đúng trạng thái trước đó; không remove record đã có từ trước. Không sửa PPPoE/bridge/DHCP pool/NAT chung để rollback ứng dụng.
3. Khôi phục Caddy/Compose đã lưu, validate rồi reload. Khôi phục `APP_IMAGE` thành image trước rollout và recreate **backend/frontend** với `--no-deps`. Không `down -v`.
4. Các trường JSON thêm là tùy chọn; code cũ bỏ qua. Tuy nhiên code cũ có lại hành vi cap làm tròn lên và retry cũ; rollback không giữ các bảo đảm mới. Đối chiếu native grants/ledger sau rollback, không bulk authorize hay ép Reset tất cả để che lỗi.

## 8. Kết quả kiểm tra build/test

- Bộ kiểm thử đã chọn: **923 passed, 7 skipped**, 109 file passed và 1 skipped. Tám file lỗi/diagnostic có sẵn được loại riêng: monitor-collector, monitor-dashboard-api, monitor-events-window, network-adapters, presets-create, attendance-routes, meeting-template-activation, live-runtime-check. Không tuyên bố toàn repository xanh.
- TypeScript `--noEmit --incremental false` và production build đạt. Toàn bộ **12 source file** trong image trùng hash workspace đã kiểm tra.
- Caddy validate đạt; wire test tái hiện forged header ở baseline rồi chứng minh policy mới ghi đè peer/secret/proto/authority. Test qua **Caddy → frontend Next.js thật → backend echo** đạt, xác minh Host nội bộ bị rewrite nhưng authority seal còn đúng.
- Built API smoke: request không đủ trust nhận 503, đúng media type, no-store và không có trạng thái client khác. HTTPS domain thật: verify result 0, HTTP 200.
- Đối soát reader read-only với hạ tầng thật: một client authorized trả captive false + seconds remaining trong **2,07 giây**; một client unauthorized trả captive true, không seconds remaining, trong **1,78 giây**. Đây là kiểm thử hàm đọc bằng IP lấy từ controller đáng tin, không giả định đường hairpin đã giữ IP.
- Sau triển khai lúc 17:41: phiên đang hoạt động được bypass API 200 trong **2,35 giây**, callback 302 về Portal document trong **15 ms**, authorizedAt/expiresAt không đổi. Lượt smoke không tìm được client điều khiển chưa consent phù hợp nên không tuyên bố đã kiểm tra lại grant-negative bằng lượt này.
- `/admin/campaigns` và `/portal` trả 200; `/api/captive` production trả 503 đúng trạng thái chưa bật. Caddy vẫn là process khởi động ngày 03/11, chưa reload thay đổi cấu hình chuẩn bị.
- Patch runtime và config: [`outputs/reset-capport-2026-11-05.patch`](../outputs/reset-capport-2026-11-05.patch), đã dry-run trên baseline nguồn production được audit. Automated test source nằm trong repository ở các suite session/portal/CAPPORT/AP SSH.

**Chưa có kết luận popup iPhone đã tự xuất hiện sau mốc 13:00 với bản vá mới**, vì mốc đó đã qua trước lúc triển khai. Cần pilot vật lý ở mốc kế tiếp theo hướng dẫn trên; không ép Reset tất cả người dùng để tạo bằng chứng.

### Đối soát sau triển khai lúc 17:49 ngày 05/11

- Có 137 phiên thường NXBST-2026 còn hạn; 42 thiết bị đang hiện diện trên SSID. Không thiết bị nào trong 42 thiết bị này có native grant vượt hạn Portal.
- Còn **85 native grant của phiên tạo trước triển khai**, không hiện diện trên SSID trong snapshot, vượt deadline Portal **1–61 giây** do cách làm tròn cũ. Không tuyên bố các quyền cũ này đã được sửa hồi tố. Bản vá áp dụng cap khi cấp/khôi phục quyền; worker xử lý khi đến hạn. Không bulk revoke các MAC vắng mặt để tránh tác động quyền mới hoặc mạng khác chưa được ràng buộc lại.
- Ba mẫu worker liên tiếp: `failed=0`, không lỗi native-revoke/readback/controller/AP; roaming có một lượt được khôi phục thành công. Tuy vậy trạng thái tổng vẫn `needs-attention`: **11 hồ sơ blocked**, 7 waiting và 142 deferred trong snapshot. Đây là trạng thái tồn đọng cần theo dõi đối soát, không được diễn giải thành toàn bộ lịch sử đã đồng bộ.
- Chưa thực hiện Reset toàn SSID hoặc thay cấu hình UniFi/MikroTik để thử. Cần kiểm thử iPhone tại mốc reset kế tiếp và kiểm tra lại native grants/hàng đợi sau mốc đó trước khi nghiệm thu vận hành.
