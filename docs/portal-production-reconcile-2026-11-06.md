# Đối soát phiên và hai đường nhận diện Portal

## Phạm vi được chấp thuận

Giữ API captive qua HTTPS và chuyển hướng HTTP để mở Portal. Không tắt/bật toàn SSID NXBST-2026. Không can thiệp HTTPS của website bên ngoài, không bỏ xác minh chứng thư và không tự cấp quyền cho thiết bị chỉ vì nó gọi API trạng thái.

Ảnh Highlands chỉ chứng minh trang trong ảnh đang mở qua HTTP; không chứng minh cấu trúc xác thực hoặc chính sách TLS toàn hệ thống đó.

## Bằng chứng sự cố

Sau các lượt thành công trên .51/.111, lượt .51 lúc 12:05 vẫn No Internet và không tự hiện Portal. UniFi không còn native grant và MAC không bị block; AP còn association NXBST-2026. Caddy không ghi nhận API/Portal từ .51 trong thời gian lỗi. Người dùng xác nhận không có popup. Một lần được cấp quyền lại khoảng 12:09 không có xác nhận thao tác phía điện thoại, vì vậy không dùng làm bằng chứng tự popup.

Trace lượt 12:14 cho thấy thiết bị có association mới trước khi worker hoàn tất pulse. Pulse hoàn tất lúc 12:15:23 nhưng worker vẫn pending/waiting. Mã cũ chỉ so uptime ngay trước/sau mỗi lần đối soát; khi lần đầu lỗi hoặc AP cập nhật chậm, lần retry lại so hai uptime của cùng association mới, không còn bằng chứng về association cũ. Trạng thái `completed` của pulse không đồng nghĩa đã phát hiện lần nối mới, càng không phải bằng chứng popup.

Thử riêng .51 theo thứ tự chặn trước → thu hồi/đối soát → mở lại 10 giây: 12:25:53 block, 12:25:55 xác nhận rời AP, 12:26:03 unblock. Sau đó log có API 12:26:09, Portal 12:26:10 và Connect HTTP 200 lúc 12:26:16. Tuy nhiên người dùng trả lời **chưa được**; không tuyên bố đã giải quyết dựa vào log. Native revoke readback có độ trễ: một lượt trước đó phải hủy vì readback ban đầu còn grant.

## Bản vá

1. Lưu AP MAC, thời điểm quan sát và uptime association gốc vào ý định pulse theo thế hệ phiên. Khi retry, so thời điểm bắt đầu association hiện tại với bằng chứng gốc; không block/kick lại chỉ vì hai uptime mới cùng tăng.
2. Native revoke readback thử tối đa 5 lần, cách 500 ms. Chỉ đối soát thành công khi không còn active grant; không chuyển thành success trên timeout.
3. Giữ khóa MAC và các kiểm tra thế hệ phiên, grant mới, exemption, SSID/WLAN, AP pin hiện hữu.
4. Có mã thử nghiệm thu hồi bên trong cửa sổ block 10 giây, nhưng **không bật toàn hệ thống**: `UNIFI_PORTAL_RESET_ATOMIC_MACS` mặc định rỗng. Đây chưa phải biện pháp được kiểm chứng popup ổn định. Recovery vẫn mở lại chặn do hệ thống tạo kể cả khi tính năng thử nghiệm tắt.
5. Luồng pulse sau thu hồi đang có dùng khoảng ngắt 10 giây theo yêu cầu gần nhất. Chỉ phiên hết hạn/reset thuộc phạm vi kích hoạt mới đi vào; không tạo reset hàng loạt khi triển khai.

Không cần migration database: thêm bằng chứng optional trong JSON SystemSetting. Các intent cũ vẫn đọc được. Bản ghi không có bằng chứng gốc không được suy diễn thành công theo uptime gốc.

## HTTP và HTTPS

Trước bản vá, HTTP entry cổng 80 chỉ nhận `/guest/s/:site/` và trả 404 tại `/`. Bổ sung các đường `/`, `/portal`, `/hotspot-detect.html`, `/generate_204`, `/connecttest.txt`, `/ncsi.txt` để chuyển 302 không cache tới **https://wifi.nxbctqg.net/wifi**. Không chuyển `/admin` hoặc đường tùy ý, không dùng Host/query để chọn máy chủ đích.

Trang `/wifi` gọi đúng `/api/captive` cùng origin qua HTTPS, không chuyển tiếp MAC/IP từ query. API sử dụng nguồn transport được proxy đóng dấu và bằng chứng mạng hiện hữu. Chỉ chấp nhận `user-portal-url` HTTPS cùng origin, đúng path `/portal`; giữ nguyên tham số mẫu/kết nối do API đã xác định. Lỗi nhận diện có retry giới hạn và nút mở lại, không redirect vòng lặp hoặc cấp Internet giả.

Callback UniFi HTTP cũ tiếp tục giữ `id/ap/ssid` tới HTTPS callback và được backend xác minh độc lập. Đây vẫn là đường fallback cho thiết bị không hỗ trợ Option 114.

Mở ứng dụng hay website HTTPS bất kỳ không bảo đảm popup. Hệ điều hành quyết định thời điểm kiểm tra captive; không chặn/giả mạo HTTPS để ép chuyển hướng.

## Cấu hình mạng giữ nguyên

Audit lúc 13:41: Controller custom external portal bật, custom_ip=192.168.1.253; DNS nội bộ wifi.nxbctqg.net → 192.168.1.253; public HTTPS NAT/hairpin đang có. Không có public TCP80 NAT riêng tới Portal; cửa HTTP mới phục vụ LAN qua DNS nội bộ và callback AP. Không mở cổng quản trị Router ra ngoài.

Option 114 vẫn là pilot theo Client ID e2:d7:1e:a5:60:95, chưa mở toàn DHCP. Option 43 giữ nguyên. API được giữ hoạt động; việc quảng bá 114 toàn mạng cần kiểm thử riêng đường nhận diện ở lúc join. Không gọi pilot thành rollout toàn bộ Option 114.

## Kiểm thử và rollback

Các kiểm thử mới thất bại trước sửa: giữ revoke trong cửa block, readback trễ, HTTP discovery và xác thực URL API. Các suite session/roaming/CAPPORT/AP/HTTP chạy lại; ghi số kiểm thử, build và deployment bên dưới.

Rollback về `wifimarketing:reset-pulse-20261106` chỉ sau khi recovery đã mở hết intent blocking. Giữ bản ghi JSON và dữ liệu phiên; không xóa lease hoặc restore DB. HTTP entry có thể khôi phục script trước triển khai và restart riêng hotspot-entry. Không restart Controller/MikroTik/AP.

## Nguồn chuẩn

- RFC 8908: https://www.rfc-editor.org/rfc/rfc8908.html
- Apple CAPPORT: https://developer.apple.com/news/?id=q78sq5rv

## Kết quả triển khai production

Triển khai ngày 06/11/2026 khoảng 13:58–14:00 giờ Việt Nam. Backend và frontend đã chạy image `wifimarketing:portal-reconcile-v2-20261106`; manifest list `sha256:dbb7d68b298d826a3991650acfce83ed973c3ede88918a5668c04f8679593a38`. SHA-256 của năm file chính trong image khớp mã nguồn host. Restart riêng HTTP entry sau khi HTTPS `/wifi` và `/portal` đều trả 200. Không restart Controller, MikroTik hoặc AP; không tạo reset thiết bị trong lượt triển khai này.

- 331 kiểm thử thuộc 18 suite đạt; TypeScript kiểm tra không lỗi. Một kiểm thử transport có timeout khi chạy đồng thời với build nặng; chạy riêng và chạy lại toàn bộ với hai worker đều đạt.
- HTTP nội bộ: sáu đường discovery trả 302 tới HTTPS `/wifi`, có `Cache-Control: no-store`; `/admin` trả 404; `/health` trả 200; callback UniFi vẫn giữ đường chuyển hướng cũ.
- Browser smoke trên Chromium với viewport 390×844 đạt: mở đúng Portal từ API, bỏ query danh tính do người dùng nhập ở HTTP entry, từ chối URL khác origin, giới hạn bốn lượt thử và hiển thị nút thử lại. Kiểm tra navigation còn vô hiệu hóa `AbortSignal.any/timeout` để kiểm tra đường tương thích. Phản hồi API trong browser smoke được mô phỏng, không dùng kết quả đó để tuyên bố iPhone thật đã tự popup.
- API HTTPS được kiểm tra bằng chứng thư hợp lệ, trả `application/captive+json` và header không cache. Request từ máy chủ không có danh tính khách trả 503; không giả lập danh tính query để biến thành phiên hợp lệ.
- Trước cập nhật: 48 phiên ledger active, 45 native grant, không MAC bị block. Sau cập nhật: 51 phiên active, 48 native grant; **giữ đủ 45 grant ban đầu**, không grant nào bị xóa. Không có pulse intent ở trạng thái blocking.

`UNIFI_PORTAL_RESET_ATOMIC_MACS` vẫn không bật toàn mạng. Option 114 vẫn pilot một thiết bị, không thay đổi DHCP/NAT/firewall. Mốc 13:00 ngày này đã qua trước triển khai; bản vá dùng cho đối soát tiếp theo theo chính sách hiện hữu, không tuyên bố đã kiểm chứng một lượt reset toàn mạng 13:00 bằng bản mới.

Chưa có thử nghiệm iPhone thực tế sau bản build này. Nếu chưa tự popup, trong khi giữ WiFi có thể mở `http://wifi.nxbctqg.net/`; đường này đi qua nhận diện phía server để mở đúng mẫu Portal. Không cần mở trực tiếp JSON API để bấm kết nối. Popup native và việc tự mở khi dùng ứng dụng HTTPS vẫn do hệ điều hành quyết định.

Rollback: đặt `APP_IMAGE=wifimarketing:reset-pulse-20261106`, chạy `docker compose -f docker-compose.yml -f compose.wifi-domain.yml up -d --no-deps backend frontend`. Trước rollback phải kiểm tra/recover hết intent blocking. Khôi phục bản `deploy/hotspot-entry.mjs` trước triển khai rồi restart riêng `wifi-marketing-hotspot-entry` nếu cần rollback HTTP entry. Không rollback database hoặc xóa phiên/DHCP lease.

## Thử thực tế IP 192.168.2.51 sau triển khai

IP mới thuộc MAC `3a:10:9b:c5:37:d7`, khác MAC thử cũ `.1.51`. Đã xác minh DHCP bound và NXBST-2026 đang authorized trước khi đưa riêng phiên này vào worker expiry lúc 14:34:59. Không xóa DHCP lease. Pulse kết thúc, đọc lại Controller `blocked=false`.

Người dùng xác nhận tự mở Portal nhưng kẹt 93%, phải thoát/mở thủ công mới xác thực được. Access log xác nhận Portal/API Portal lúc 14:35:18–22, sau đó 13 lượt `/api/connect` trả 202 từ 14:35:25 đến 14:36:07. Sau khi mở lại Portal thủ công lúc 14:39:23, `/api/connect` trả 200 lúc 14:39:27, duration khoảng 1,24 giây. Ledger/native grant hiện active. Không coi hoàn tất pulse hoặc 200 sau thao tác thủ công là bằng chứng luồng tự động đã hoàn tất.

Chưa xác định được bước con gây pending trong lượt lỗi: log pending hiện tại không phân biệt association/AP readback/native-grant/session-lock. Không có capture AP đồng thời của chính lượt lỗi nên chưa kết luận mca telemetry trễ hay ngữ cảnh AP cũ. Đã chuẩn bị watcher đọc đồng thời Controller, ledger, Redis lock, mca-dump, hostapd station và forwarding ipset riêng máy này cho lượt tái hiện có người dùng quan sát. Không bỏ HTTPS: lượt lỗi đã tải Portal qua TLS và nhận JSON 202; không có bằng chứng TLS là nguyên nhân kẹt xác thực. API CAPPORT tiếp tục cần HTTPS theo RFC 8908.

### Lượt tái hiện có trace đồng thời 14:47

Người dùng xác nhận đang giữ NXBST-2026 và sẵn sàng. Đưa riêng .2.51 vào worker expiry lúc 14:47:22; pulse readback done/blocked=false, giữ lease. Thiết bị tự mở Portal lúc 14:47:50–53; `/api/connect` thành công ngay lượt đầu lúc 14:47:56, duration 1,142 giây. Người dùng xác nhận: “Portal hiện, bấm xong có Internet”.

Trace read-only ghi nhận trước reset mca/hostapd associated và forwarding=true; trong cửa ngắt cả hai mất association, forwarding=false/native grant không còn; sau kết nối và xác thực, ledger active, native grant mới, mca/hostapd có association mới và forwarding=true. Không có reset máy khác trong lượt này. Watcher kết thúc tự động sau 90 giây.

Lượt có trace không tái hiện kẹt 93%, nên chưa đủ chứng cứ kết luận nguyên nhân chính xác của lượt 14:35 hay tuyên bố hết lỗi gián đoạn. Không sửa chính sách xác thực hoặc bỏ HTTPS chỉ dựa vào một lần thành công. Chưa bổ sung bản vá suy đoán vào production trong lượt kiểm tra này.
