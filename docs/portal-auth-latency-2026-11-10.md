# Giảm độ trễ xác thực Portal — 10/11/2026

## Phạm vi và kết quả đo ban đầu

Log backend production trong cửa sổ 2 giờ trước sửa có 125 request connect. Thời gian backend: p50 1.483 ms, p95 5.156 ms, max 14.618 ms. Riêng authorization: p50 1.232 ms, p95 4.981 ms; nguồn DHCP p50 213 ms, p95 309 ms. Không lấy các con số này làm thời gian bấm đến có Internet hoặc thời gian tải trang đích.

Có trường hợp AP chưa xác nhận association, request đầu mất khoảng 4,8 giây rồi request tiếp theo thành công khoảng 1,9 giây; phía trình duyệt còn chờ 2 giây giữa hai request. Controller/AP là phần chiếm thời gian lớn, nhưng không được bỏ bằng chứng AP để báo thành công sớm.

## Thay đổi

- Legacy pending thử lại sau 1 giây; giữ trần tổng 45 giây và tăng giới hạn số lần tương ứng. Dừng chờ đúng ngân sách ngay cả khi fetch/body không phản hồi hoặc pending tới sát deadline.
- Durable status quảng bá `X-Portal-Poll-After-Ms: 250`; client tăng nhịp chờ 250/400/700/1.000 ms. Server cũ vẫn dùng `Retry-After`; HTML không JavaScript dùng 1 giây.
- Admission đánh thức worker ngay, gộp các lần đánh thức cùng lúc; admission trong lúc worker chạy được xử lý tiếp sau tick hiện tại. Worker định kỳ và CAS lease vẫn là đường phục hồi; giữ nguyên khóa native theo MAC.
- Status xác minh HMAC, đối chiếu context của attempt và Reset epoch mới nhất. Không đọc DHCP, không resolve lại toàn bộ template/gate/controller, không tạo consent, không cấp hay gia hạn quyền. Cả endpoint status và adapter connect có attemptId dùng cùng đường này.
- Bỏ một lần DHCP trùng trong cùng bước admission. Worker vẫn kiểm tra nguồn, claim và thời hạn consent, bao gồm kiểm tra mới tại ranh giới native grant. Đường đồng bộ giữ các kiểm tra nguồn hiện hữu.
- Thêm timing theo từng lượt authorization bằng AsyncLocalStorage: controllerLogin, inspect, lease, apSnapshot1, grant, statGuest, save, apSnapshot2. Log chỉ có ID ngẫu nhiên và thời gian; không ghi token, credential hay payload. Hai lượt đồng thời không trộn số đo.

## Các bất biến giữ nguyên

Không sửa WLAN/RF, DHCP lease, policy hoặc Reset baseline; không kick, reset hay tái cấp quyền hàng loạt. Không đổi giới hạn phiên, phạm vi canary, bộ lập lịch Reset hoặc worker thu hồi phiên. AP vẫn phải xác nhận radio/WLAN và guest forwarding; không cache bằng chứng của khách. Giữ durable intent, các lần save và readback native deadline hiện hữu.

Không bật Phase 3/4: TTL DHCP, cache policy/ownership/WLAN, gộp SSH và prewarm mới. Login controller đã có cache trong UnifiClient; pool SSH có thư viện nhưng chưa được đường transport hiện tại sử dụng. Tối ưu tiếp phần này cần số đo và canary riêng.

## Kiểm tra

- 275 kiểm thử liên quan qua trước lần bổ sung timing khóa; sau bổ sung chạy lại 179 kiểm thử của session, Portal và timing, đều qua.
- Toàn bộ suite trong container không mạng, không `.env` production: 1.513 passed, 11 skipped; 160 file passed, 2 file skipped. Các bài phụ thuộc Redis thật không nằm trong xác nhận này.
- Typecheck không phát hiện lỗi. Build production hoàn tất, gồm kiểm tra TypeScript và sinh 49 trang.
- Đã so sánh source với container đang chạy: chỉ 10 file thuộc bản sửa Portal này khác production; không đưa thêm thay đổi chức năng khác trong workspace vào bản phát hành.

Lần chạy suite ban đầu gắn toàn thư mục dự án đã vô tình cho Prisma đọc `.env` production, làm kiểm thử chế độ Reset cũ nhận cấu hình rolling và thất bại. Container không mạng nên không kết nối được DB/LAN production. Chạy lại với riêng source/tests, không `.env`, toàn bộ suite qua; không đổi mã Reset để làm bài kiểm thử xanh.

## Triển khai và giới hạn nghiệm thu

Đã triển khai `wifimarketing:portal-latency-20261110` vào khoảng **15:06 giờ Việt Nam** (08:06 UTC). Trước khi chuyển production, image chạy ở cổng riêng 3011 với `APP_SERVER_MODE=preview`, tắt monitor sampler và không chạy các worker mạng; Portal HTTP 200, status thiếu chữ ký HTTP 403. Tiến trình thử đã được dừng và xóa sau kiểm tra.

Chỉ thay hai container ứng dụng, lần lượt backend rồi frontend, bằng `docker compose up -d --no-deps --timeout 60`. Không chạy migration. Không khởi động lại controller, database, Redis, hotspot entry hoặc proxy; ID và thời điểm khởi động của các container này giữ nguyên. File `.env` không đổi, canary vẫn giữ nguyên phạm vi cũ.

Snapshot controller chỉ đọc lúc 15:06:11 và 15:06:35 giờ Việt Nam:

- 112/112 quyền guest native trước triển khai vẫn còn sau triển khai; không đổi thời hạn native của bất kỳ quyền nào trong số đó.
- Hash cấu hình WLAN, guest access và 4 bản ghi policy/Reset đều không đổi.
- Durable queue có 2 lượt ready, không có lượt pending trong snapshot.
- Portal công khai HTTPS HTTP 200, giữ header chống cache; status không chữ ký HTTP 403.

Bằng chứng tổng hợp không chứa token/credential/MAC: `outputs/portal-auth-latency-2026-11-10-verification.json`. So sánh grant trên controller không thay thế phép đo liên tục Internet trên từng điện thoại; không suy rộng thành cam kết không mất gói.

Hoàn tác ứng dụng nếu cần, giữ nguyên DB và quyền khách:

```bash
APP_IMAGE=wifimarketing:cms-gates-20261110 docker compose -f docker-compose.yml up -d --no-deps --timeout 60 backend frontend
```

Để áp dụng lại bản tối ưu, dùng cùng lệnh với `APP_IMAGE=wifimarketing:portal-latency-20261110`. Không restore DB, không xóa lease hoặc Reset epoch để hoàn tác bản này.

Chưa công bố p95 mới hoặc cam kết ≤3 giây. Kiểm thử API/UI mô phỏng không thay cho nghiệm thu trên điện thoại thật. Phần chờ AP chưa có bằng chứng vẫn phải pending; bản sửa giảm chờ cố định và việc lặp, không bảo đảm loại bỏ mọi timeout AP.

Lượt kết nối tự nhiên đầu tiên quan sát được sau triển khai thành công trong 2.046 ms ở backend. Log mới tách được authorization 1.775 ms, gồm AP trước cấp 849 ms, AP xác nhận 755 ms, controller login 1 ms, inspect 32 ms, native grant 7 ms, stat/guest 22 ms và save 10 ms. Một mẫu không chứng minh p95 giảm; số đo này xác nhận phần SSH/AP vẫn là nơi cần canary nếu tối ưu tiếp.
