# Portal kẹt 93% — đối soát AP và khôi phục phiên chờ

Ngày kiểm tra: 09/11/2026. Tất cả giờ trong báo cáo là Asia/Ho_Chi_Minh.
Thiết bị báo lỗi: `8e:51:0c:37:27:c2`, DHCP `192.168.3.64`, SSID `NXBST-2026`.

## Bằng chứng và giới hạn kết luận

Đã đọc access log của proxy, sự kiện Controller trong MongoDB, DHCP lease, ledger Portal, `stat/sta`, `stat/guest`, station/control socket và forwarding allow-set trên AP. Các phép kiểm tra trực tiếp là chỉ đọc; không thu hồi quyền, xóa DHCP hay ngắt thiết bị.

| Thời điểm | Bằng chứng |
| --- | --- |
| 07:30–07:31 | Controller ghi nhận chuyển AP và kết nối qua T1 - Phòng sách, T1 - Sảnh. |
| 07:32:49–07:34:41 | Proxy ghi nhận 30 phản hồi `/api/connect` HTTP 202 cho IP này; một yêu cầu 499 do phía khách đóng kết nối. |
| 07:33:15–07:33:17 | Controller ghi nhận MAC kết nối HL - T5. |
| 07:33:20 | Controller ghi nhận thu hồi quyền và disconnect trên HL - T5; đây là một sự kiện trong chuỗi lỗi, không tự chứng minh worker đã thu hồi một phiên mới thành công. |
| 07:35:09–07:35:12 | Mở lại `/portal`, tải lại `/api/portal`, sau đó `/api/connect` trả 200 trong khoảng 1,06 giây. Ledger ghi `authorizedAt` lúc 07:35:12. |
| 08:39 | Đối soát mới xác minh đúng MAC/IP trên HL - T5, có radio association và forwarding, khoảng 572 ms. API captive báo `captive: false`, có `seconds-remaining`. |

Proxy đã loại query/token khỏi access log. Container backend của thời điểm 07:33 đã được thay thế trước lượt audit, nên không còn log phân loại lỗi chi tiết của chính lượt đó. Không thể khẳng định AP nằm trong token cũ, hoặc trạng thái pending cũ cụ thể, chỉ từ HTTP 202. Việc máy chuyển AP trong lúc chờ đã được Controller xác nhận; hai lỗi logic dưới đây đã được tái hiện bằng test thất bại trên mã cũ và chạy qua sau sửa.

Ảnh điện thoại hiển thị `/24` trong khi DHCP network hiện là `192.168.0.0/22`, gateway `192.168.0.1`, lease đúng MAC/IP đang bound. Chưa có DHCP ACK của chính lượt chụp ảnh để kết luận nguồn sai subnet mask. Không đổi DHCP hoặc xóa lease dựa riêng vào ảnh. Phần chênh lệch này còn cần đối chiếu gói DHCP thực tế nếu xuất hiện lại.

## Hai lỗi đã sửa

1. **Portal giữ AP cũ:** token chứa `apMac` của lúc mở trang. Bước xác thực trước đây tiếp tục đọc AP đó kể cả khi client đã sang AP khác. Khi client không còn trên AP cũ, trả pending liên tục; mở lại trang hoặc tắt/bật WiFi có thể tạo ngữ cảnh đúng AP và che lỗi.
2. **Bản ghi pending đã hết cửa sổ xác nhận:** sau khi hết cửa sổ 45 giây, lần bấm thử lại có thể tiếp tục mắc trong bản ghi cũ, trả timeout hoặc tiếp tục đợi native grant chưa từng được xác nhận. Không có đường khôi phục hợp lệ cho cùng MAC cho tới khi quyền xuất hiện hoặc phiên hết hạn.

## Cách xử lý mới

- Khi người dùng chủ động bấm kết nối, kiểm tra AP trong token và AP được Controller gợi ý. Mỗi AP phải có host key đã pin, xác minh danh tính AP, đúng WLAN/SSID, control socket `hostapd` xác nhận `[AUTH][ASSOC]` cho đúng MAC.
- Chỉ kiểm tra MAC cần xác thực, không phụ thuộc giới hạn 12 station đầu của lượt quan sát roaming. Dòng station cũ trong `mca-dump` không đủ để xác nhận radio association.
- Chỉ theo AP mới khi toàn bộ điều kiện đã ký còn giống nhau, trừ `apMac`: campaign, template/revision, attendance, device, reset epoch, MAC, SSID, site. Điều kiện xác thực theo phòng đổi thì trả trang Portal đúng AP để người dùng hoàn thành điều kiện mới.
- Nếu hai AP cùng chứng minh association, hoặc AP không đọc được, giữ pending; không coi thông tin Controller hoặc lệnh API thành công là bằng chứng Internet đã mở.
- Việc đổi AP/scope diễn ra trong MAC lease dùng chung với worker reset. Ghi nhận AP thực tế khi kết thúc cấp quyền, kể cả máy chuyển AP giữa lúc gửi lệnh và đọc xác nhận.
- Sau cửa sổ pending đã hết, yêu cầu kết nối tiếp theo được thử giao lệnh lại với **nguyên `authorizedAt`/`expiresAt`**. Mỗi cửa sổ vẫn giới hạn retry/cooldown. Quyền native tiếp tục bị chặn bởi hạn gốc và reset epoch; không kéo dài sang phiên 13:00 mới.
- Bổ sung log `[portal-association]` gồm MAC, AP yêu cầu/AP Controller gợi ý và phân loại: xác minh chuyển AP, không còn association, overlap hoặc không đọc được AP. Không ghi token, mật khẩu hay dump station vào log.

## File thay đổi

- `src/lib/network/ap-ssh.ts`: đọc snapshot có chứng minh control socket cho MAC đích.
- `src/lib/network/unifi-portal-association.ts`: tùy chọn đối soát AP hiện tại; các caller roaming/reset cũ giữ hành vi hiện hữu.
- `src/lib/network/campaign-hotspot.ts`: theo AP mới khi chính sách ký còn tương đương, dưới MAC lease.
- `src/lib/network/campaign-hotspot-policy.ts`: phân biệt thay đổi chính sách Portal với pending.
- `src/lib/network/campaign-sessions.ts`: khôi phục pending hết cửa sổ, giữ hạn gốc và AP thực tế.
- `src/lib/network/portal-connection-pending.ts`, `src/app/api/connect/route.ts`, `src/app/api/login/route.ts`: phản hồi đúng khi phải mở lại chính sách Portal theo AP.
- Test trong `tests/ap-roaming-snapshot.test.ts`, `tests/unifi-portal-association.test.ts`, `tests/campaign-hotspot-portal.test.ts`, `tests/campaign-sessions.test.ts`.

Không cần migration database. Không đổi RF, DHCP, Option 114, HTTPS, SSID hoặc worker prewarm/roaming. Không chạy reset thử trên người dùng đang có mạng.

## Kiểm thử

Đã chạy bộ hồi quy: **62 file, 762 test đạt**, gồm API captive, reset, offline-return, retry, roaming, video/attendance và miễn xác thực. TypeScript kiểm tra không lỗi. Test mới đã được quan sát thất bại trước khi sửa.

Các tình huống bổ sung:

- Token AP cũ, client thực tế đã sang AP mới: kết nối một lần, grant đúng AP đích.
- Roam giữa lúc dispatch và confirm: ledger lưu AP thực tế.
- AP mới áp dụng attendance khác: không chuyển consent cũ hoặc tự bỏ qua gate.
- Controller báo wired/SSID/WLAN khác hoặc trùng định danh: không grant.
- Snapshot giữ station cũ nhưng control socket không còn association: không xác nhận sai.
- MAC đích đứng sau hơn 12 station trong dump: vẫn kiểm tra đúng MAC.
- Pending đã hết cửa sổ/đã dùng ba lần gửi: thử lại được, không tăng thời hạn consent.
- Relative intent có timeout chưa từng đọc được native end: không chờ vĩnh viễn sau khi cửa sổ hết.
- Pending kiểu cũ không được báo thành công trong khi ledger vẫn pending.

Các phép đọc trực tiếp trước triển khai trên điện thoại báo lỗi và ba client online khác xác minh thành công khoảng 0,53–0,60 giây. Đây là phép kiểm tra association/forwarding, không thay thế kiểm thử cấp quyền sau reset trên iPhone.

## Kiểm tra thực tế sau 13:00

Người dùng đã xác nhận hiện có Internet và muốn đợi reset tự nhiên. Không ép ngắt thêm để tạo kết quả kiểm thử.

1. Giữ Auto-Join/Auto-Login hiện tại. Sau reset, bấm Kết nối ngay một lần nếu Portal xuất hiện.
2. Ghi thời điểm, MAC và IP nếu màn hình vẫn chờ; không cần Quên mạng. Log mới có thể phân biệt AP không thấy máy, overlap, lỗi đọc AP và native grant chưa truyền xuống.
3. Khi Portal hoàn tất, tắt dữ liệu di động để thử một trang HTTPS ngoài walled garden. API captive phải trả `captive: false`; ledger active và allow-set của AP hiện tại đều phải khớp.
4. Thử thêm máy rời mạng trước 13:00 và quay lại sau reset; thử chuyển AP trong lúc trang Portal còn mở.

Chưa thể tuyên bố iPhone đã qua lượt reset 13:00 ngày 09/11 khi thời điểm đó chưa xảy ra.

## Triển khai và rollback

Image trước sửa: `wifimarketing:pwa-name-20261109` (giữ lại để rollback).
Image dự kiến bản sửa: `wifimarketing:portal93-roam-20261109`.
Chỉ thay backend/frontend; giữ database, Redis, proxy, Controller và AP.

Nếu cần rollback, đặt `APP_IMAGE` trong `.env` về image trước sửa rồi chạy:

```bash
APP_IMAGE=wifimarketing:pwa-name-20261109 docker compose up -d --no-deps --no-build backend frontend
```

Không phục hồi database, không xóa session, không thu hồi quyền hàng loạt khi rollback. Thời hạn và schema ledger không thay đổi.

Trạng thái build/triển khai cuối cùng được bổ sung bên dưới sau khi kiểm tra runtime.

Lệnh đối chiếu chỉ đọc khi có lỗi mới (đổi ngày/giờ và MAC theo thiết bị thực tế):

```bash
# 13:00 Việt Nam là 06:00 UTC. Kiểm tra kết quả Portal và AP, không in token.
docker logs --timestamps --since '2026-11-09T05:58:00Z' wifi-marketing-backend 2>&1 | rg -A 15 'portal-connect|portal-association'
```

```routeros
/ip dhcp-server lease print detail where active-address=192.168.3.64
/ip dhcp-server network print detail where address=192.168.0.0/22
/ip dhcp-server option print detail where code=114
/ip arp print detail where address=192.168.3.64
```

Một phản hồi HTTP 202 chỉ chứng minh backend đang chờ; phải đối chiếu log MAC, trạng thái ledger, native grant và AP cùng thời điểm mới phân biệt được nguyên nhân.

### Kết quả triển khai cuối — 08:48 ngày 09/11/2026

- Backend/frontend đang chạy `wifimarketing:portal93-roam-20261109`, image manifest `sha256:8ef6edce3695e1e220442205ee83800520197f40f6e53607bb488b5e446587d4`. Đã đối chiếu hash cả tám file mã nguồn thay đổi với image trước khi chuyển dịch vụ.
- Build production cuối thành công; TypeScript không lỗi. Bộ hồi quy 762/762 đạt; sau bổ sung log chạy lại 82 test API/attendance đều đạt.
- `/portal`: HTTP 200; manifest giữ tên WiFi Management; yêu cầu connect với token sai bị từ chối HTTP 400.
- Lượt đọc CAPPORT qua backend với thông tin nguồn do operator niêm phong lúc 08:48:26 trả HTTP 200, `captive: false`, `seconds-remaining: 15060`, đầy đủ header private/no-store. Đây là kiểm tra backend trên bằng chứng DHCP/Controller/AP thực, không phải lần xác thực mới do điện thoại thực hiện.
- Đọc AP sau triển khai: MAC báo lỗi ở T5 - 502, có radio association và quyền forwarding, xác minh trong khoảng 526 ms. Không kích hoạt connect/reset thử.
- Worker roaming: 71 AP đọc được, 0 AP lỗi, 0 lỗi khôi phục. Worker prewarm tiếp tục warming theo client xuất hiện, `apFailed=0`, `failed=0`; số cặp còn lại có thể tăng khi có client mới.
- Worker reset tiếp tục chạy, `failed=0`, các failure stage đều 0. Nhãn `needs-attention` do 11 bản ghi bị chặn theo phạm vi: 8 waiting + 1 active của SSID WIFI MARKETING đã thiếu WLAN, 2 active của SSID MARKETING không khớp phạm vi hiện tại. Audit 449 ledger không có bản ghi sai schema. Đây không phải lỗi cấp quyền của NXBST-2026; không xóa hoặc nhận quản lý các WLAN lịch sử một cách tự động.
- Chỉ đổi `APP_IMAGE` trong `.env`; không thay cấu hình RF, DHCP hoặc Controller. Image trước sửa vẫn còn để rollback. Chưa kiểm thử lượt reset tự nhiên 13:00 ngày 09/11; người dùng đã chọn giữ phiên hiện tại và báo lại nếu tái hiện.

Bản vá so với image trước triển khai: `outputs/portal93-roaming-recovery-2026-11-09.patch` (8 file production và 4 file test). Đã kiểm tra patch áp dụng/ngược ở chế độ dry-run.
