# Báo cáo rà soát Hotspot, reset phiên và WiFi phòng họp — 11/11/2026

**Cập nhật sau triển khai:** Các phát hiện dưới đây mô tả thời điểm audit trước sửa. Kết quả khắc phục, đổi credential và áp dụng Docker được ghi trong [báo cáo hoàn tất](2026-11-11-hotspot-hardening-completion.md).

## Phạm vi và cách đọc kết quả

Đây là rà soát tĩnh toàn bộ luồng liên quan từ portal, xác thực UniFi, bộ reset phiên, CAPPORT, điểm danh và worker WiFi phòng họp. Không phải pentest toàn ứng dụng, và không có log/ảnh chụp trạng thái Controller ngay sau lần reset 13:30 mà người dùng vừa báo. Vì vậy có thể kết luận về rủi ro trong mã và những gì hệ thống bảo đảm; chưa thể gán cùng một nguyên nhân cho mọi điện thoại trong lần đó.

Không sửa mã hoặc chạy kiểm thử trong lượt rà soát này. Working tree hiện có nhiều thay đổi chưa commit, gồm một số file liên quan đến Portal và worker; các báo cáo trước đó cũng ghi nhận một số thử nghiệm thiết bị thật còn chờ nghiệm thu.

## Kết luận chính

1. **Không thấy dấu hiệu mã đang “bật popup” lúc 13:30.** Worker thu hồi quyền và yêu cầu thiết bị rời/kết nối lại theo từng MAC; việc hệ điều hành mở cửa sổ đăng nhập là quyết định riêng của iPhone/Android. Vì vậy “reset hoàn tất” không đồng nghĩa “popup xuất hiện”.
2. **Có lỗ hổng toàn vẹn điểm danh phòng họp.** API điểm danh cho phép bỏ token Portal có chữ ký, nhận MAC/IP do người gọi tự khai báo rồi tạo bản ghi PRESENT. Luồng giao diện chính hiện có gửi token, nhưng endpoint không bắt buộc token nên có thể bị gọi trực tiếp để giả điểm danh.
3. **Có sự cố quản lý bí mật cần ưu tiên xử lý.** File .env.backup đang được Git theo dõi và chứa giá trị JWT yếu. Coi mọi thông tin đăng nhập trong file này và lịch sử Git là đã lộ; báo cáo không chép lại giá trị.
4. **Có hai rủi ro Portal có điều kiện:** Portal session signer có khóa mặc định công khai nếu thiếu JWT_SECRET; nhánh legacy MikroTik cho phép URL do request cung cấp quyết định redirect ngoài miền.
5. **Trạng thái tải Portal trên mobile đang vô hình.** Khi chờ AP, trang có thể poll tối đa 60 giây nhưng chỉ render thông báo chỉ dành cho trình đọc màn hình; khách nhìn thấy trang trắng. Đây không tạo ra lỗi captive portal, nhưng khiến người dùng tưởng không có popup hoặc Portal bị treo.
6. **Bộ quản lý WiFi phòng họp có hàng rào sở hữu và phục hồi khá tốt.** Tuy vậy, ghi chú vận hành ngày 11/11 vẫn đánh dấu lượt thử vật lý Portal, điểm danh, Internet và roaming là chưa hoàn tất. Chưa có cơ sở nói toàn bộ flow phòng họp đã được nghiệm thu đầu cuối.

## Điều gì xảy ra ở mốc 13:30

### Mã đang làm

- Lịch được tính thành 00:59 và 13:30 giờ Việt Nam trong [campaign-session-policy.ts](../../src/lib/network/campaign-session-policy.ts#L32). Giá trị cấu hình buổi chiều 390 phút UTC tương ứng 13:30 UTC+7.
- [campaign-session-worker.ts](../../src/lib/network/campaign-session-worker.ts#L25) chạy mỗi 5 giây trên backend. Worker đọc chính sách, gọi resetWorkSessionCampaign, ghi ý định reset bền vững, rồi xử lý từng phiên dưới khóa theo MAC.
- Khi xử lý một phiên đến hạn, expireTimedGuest thu hồi guest grant ở Controller, đọc lại để xác nhận grant đã mất, dọn cache trên AP và gọi reconnect/kick có kiểm chứng. Pulse block/unblock chỉ hoạt động khi cấu hình pilot cho phép.
- CAPPORT là API chỉ đọc. Khi phiên hết hạn, nó có thể trả captive=true và URL Portal; trước hạn nó trả seconds-remaining. Việc poll CAPPORT không tự cấp lại Internet.

Mã liên quan: [campaign-session-worker.ts](../../src/lib/network/campaign-session-worker.ts#L25), [campaign-session-management.ts](../../src/lib/network/campaign-session-management.ts#L81), [campaign-sessions.ts](../../src/lib/network/campaign-sessions.ts#L221), [capport.ts](../../src/lib/network/capport.ts#L13).

### Vì sao điện thoại có thể không hiện popup

Mốc 13:30 ở server không phải sự kiện push tới điện thoại. Sau khi grant bị thu hồi, máy có thể vẫn giữ association hoặc không chạy lại kiểm tra captive portal ngay. DHCP Option 114 được đọc khi thiết bị nhận cấu hình DHCP; Android mô tả việc lấy API và nhắc đăng nhập khi URL được nhận trong DHCP handshake. RFC 8908 cũng để lịch gọi lại API theo tương tác hoặc chính sách riêng của client. Apple ghi nhận session hết hạn có thể gây trải nghiệm khác khi thiết bị tiếp tục dùng Safari/app. Những tài liệu này không bảo đảm mọi hệ điều hành sẽ mở cửa sổ ngay khi server reset phiên. [Android CAPPORT](https://developer.android.com/about/versions/11/features/captive-portal), [RFC 8908](https://www.rfc-editor.org/rfc/rfc8908.html), [Apple: modernize captive networks](https://developer.apple.com/news/?id=q78sq5rv).

Bằng chứng trong repo phù hợp với điều này: báo cáo ngày 06/11 ghi nhận một iPhone vẫn không tự mở Portal sau khi grant đã thu hồi và AP đã nối lại association; DHCP lease vẫn được giữ. Một lần chẩn đoán sau đó phát hiện API captive không tìm thấy station trong Controller dù DHCP còn lease. Bản ghi ngày 11/11 về đổi lịch 13:30 xác nhận lịch đã triển khai và các hàng đợi được dời, nhưng không có kết quả từng MAC sau đúng lượt reset 13:30 mới nhất. Xem [expiry-popup-reconnect-2026-11-06.md](../expiry-popup-reconnect-2026-11-06.md) và [afternoon-reset-1330-2026-11-11.md](../afternoon-reset-1330-2026-11-11.md).

Do đó, hiện chưa thể kết luận reset worker bị lỗi trên toàn bộ máy. Cần tách ba trạng thái:

| Quan sát tại cùng một MAC/IP | Khả năng cần xử lý |
|---|---|
| Worker còn queuePending, waiting hoặc failed | Worker, Controller, AP ownership/readback hoặc tải của đợt reset |
| Grant đã hết nhưng AP vẫn forward Internet | Cache/pulse/deauth hoặc AP association cũ |
| AP đã captive, API /api/captive trả captive=true, nhưng không có popup | Hành vi OS, Option 114 chưa được nhận lại, auto-login/captive assistant hoặc người dùng cần mở Portal |
| /api/captive trả 503 hoặc captive=false sau cutoff | Định danh nguồn DHCP, trạng thái station/AP hoặc đối chiếu reset/session |

### Chính sách reset đề xuất

- Giữ reset theo hàng đợi từng MAC và xác nhận AP/native grant; không thu hồi đồng loạt hoặc xóa DHCP lease để cố ép popup.
- Giữ nguyên khung giờ 00:59/13:30. Nếu cần đổi lịch, thay đổi riêng chính sách lịch rồi đối chiếu hàng đợi; không đồng thời đổi thời hạn grant, DHCP, DNS hoặc captive detection.
- Trước cutoff, gửi thông báo dễ hiểu trong Portal về giờ kết thúc phiên. CAPPORT nên cho hệ điều hành biết thời gian còn lại và rằng có thể mở Portal để gia hạn sau hành động của người dùng.
- Sau cutoff, Portal hiển thị hướng dẫn một chạm: chọn thông báo “Đăng nhập mạng”/“Sign in to Wi-Fi” trên thiết bị, hoặc mở trang Portal HTTPS trong trình duyệt. Không tự cấp quyền từ lượt poll và không cam kết cửa sổ tự bật.
- Kiểm chứng theo nhóm thiết bị đang online, màn hình khóa/ngủ và thiết bị vừa roaming. Chỉ coi một MAC thành công khi có bằng chứng AP/native grant, API captive và thao tác người dùng hoàn tất; một lần HTTP 200 không chứng minh popup.

## Rủi ro và lỗ hổng theo mức độ

### P0 — Bí mật yếu nằm trong file được theo dõi bởi Git

.env.backup là file tracked và có JWT secret yếu. File .env đang bị ignore riêng, nhưng điều đó không bảo vệ bản backup đã được commit. Cần coi mọi credential trong backup và toàn bộ lịch sử của file đó là bị lộ, bao gồm JWT, thông tin Controller/router, MinIO hoặc dịch vụ khác nếu có trong file.

**Hành động:** luân chuyển mọi credential từng có trong backup, vô hiệu hóa token ký bằng khóa cũ, gỡ file khỏi repo và làm sạch Git history theo quy trình phối hợp vì thao tác này làm đổi lịch sử của mọi clone. Xác minh .env, secret backup và CI artifacts không bị publish lại.

### P1 — API điểm danh chấp nhận yêu cầu không có phiên Portal đã ký

Trong [submit/route.ts](../../src/app/api/attendance/portal/submit/route.ts#L13), portalSessionId được kiểm tra nếu client gửi nhưng không bắt buộc. Khi thiếu token, resolvePortalAccess rẽ sang resolvePortalRuntime, tạo lại ngữ cảnh từ sessionId, SSID và MAC/IP do request khai báo. Sau đó route ghi attendance registration, interval và status PRESENT.

Luồng Portal chính trong flow-runtime.ts có gửi token; đó chỉ là bảo vệ phía client. Bất kỳ caller nào cũng có thể gọi trực tiếp endpoint và tự khai MAC/SSID/answers. Tác động xác nhận được là giả mạo dữ liệu điểm danh và làm bẩn báo cáo; chưa có bằng chứng chỉ riêng lỗi này tự cấp Internet, vì /api/connect của UniFi còn xác minh nguồn và association.

**Hành động:** bắt buộc token có chữ ký, khớp mac/ssid/apMac/site/session, kiểm tra hạn và policy reset; đối chiếu IP nguồn đã được proxy niêm phong với DHCP lease bằng assertPortalRequestSource; chỉ ghi PRESENT sau khi xác nhận yêu cầu thuộc thiết bị đang tham gia đúng WLAN. Kiểm tra lại trong transaction ngay trước ghi dữ liệu.

### P1 — Dữ liệu form điểm danh thiếu giới hạn và kiểm tra server-side đầy đủ

Endpoint nhận req.json() không có giới hạn body, chỉ kiểm tra object và field bắt buộc rồi lưu toàn bộ answers. Mã không kiểm tra field ID có nằm trong schema xuất bản hay không, giới hạn độ dài, kiểu dữ liệu, giá trị option, MAC hợp lệ hoặc độ dài identity. Điều này cho phép ghi dữ liệu tùy ý và có thể tạo tải lớn lên DB.

**Hành động:** đặt giới hạn body 16 KiB; xác thực từng trường theo schema xuất bản; giới hạn ký tự cho display name/identity và bỏ field thừa. Giữ payload PII khỏi log.

### P2 — Khóa ký Portal có fallback công khai

runtime.ts dùng chuỗi mặc định change-me-in-production nếu JWT_SECRET trống. auth.ts lại từ chối chính giá trị fallback này. Cấu hình cục bộ hiện có JWT_SECRET, nên rà soát tĩnh không chứng minh backend hiện đang dùng khóa mặc định; khác biệt này vẫn có thể khiến Portal ký token với khóa công khai trong deployment thiếu biến môi trường.

**Hành động:** dùng chung helper đọc secret fail-closed cho cả auth và portal signer; kiểm tra cấu hình ở startup backend; test rằng thiếu secret hoặc secret mặc định làm request dừng với lỗi rõ ràng.

### P2 — Redirect ngoài miền từ tham số request ở nhánh legacy

Nhánh legacy trong [connect/route.ts](../../src/app/api/connect/route.ts#L67) nhận redirectUrl, trial và link-login từ query/form. normalizeRedirectUrl chỉ loại protocol khác HTTP/HTTPS, không giới hạn host. Khi nhánh MikroTik legacy được sử dụng, người gọi có thể khiến Portal redirect tới host ngoài do họ chọn. Nhánh UniFi có signed session dùng redirectUrl của campaign nên không bị đi qua cùng đường đó.

**Hành động:** tại request boundary, chỉ dùng đích campaign lưu trong DB hoặc URL login do router đáng tin cậy cung cấp và đã kiểm tra đúng origin; bỏ override redirectUrl từ client công khai. Không siết helper dùng chung theo cách làm hỏng redirect do admin cấu hình.

### P2 — Trang chờ Portal không có trạng thái nhìn thấy trên mobile

[portal/page.tsx](../../src/app/portal/page.tsx#L70) lặp lại yêu cầu khi AP chưa xác nhận association. Trong khi loading là true, nó chỉ render nội dung dành cho trình đọc màn hình; màn hình mobile nhìn thấy khoảng trống trong lúc đợi. Trang lỗi sau timeout có nút thử lại, nhưng trạng thái chờ trước đó thiếu chỉ báo tiến trình và đường khôi phục rõ ràng.

**Hành động:** render màn hình chờ có nhãn tiếng Việt, trạng thái có thể đọc bằng screen reader, nút thử lại và link mở Portal sau timeout. Không tự gửi grant hoặc giả thành công.

## Flow WiFi phòng họp

AttendanceSessionForm lưu cấu hình buổi họp; runMeetingWifiTick mỗi 5 giây chỉ lấy phiên READY/ACTIVE, bật cờ manageRoomWifi/attendanceEnabled và chưa hết giờ. Worker lưu snapshot sở hữu, kiểm tra Portal đã sẵn sàng, cấu hình WLAN theo AP group, chờ VAP thực trên hai AP phòng họp và chỉ tắt NXBST-2026 trên hai AP bị giới hạn. Cuối phiên, nó khôi phục cấu hình và đưa session của meeting vào durable cleanup. Luồng attendee tạo virtual campaign meeting_<id> rồi chạy qua cùng portal/token/timed-guest lifecycle.

Các ranh giới chính: [meeting-wifi-worker.ts](../../src/lib/attendance/meeting-wifi-worker.ts#L28), [meeting-wifi-unifi.ts](../../src/lib/attendance/meeting-wifi-unifi.ts#L13), [meeting-wifi-policy.ts](../../src/lib/attendance/meeting-wifi-policy.ts#L1), [meeting-campaign.ts](../../src/lib/attendance/meeting-campaign.ts#L47), [runtime.ts](../../src/lib/attendance/runtime.ts#L57), [meeting-access-renewal.ts](../../src/lib/attendance/meeting-access-renewal.ts#L23).

Không thấy đoạn nào trong worker này tự chuyển đổi cả site hoặc đổi lịch reset 13:30. Các guard có tác dụng: WLAN ID chính xác, AP group/snapshot, Portal ownership, lease worker, prepared/active/restoring, readback VAP và trạng thái stale chuyển thành blocked. Lỗ hổng điểm danh nêu trên vẫn ảnh hưởng chính flow meeting vì endpoint ghi PRESENT nằm phía sau attendance gate.

Ghi chú vận hành ngày 11/11 nói canary đã thấy Controller phát VAP trên AP phòng họp và cấu hình NXBST-2026 giữ nguyên ngoài AP được chỉ định; cùng tài liệu nói lượt thử vật lý Portal → điểm danh → Internet → roaming còn chờ người vận hành. Ưu tiên hoàn tất một lượt điện thoại thật trong đúng phòng trước khi quảng bá flow này là đã nghiệm thu.

## Kế hoạch khắc phục được tách riêng

- [Kế hoạch reset phiên và phục hồi mobile](../superpowers/plans/2026-11-11-hotspot-reset-mobile-recovery.md)
- [Kế hoạch bảo vệ điểm danh và flow phòng họp](../superpowers/plans/2026-11-11-meeting-attendance-security.md)
- [Kế hoạch hardening secret và redirect Portal](../superpowers/plans/2026-11-11-portal-security-hardening.md)

## Thứ tự làm trước lượt reset tiếp theo

1. Xử lý credential trong .env.backup và thống nhất cách xoay JWT secret.
2. Sửa API điểm danh để không nhận request thiếu token/source proof.
3. Bổ sung trạng thái chờ Portal nhìn thấy được trên điện thoại và hiển thị đường mở lại Portal.
4. Hoàn tất thử một điện thoại thật tại phòng họp và ít nhất một iPhone/Android thật sau reset theo MAC; giữ DHCP lease trong thử nghiệm.
5. Sau 13:30, đối chiếu worker status, AP/native grant, station/AP association, DHCP binding, /api/captive và kết quả trên chính các máy báo lỗi. Chỉ mở rộng canary khi các trạng thái này khớp.
