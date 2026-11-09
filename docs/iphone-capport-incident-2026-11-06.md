# iPhone không tự mở Portal — 06/11/2026

## Bằng chứng thực tế

Điện thoại được người quản trị xác định bằng MAC `E2:D7:1E:A5:60:95`, IP `192.168.1.51`. Lúc đầu controller và AP HL - T6 đều ghi nhận chưa xác thực; DHCP đang bound. Bắt gói tại server thấy HTTPS đi trực tiếp từ IP điện thoại tới `192.168.1.253:443`, không bị NAT mất nguồn. Người dùng mở API trên điện thoại nhận `captive:true` cùng URL đúng `/portal`, SSID NXBST-2026. Sau đó mở HTTP Apple probe đã hiện Portal (người dùng xác nhận).

Chẩn đoán bằng header niêm phong từ operator cũng trả 200 qua cả frontend relay lẫn backend. Đây là phép kiểm tra operator, không thay thế bằng chứng iPhone tự gọi API khi mới vào mạng. Kiểm tra DNS trên AP trả đúng IP LAN của Portal; pre-authorization cho phép IP LAN/Public Portal. Không thấy bằng chứng phải thay pool DHCP, gateway hoặc mở toàn LAN trước xác thực.

Trước bản sửa, access log ghi nhận 48 lượt `/api/captive` trả 503 và 11 lượt trả 200 trong cửa sổ quan sát. Có các trường hợp không tìm được station duy nhất theo IP ở controller; một trường hợp báo association AP trùng trong lúc chuyển kết nối. Các lần đọc sau đã tìm được station và association hợp lệ. Một số địa chỉ vẫn không có station trên controller ở lần đọc lại; không coi mọi 503 là lỗi giả. Không ghi nhận đủ dữ liệu để khẳng định CAPPORT là nguyên nhân duy nhất làm iOS không hiện popup.

Khoảng 08:39–08:43 Việt Nam, MAC điện thoại đã có native grant và ledger active; AP T2 - 205 xác nhận `authorized=true`. Phiên hết hạn lúc 13:00 theo chính sách; native deadline không vượt deadline Portal. Điện thoại đã chuyển qua nhiều AP. Việc controller ghi nhận cấp quyền không tự chứng minh truy cập Internet đầu cuối; còn chờ người dùng xác nhận phép thử tắt dữ liệu di động và mở trang ngoài.

## Bản sửa

`src/lib/network/capport.ts`: trước đây một lần đọc bằng chứng thất bại lập tức trả 503. Nay tối đa ba lần đọc tuần tự, chờ 150 ms và 350 ms giữa các lượt. Không bắt đầu retry nếu thời gian đã dùng cộng khoảng chờ vượt 2,5 giây. Đây là giới hạn bắt đầu lượt mới, không phải cam kết tổng request dưới 2,5 giây; mỗi lượt vẫn có timeout transport/deadline 15 giây sẵn có.

Mỗi lượt đọc lại toàn bộ bằng chứng DHCP/controller/AP và reset/session fence. Không cache kết quả cấp quyền, không tin query MAC/IP, không suy đoán identity, không tạo hoặc gia hạn grant từ GET. Lỗi kéo dài vẫn trả 503 chung, không lộ trạng thái client khác. Lỗi kiểm tra nguồn/proxy token không được retry và không đọc controller.

`deploy/Caddyfile.wifi-domain`: thêm access log có xoay vòng 5 MiB, giữ hai bản; chỉ giữ đường dẫn, bỏ query, request/response headers. Không log cookie, token hoặc body. IP nguồn vẫn là dữ liệu vận hành: giới hạn quyền truy cập log. Nạp lại cấu hình bằng SIGUSR1 sau khi validate; không ngắt proxy.

`tests/capport.test.ts`: kiểm thử phục hồi sau lỗi join/roam tạm thời, giới hạn retry, không nhân timeout controller chậm, và đọc lại reset mới giữa hai lượt. Không nới điều kiện xác minh danh tính để tăng tỷ lệ 200.

## Kiểm chứng và giới hạn

- 54 tests đạt trong 5 suite: capport, capport-evidence, capport-unifi-transport, capport-mikrotik-transport, unifi-portal-association.
- TypeScript `--noEmit --incremental false` đạt.
- Test hồi quy mới đã thất bại trước sửa (503 thay vì 200; chỉ một lượt đọc thay vì ba), sau đó đạt.
- Không thay UniFi radio/SSID, firewall/NAT, DHCP pool, DNS, Option 43/114 hoặc chính sách miễn xác thực trong lần sửa này.
- Portal mở thủ công đã được xác nhận. Chưa xác nhận lại iPhone tự mở popup sau triển khai. Không tuyên bố xử lý dứt điểm toàn bộ lỗi Auto-Join/CNA; cần quan sát lượt kết nối mới với DHCP và request CAPPORT/probe thực tế nếu còn tái diễn.

## Kiểm tra thực tế tiếp theo

Giữ Auto-Join/Auto-Login bật, tắt dữ liệu di động trên một iPhone thử. Khi kết nối NXBST-2026, quan sát popup và thời gian xuất hiện; bấm Kết nối ngay rồi mở trang Internet. Chuyển AP khi phiên còn hạn phải giữ deadline cũ, không yêu cầu đồng ý lại. Khi Reset/hết phiên, quan sát thu hồi và popup trên máy thật. Nếu không popup, mở HTTP Apple probe để phân biệt lỗi phát hiện của OS với lỗi truy cập Portal; không cần Forget hàng loạt.

## Rollback

Image trước sửa: `wifimarketing:portal-performance-20261105`. Đổi riêng APP_IMAGE về image này rồi recreate backend/frontend; giữ nguyên volume, token CAPPORT, IP AP và cấu hình mạng. Bản sao mã trước sửa và Caddyfile ở `.tmp/iphone-portal-20261106/` (private). Nếu bỏ log mới, phục hồi riêng stanza log của Caddy, validate rồi graceful reload. Không restore toàn bộ `.env` cũ hoặc DHCP pool cũ vì có thể ghi đè quy hoạch IP AP.

## Triển khai và readback

Backend/frontend đã chạy image `wifimarketing:capport-retry-20261106` từ **08:49:05 Việt Nam / 01:49:05 UTC**. Manifest image `sha256:6209652819c3059db442fb474f378633a483ecf2316d3caafcb45b852aceedee`. Hash source `capport.ts` trong image trùng workspace; production build đạt. Chỉ cập nhật APP_IMAGE trong `.env`, không đổi các biến CAPPORT/token hoặc cấu hình network.

Sau triển khai, phép kiểm tra operator đọc bằng chứng client thật qua backend:

- `192.168.1.51`: 200, `captive:false`, 14.959 giây còn lại, 645 ms.
- Một client chưa xác thực: 200, `captive:true`, `/portal`, 540 ms.
- Một client đã xác thực khác: 200, `captive:false`, 568 ms.
- Request không có niêm phong proxy dù tự khai MAC: 503; không trả trạng thái MAC được khai.
- Content-Type và no-store đúng; Portal HTTPS LAN 200, xác minh TLS thành công, khoảng 85 ms. Không dùng các số này để hứa mọi lượt xác thực/cold start đều nhanh như vậy.
- Backend khởi động bình thường, sau đó log ghi nhận ba lượt authorized khoảng 1.031 / 1.091 / 1.471 ms. Log này không gắn danh tính nên không quy thành bằng chứng riêng của iPhone đang thử.

Điện thoại đang có phiên hợp lệ thì kết nối lại phải giữ Internet và không cần popup. Chỉ kiểm tra popup trên client chưa có/hết phiên; không Reset cả hệ thống để phục vụ phép thử này. Bản sửa tăng khả năng phục hồi sau dữ liệu tạm thời chưa đồng bộ, chưa chứng minh đã loại bỏ mọi nguyên nhân khiến iOS không tự mở CNA.
