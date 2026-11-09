# CAPPORT API và DHCP Option 114 — triển khai 06/11/2026

Đã bật production lúc **00:31–00:36 ngày 06/11/2026, giờ Việt Nam** (17:31–17:36 UTC ngày 05/11). Người quản trị xác nhận hệ thống WiFi độc lập và yêu cầu áp dụng Option 114 cho DHCP của hệ thống. Không thay VLAN, bridge, pool, gateway, DNS, lease time, SSID hay cấu hình radio/AP trong lần triển khai này.

## Cấu hình đã áp dụng

- API: **`https://wifi.nxbctqg.net/api/captive`**; Option 114 trỏ API, không trỏ `/portal`.
- MikroTik RouterOS 7.24.5, DHCP `dhcp-lan`, network `192.168.0.0/22`: thêm `dhcp-option=nxb-capport-114` vào network vốn chưa có custom option.
- Option `nxb-capport-114`, code `114`, `force=no`. Giá trị là ASCII URI HTTPS, raw hex `68747470733a2f2f776966692e6e7862637471672e6e65742f6170692f63617074697665`, không có ký tự NUL.
- Chỉ gửi 114 khi client yêu cầu mã này trong Parameter Request List; client cũ tiếp tục cơ chế captive probe hiện có.
- Option 43 `0104c0a801fd`, option set `nxb-unifi-discovery` và matcher vendor `ubnt` giữ nguyên.
- Bật `CAPPORT_ENABLED=true`, `CAPPORT_SOURCE_PRESERVED=true`, CIDR `192.168.0.0/22`, DHCP server `dhcp-lan`; loại trừ gateway/router/server `192.168.0.1,192.168.0.2,192.168.1.1,192.168.1.253`.
- Tạo proxy token ngẫu nhiên 256 bit, chỉ lưu trong `.env` quyền 0600; không đưa vào tài liệu/Git. Recreate backend, frontend và Caddy để nhận cùng token. Giữ image ứng dụng `wifimarketing:portal-performance-20261105`; không cần sửa hoặc build lại mã ứng dụng trong lần bật tính năng này.
- DNS nội bộ tiếp tục trả `192.168.1.253` cho `wifi.nxbctqg.net`; HTTPS dùng chứng chỉ wildcard đã cài. Đường LAN này giữ IP nguồn client; hairpin/public NAT xóa IP nguồn không được dùng làm bằng chứng danh tính.

## Trạng thái API và giới hạn phạm vi

API xác minh nguồn do Caddy niêm phong bằng secret, lease DHCP đang bound, client UniFi còn mới và association thực tế trên AP có SSH host key đã pin. Không tin IP/MAC trong query, `X-Forwarded-For` hoặc cookie do client tự gửi.

Với client thuộc WLAN chiến dịch do ứng dụng quản lý:

- Chưa xác thực/hết phiên: `captive: true`, `user-portal-url` trỏ portal web với đúng ngữ cảnh client đã được xác minh.
- Đang có phiên hợp lệ và cả UniFi/AP còn cấp quyền: `captive: false`, `seconds-remaining` bị giới hạn bởi deadline Portal và native grant UniFi.
- GET không tạo/gia hạn session hoặc cấp quyền Internet.
- `Content-Type: application/captive+json`; `Cache-Control: private, no-store, no-cache, max-age=0, must-revalidate`.
- Không đủ bằng chứng, controller/AP/DHCP lỗi, nguồn là hạ tầng, hoặc WLAN ngoài phạm vi chiến dịch: **503 + Retry-After: 5**, không đoán `captive:false` hay lấy trạng thái máy khác.

Option 114 hiện quảng bá ở network DHCP nói trên; API vẫn chỉ xác định captivity của các WLAN chiến dịch do ứng dụng quản lý. Ví dụ SSID quản trị không có chiến dịch không bị API ép đăng nhập: nó nhận lỗi không xác định và dùng cơ chế nhận diện mạng sẵn có. Theo [RFC 8908 §5](https://www.rfc-editor.org/rfc/rfc8908.html#section-5), khi API không cung cấp nội dung hợp lệ, client nên giữ nội dung hợp lệ gần nhất hoặc dùng cơ chế cũ nếu chưa từng có. Không triển khai phân loại SSID bằng MAC client tự khai báo trong DHCP.

## Kiểm tra đã thực hiện

1. **39 automated tests / 4 suite đạt**: `capport.test.ts`, `capport-evidence.test.ts`, `capport-unifi-transport.test.ts`, `capport-mikrotik-transport.test.ts`. Bao gồm trạng thái phiên/reset, bằng chứng danh tính, timeout và lỗi transport.
2. Sau khi bật production, kiểm tra HTTP nội bộ có header niêm phong hợp lệ, sử dụng bằng chứng client thật: client được cấp quyền trả **200 / captive:false**, còn **1536 giây** tại thời điểm đo, khoảng **1457 ms**; client chưa cấp quyền trả **200 / captive:true**, khoảng **518 ms**. Ledger trước/sau GET bằng nhau. Đây là request chẩn đoán từ operator, **không phải HTTP phát sinh trực tiếp từ điện thoại**.
3. Request qua HTTPS public giả IP/MAC/header trả **503**; gọi backend thiếu secret cũng trả **503**. Không lộ trạng thái client được giả danh.
4. HTTPS LAN xác minh chứng chỉ thành công (`ssl_verify_result=0`); `/portal` trả **200**, khoảng **90 ms** trong lần đo này. Gọi `/api/captive` từ chính server bị **503 có chủ đích**, vì IP server nằm trong danh sách hạ tầng, không phải danh tính khách WiFi.
5. **Kiểm tra DHCP trên dây** bằng DHCPINFORM từ chính IP/MAC hiện hữu của server tới gateway; không xin địa chỉ mới, không đổi interface hoặc lease của ai:
   - PRL có 114 → DHCP ACK chứa chính xác URI API.
   - PRL không có 114 → ACK không ép gửi 114.
   - Vendor `ubnt`, PRL có 43 và 114 → ACK đồng thời giữ Option 43 `0104c0a801fd` và gửi đúng URI 114.
   - Các ACK không có lease allocation; `yiaddr=0.0.0.0`. Đây là kiểm tra DHCPINFORM, chưa phải DORA từ điện thoại.
6. Chạy lại tác vụ cấu hình không tạo option trùng hoặc đổi cấu hình đã đúng; readback xác nhận Option 43, option sets, matcher, DHCP server và các trường network khác không thay đổi.
7. Backend/frontend/proxy chạy lại bình thường. Hotspot worker báo site sẵn sàng, `portalDnsFailures=0`, `portalSetupFailures=0`. Worker vẫn có cảnh báo cũ (`blockedOwnership=1`; session worker `waiting=6`, `blocked=11`, `failed=0` tại lần đọc); không coi đây là chứng nhận toàn bộ hệ thống không còn vấn đề.

Bằng chứng và bản sao `.env` trước thay đổi nằm trong **`.tmp/capport-rollout-20261106/`**, thư mục 0700, các file chứa cấu hình/dữ liệu nhạy cảm 0600. Không đưa thư mục này vào Git hoặc gửi cho khách.

## Kiểm tra thực tế khi có mặt tại cơ quan

1. Dùng iPhone/Android đã lưu `NXBST-2026`, bật Auto-Join/Auto-Login. Khi quay lại vùng phủ, kiểm tra máy có tự liên kết WiFi rồi nhận popup không.
2. Option 114 có hiệu lực khi máy nhận DHCP phản hồi mới. Lease cũ đang tồn tại không tự được cập nhật option chỉ vì server thay cấu hình. Không cần Forget toàn bộ mạng; có thể ngắt/kết nối lại riêng một máy để kiểm tra DHCP mới.
3. Trước xác thực, mở `https://wifi.nxbctqg.net/api/captive`: mong đợi `captive:true` và URL portal đúng. Bấm Kết nối, Internet hoạt động rồi API trả `captive:false`, thời gian còn lại giảm dần.
4. Chuyển AP khi chưa hết phiên: mong đợi giữ phiên, không bị yêu cầu đồng ý lại; API không gia hạn deadline.
5. Kiểm tra Reset/mốc 00:59 và 13:00 trên một client thử: quyền cũ được thu hồi, API trở lại `captive:true`, đăng nhập lại thành công. Popup và thời điểm OS hỏi lại API phải được quan sát trên máy thật.

**Chưa xác nhận popup thực tế sau triển khai**, vì người quản trị đang ngoài cơ quan. Option 114 hỗ trợ phát hiện sau khi thiết bị đã kết nối WiFi; nó không bật Auto-Join từ xa, không tự lưu SSID chưa biết và không bảo đảm OS luôn mở cửa sổ ngay khi chỉ nhìn thấy sóng. Apple và Android có cơ chế quyết định giao diện riêng. Tham khảo [Apple CAPPORT](https://developer.apple.com/news/?id=q78sq5rv), [Android captive portal API](https://developer.android.com/about/versions/11/features/captive-portal), [RFC 8910](https://www.rfc-editor.org/rfc/rfc8910.html).

## Lệnh kiểm tra RouterOS 7

```routeros
/ip dhcp-server option print detail where code=114
/ip dhcp-server network print detail where address="192.168.0.0/22"
/ip dhcp-server option print detail where code=43
/ip dhcp-server option sets print detail
/ip dhcp-server matcher print detail
/ip dns static print detail where name="wifi.nxbctqg.net"
/ip dhcp-server print detail where name="dhcp-lan"
```

`force=no` có thể bị lược bỏ khỏi readback REST vì là giá trị mặc định; kiểm tra trên dây đã xác nhận không ép gửi cho client không yêu cầu. Tài liệu cấu hình option và độ ưu tiên: [MikroTik DHCP Options](https://help.mikrotik.com/docs/spaces/ROS/pages/24805500/DHCP#DHCP-DHCPOptions).

## Rollback

Gỡ quảng bá DHCP **trước** khi tắt API. Baseline của đúng network này là `dhcp-option=""`; nếu quản trị viên đã thêm option khác sau lần triển khai, chỉ gỡ tên `nxb-capport-114`, giữ những option mới đó.

```routeros
/ip dhcp-server network set [find where address="192.168.0.0/22"] dhcp-option=""
/ip dhcp-server option remove [find where name="nxb-capport-114" and code=114]
```

Không xóa Option 43/option set/matcher. Client đã nhận URI vẫn có thể tiếp tục hỏi API tới DHCP lần sau; vì vậy rollback thông thường chỉ cần ngừng quảng bá và **giữ API đang chạy**. Nếu cần tắt API khẩn cấp, đặt `CAPPORT_ENABLED=false` trong `.env`, sau đó:

```bash
docker compose -f docker-compose.yml -f compose.wifi-domain.yml up -d --no-deps --force-recreate backend frontend wifi-domain-proxy
```

Không cần rollback database, không migration. Không khôi phục toàn bộ `.env` cũ nếu đã có thay đổi hợp lệ khác sau lần triển khai.
