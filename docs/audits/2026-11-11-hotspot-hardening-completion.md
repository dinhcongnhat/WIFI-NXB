# Khắc phục Hotspot, Portal và flow phòng họp — 11/11/2026

Tài liệu này ghi nhận phần triển khai từ [báo cáo audit](2026-11-11-hotspot-meeting-room-security-report.md). Mốc giờ reset sử dụng giờ Việt Nam. Không chứa giá trị credential.

## Những thay đổi trong code

| Vấn đề | Xử lý |
|---|---|
| Điểm danh thiếu token đã ký | Submit và skip bắt buộc signed context, khớp MAC, cuộc họp, SSID, AP, site và device. |
| Giả IP hoặc dùng token cũ sau roaming | Dùng nguồn request được proxy niêm phong và DHCP binding theo cấu hình; submit kiểm tra association UniFi hiện hành trước khi ghi PRESENT. |
| Một MAC tạo nhiều người điểm danh | Kiểm tra MAC đã đăng ký ngay trong khóa phiên; đổi identity bị từ chối 409, gửi lại cùng identity vẫn cập nhật bình thường. Kiểm thử đồng thời chỉ tạo một registration/interval. |
| Form thiếu kiểm tra server | Giới hạn body thực tế 16 KiB, kiểm tra field ID, kiểu dữ liệu, option, độ dài, trường bắt buộc; không lưu field lạ. |
| Cache/log dữ liệu điểm danh | Mọi phản hồi submit có Cache-Control: no-store; lỗi ngoài dự kiến không ghi raw Prisma error hoặc payload vào log. |
| Secret mặc định công khai | Admin JWT và Portal HMAC dùng chung helper; thiếu secret, placeholder hoặc dưới 32 byte đều bị từ chối. Token ký bằng khóa cũ không còn hợp lệ khi đổi khóa. |
| Legacy redirect do request điều khiển | Bỏ ưu tiên redirectUrl từ client; dùng campaign đã lưu. Trial/link-login giới hạn đúng origin router đã cấu hình hoặc router mặc định trong DB và đường dẫn login. |
| Mobile chờ Portal nhưng màn hình trống | Hiện trạng thái xác minh, chờ AP, lỗi, thử lại và đường mở lại Portal cùng origin; các thao tác chính cao ít nhất 48 CSS pixel. |
| Mất form khi chuyển ứng dụng | Bản nháp giữ trong bộ nhớ React theo meeting + MAC, qua lần cập nhật Portal token; không lưu PII vào localStorage/sessionStorage. Xóa sau submit/skip hoặc đổi meeting; bỏ field đã bị xóa khỏi schema. |
| Mặc định lịch reset khác deployment | Mặc định buổi chiều là 13:30, giữ reset đêm 00:59. Các test lịch 13:00 lịch sử cấu hình rõ riêng. |
| CAPPORT gợi ý khả năng không tồn tại | Giữ CAPPORT chỉ đọc, trả thời gian còn lại theo deadline/native grant; can-extend-session=false vì chưa có flow gia hạn sớm. Poll không authorize, revoke, kick hay ghi session. |

Code chính: src/lib/attendance/portal-submission.ts, src/app/api/attendance/portal/submit/route.ts, src/app/api/attendance/portal/skip/route.ts, src/lib/signing-secret.ts, src/lib/auth.ts, src/lib/attendance/runtime.ts, src/lib/network/legacy-hotspot-redirect.ts, src/app/api/connect/route.ts, src/app/api/login/route.ts, src/app/portal/page.tsx, src/components/portal/PortalRecoveryState.tsx, src/components/portal/PortalAttendanceDraft.tsx, src/components/renderer/FlowGate.tsx, src/lib/network/capport.ts và src/lib/network/campaign-session-policy.ts.

## Credential và dữ liệu vận hành

- Mật khẩu UniFi local đang lưu trong DB được đối chiếu với bản backup, xác nhận trùng. Đã đổi bằng flow chính chủ PUT /api/self của Controller, cập nhật credential mã hóa trong DB và đồng bộ .env. Đăng nhập mới thành công, mật khẩu local cũ bị từ chối. Không đổi cấu hình radio, WLAN, DHCP hoặc guest grant trong thao tác này.
- .env.backup đã bị xóa khỏi cây làm việc và thêm quy tắc ignore backup. Lịch sử Git vẫn giữ bản cũ cho tới khi thực hiện lịch sử sạch có phối hợp.
- Đã lưu trữ có thể khôi phục 18 bản ghi ownership/session của site cũ không còn trong danh sách site của Controller, chỉ sau khi kiểm tra quyền super admin, cấu hình hiện tại và không có campaign hoạt động tham chiếu site đó.
- Đã lưu trữ thêm 6 bản ghi của SSID cũ MARKETING quá hạn hơn bảy ngày, sau khi xác nhận WLAN đã đổi tên và không có station hay native guest grant cho các MAC liên quan. Bản gốc nằm dưới các key archive:retiredSite:20261111:* và archive:expiredSsid:20261111:* trong system_settings; mỗi bản có originalKey, originalUpdatedAt, lý do và toàn bộ giá trị gốc. Không thay đổi Controller để làm sạch metadata này.
- Sau lưu trữ, worker Hotspot và reset đã báo healthy; queuePending=0, blockedOwnership=0 và legacyBlocked=0. waiting/deferred cho thiết bị offline vẫn có thể xuất hiện theo các vòng cleanup và không tự đồng nghĩa lỗi cấp quyền.

Đã sinh JWT secret từ 64 byte ngẫu nhiên, cập nhật .env và xác nhận frontend/backend dùng cùng khóa. PostgreSQL và MinIO cũng được xoay credential, giữ volume dữ liệu hiện có; truy cập bằng credential mới thành công, credential cũ bị từ chối. Kết quả không chứa secret tại [verification JSON](../../outputs/hotspot-hardening-2026-11-11-verification.json).

Frontend/backend đang chạy image wifimarketing:hotspot-hardening-20261111. Health trên cả hai cổng và HTTPS công khai trả 200; hash 15 file nguồn chính trong container khớp workspace, không có /app/.env trong image. Số lượng dữ liệu điểm danh giữ nguyên: 54 registration, 275 interval, 1 session. Request thiếu token bị chặn 400, request vượt giới hạn bị chặn 413; cả hai có no-store.

## Kiểm chứng

- Full Vitest sau các thay đổi cuối: 184 suite qua, 2 suite bỏ qua; 1.789 test qua, 11 test bỏ qua, không có test lỗi. Lệnh tương đương npm test được chạy trực tiếp bằng node vì npm trên host thiếu module semver.
- Các ca mới được chứng minh lỗi trước khi sửa, gồm request thiếu token, đổi scope/AP, payload sai/oversize, cùng MAC đổi identity và hai request điểm danh đồng thời.
- Browser regression trên bản production đã triển khai: 29/29 qua, gồm pending, timeout, retry, connect, guest skip cho 10 mẫu, layout inline trên mobile, giữ draft qua app wake/token refresh, schema thay đổi, xóa draft sau submit và skip. Các API network được mock trong browser suite; đây không phải thử radio/điện thoại vật lý.
- Đối chiếu giá trị secret hiện hành trên 824 file text thuộc working tree được theo dõi hoặc chưa bị ignore không thấy giá trị credential hiện hành. Kiểm tra này không phải secret scanner tổng quát và không thay thế việc làm sạch Git history.
- Docker build gồm webpack, TypeScript và prerender production. Dùng scripts/build-app-image.sh để tạo build context chỉ gồm source cần thiết; tránh đưa env, TLS private material, backup và báo cáo vào image hoặc truy cập thư mục TLS thuộc root.

## Giới hạn nghiệm thu cần giữ rõ

Không có điện thoại vật lý đang được thao tác tại phòng họp hoặc đúng lần reset trong lượt này. Test trình duyệt và test Controller/AP mô phỏng không chứng minh iOS/Android sẽ tự bật popup. Cần kiểm tra một iPhone và Android thật, gồm máy ngủ và máy vừa roaming, tại lượt reset kế tiếp và một buổi họp thực tế. Không xóa DHCP lease hoặc đổi mạng hàng loạt để ép popup.

Không thực hiện rewrite/force-push lịch sử Git vì cần phối hợp các clone và CI. Credential đang dùng đã được xoay hoặc được đối chiếu không trùng bản backup; việc mật khẩu cũ từng được dùng lại ở hệ thống bên ngoài, bao gồm tài khoản cloud liên kết, cần được chủ tài khoản kiểm tra riêng. Các thay đổi mã có sẵn trong working tree được giữ lại; không tự tạo commit gộp toàn bộ cây đang thay đổi.

## Duy trì triển khai

Build image từ source hiện tại bằng bash scripts/build-app-image.sh <image-tag>, cập nhật APP_IMAGE/FRONTEND_IMAGE/BACKEND_IMAGE trong .env, sau đó docker compose up -d --no-deps --force-recreate backend frontend. Dữ liệu PostgreSQL/MinIO vẫn ở volume hiện có; không dùng down -v. Không hoàn nguyên về credential đã lộ khi rollback code.
