# Portal performance và cờ 802.11r — 05/11/2026

## Nguyên nhân và thay đổi

Portal sử dụng `<img>` trực tiếp cho logo, ảnh nội dung, announcement và tải cả nguồn của slide ẩn. Chỉ các nền preset đã có bản WebP trước đợt này. Tối ưu mới giữ nguyên file gốc và dữ liệu CMS, phục vụ bản resize/nén qua Next Image Optimizer cùng hostname:

- Ảnh raster local trong `/nxb-templates/` và `/api/media/images/`: quality 75, responsive widths giới hạn 384/640/750/1080/1920. WebP được thương lượng theo Accept của trình duyệt; không ép WebP cho máy không hỗ trợ.
- `srcSet`/`sizes`, giải mã bất đồng bộ; nguồn gốc được phục hồi nếu optimizer không phục vụ được.
- Không proxy ảnh ngoài, URL có query/token, SVG, GIF động, video hay đường API tùy ý. Không thay/xóa file upload gốc. Không thêm cache dữ liệu xác thực.
- Slide chưa xem chưa được gán src; ảnh hiện tại tải ngay, slide đã xem được giữ lại để transition không bị trắng.
- Tối ưu cả ảnh announcement trước landing page, nền, poster và logo. Video nội dung dùng preload metadata; gate đang phát giữ hành vi và âm thanh hiện hữu, không transcode hoặc bỏ điều kiện xem video.
- Caddy thêm `encode zstd gzip`, không thay cache-control của trạng thái phiên hoặc CAPPORT. Next vốn đã gzip được một số HTML, nên không coi đây là lợi ích mới cho mọi response.

### Đăng nhập controller

`inspectUnifiPortal` đọc WLAN/station/settings song song. Client mới chưa có cookie gửi ba request, nhận 401, rồi mỗi request có thể xóa cache và login lại. Kiểm thử tái hiện ba lần login và ba request không có cookie.

`hotspotClient` hiện chia sẻ một Promise chuẩn bị login cho các `siteRequest` của cùng client. Dùng session cache controller có sẵn thông qua `login()`; sau đó mới chạy các truy vấn song song. Đây là cache handshake quản trị controller, không phải cache quyền truy cập WiFi của khách. Không bỏ fresh association/AP authorization readback, thời hạn native, reset epoch, exemption hay MAC lease.

Kiểm thử mới: ba truy vấn chỉ cần một login + ba read (4 request), không có ba vòng 401. Khi cookie hết hạn thực sự, cơ chế 401/relogin hiện hữu vẫn xử lý.

## 802.11r

Theo yêu cầu, đã gửi duy nhất `fast_roaming_enabled=true` cho NXBST-2026 qua legacy WLAN API và đọc lại đúng `true`. Không đổi mật khẩu, PMF hay security; NXBST-2026 vẫn là `open` + External Portal. Các SSID khác và radio T11 giữ nguyên trong đợt này.

**Giới hạn thực tế:** T3-302 và T3-303 đã báo nhận config mới nhưng không có trường FT/fast-roaming/mobility-domain trong system.cfg ở lượt đọc SSH có xác minh fingerprint/MAC. Cờ lưu `true` không chứng minh FT được quảng bá hoặc được khách thương lượng. Với SSID mở này, chưa thể tuyên bố 802.11r hoạt động thực tế; chưa có packet capture/walking test. Không tự chuyển mạng sang WPA2/WPA3/OWE để ép FT vì việc đó thay đổi cách người dùng kết nối.

Tham khảo [Ubiquiti về các tùy chọn SSID và Fast Roaming](https://help.ui.com/hc/en-us/articles/32065480092951-UniFi-WiFi-SSID-and-AP-Settings-Overview). Giữ BSS Transition, Assistant -75 và cấu hình radio của đợt trước; cần xác minh mobility domain/FT AKM từ beacon và handoff từ thiết bị thật nếu tiếp tục triển khai FT.

## Phạm vi mã nguồn

- `src/lib/portal-images.ts`: quy tắc và fallback ảnh.
- `src/components/renderer/PortalRenderer.tsx`: ảnh/logo/slider, preload video nội dung.
- `src/components/renderer/DocumentRenderer.tsx`: nền responsive.
- `src/components/renderer/FlowGate.tsx`: announcement và poster.
- `src/lib/network/campaign-hotspot.ts`: chuẩn bị login controller một lần mỗi client instance.
- `deploy/Caddyfile.wifi-domain`: HTTP compression.
- Tests: `portal-image-performance`, `unifi-login-performance`; bổ sung login vào mocks của ba suite hotspot để phản ánh interface thật.

Không có DDL migration hoặc cập nhật layout/template trong database. Bản vá tiếp nối image `wifimarketing:reset-capport-20261105`, giữ các sửa lỗi reset/CAPPORT trước đó.

## Đo lường

Ảnh `trien-lam-hero-portrait.jpg` gốc 120.553 byte; bản mobile 750px WebP 36.530 byte: giảm khoảng 69,7%. Đây là đo một ảnh, không phải toàn bộ traffic. Lần tạo ảnh cold cache cần xử lý Sharp; cache các lượt sau mới tránh được công đoạn đó. Không hứa mọi request cold sẽ nhanh hơn request ảnh gốc trên LAN.

Baseline Chromium mobile 390×844 DPR2 với layout preset thật và API fixture (không cấp Internet cho thiết bị): logo 153.991 byte + hero announcement 120.553 byte + nền 113.494 byte = 388.038 byte ảnh. Cách đo này kiểm chứng giao diện/tài nguyên, không đại diện kết nối captive thực tế của iPhone.

API baseline lấy một phiên ordinary đã active có native deadline hợp lệ, ba lượt `/api/portal`: 3.788 / 4.956 / 4.954 ms; verified bypass và giữ nguyên authorizedAt/expiresAt. Đây là đường khôi phục phiên còn hạn, không phải cấp quyền lần đầu.

## Rollback

Backup riêng `.tmp/portal-perf-20261105/` mode 700, file 600; không đưa credentials/session vào Git. Image cũ vẫn giữ.

- App: đổi APP_IMAGE về `wifimarketing:reset-capport-20261105`, recreate backend/frontend với `docker compose -f docker-compose.yml -f compose.wifi-domain.yml up -d --no-deps backend frontend`. Không xóa volume.
- Compression: khôi phục `Caddyfile.before`, validate với cert mount rồi restart riêng proxy. Wildcard SSL vẫn giữ vì baseline đã dùng chứng chỉ này.
- Cờ 802.11r: khôi phục đúng `fast_roaming_enabled` từ `wlan-before.json` (false trong snapshot), có kiểm tra drift và giữ lease `campaign-hotspot:lock`. Không khôi phục toàn WLAN hoặc radio vì có thể ghi đè cấu hình của đợt khác.
- Ảnh gốc và CMS không thay đổi nên không cần restore media/database. CAPPORT vẫn disabled; không thay MikroTik/DNS/DHCP/Option114.

## Kết quả cuối và triển khai

- **938 tests passed, 7 skipped** (111 file passed, 1 skipped). Giữ cùng tám loại trừ lỗi/diagnostic đã có ở đợt trước: monitor-collector, monitor-dashboard-api, monitor-events-window, network-adapters, presets-create, attendance-routes, meeting-template-activation, live-runtime-check. Không tuyên bố toàn repository xanh.
- TypeScript `--noEmit --incremental false` và production build đạt. Hash năm source file trong image review trùng workspace. Regression tests đã thấy đỏ trước sửa cho request login trùng, nguồn ảnh tối ưu và announcement; slider không tải nguồn ẩn có test riêng.
- Caddy validate với certificate mount và capabilities giống production đạt; HTTP compression được nạp khi restart proxy.
- Image **wifimarketing:portal-performance-20261105**, manifest `sha256:b459e2bd5f56df19b9827d835b5587124584833555ce8712dab323a8aaf8eb82`. Backend/frontend khởi động **15:46:05 UTC / 22:46:05 Việt Nam**. Không sửa controller application, firmware, DHCP, DNS hoặc RouterOS.
- Chromium mobile trên production, dùng cùng API fixture/layout: tổng ảnh **84.722 byte**, giảm **78,2%** so với 388.038 byte. Cả logo và ảnh hiển thị complete, tất cả request ảnh 200. Có ảnh chụp trước/sau và JSON request trong thư mục private.
- API mở lại phiên còn hạn sau deploy: **4.384 / 463 / 499 ms**; vẫn bypass đúng và giữ nguyên authorizedAt/expiresAt. Lượt đầu cold ngay sau khởi động còn chậm. Không lấy số đo này để cam kết mọi lần cấp quyền mới đều dưới một giây.
- Portal/admin 200, TLS verify 0. CAPPORT vẫn 503 do chưa bật, không lén thay điều kiện trust/Option114 từ đợt trước.
- Chưa thử cấp quyền lần đầu và đi bộ chuyển AP trên iPhone sau rollout. Tám AP bị SSH host pin mismatch ở đợt audit trước chưa được xoay khóa trong tác vụ này; các lượt cần xác minh AP trên nhóm đó có thể vẫn bị chặn. Không bỏ xác minh khóa để tăng tốc.
- Bản vá runtime/config: [outputs/portal-performance-20261105.patch](../outputs/portal-performance-20261105.patch). Bản gốc media giữ nguyên nên rollback không cần khôi phục ảnh.

Cập nhật sau đó: đã đối chiếu và sửa pin tám AP hành lang, thêm DNS nội bộ cho Portal; xem [audit latency/roaming](latency-roaming-audit-2026-11-05.md). Các số liệu lỗi pin phía trên là lịch sử trước lần sửa này.
