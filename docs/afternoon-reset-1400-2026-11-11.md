# Chuyển reset buổi chiều từ 13:00 sang 14:00 — 11/11/2026

Yêu cầu: 14:00 giờ Việt Nam bắt đầu hàng đợi theo thiết bị, không có giờ chốt; thiết bị chưa tới lượt giữ Internet. Reset 00:59 toàn bộ consent cũ giữ nguyên. Không thay RF, DHCP hoặc baseline rollout/reset.

Cấu hình mới `UNIFI_WORK_RESET_AFTERNOON_UTC_MINUTE=420` tương ứng 07:00 UTC = 14:00 Việt Nam. Không đặt biến thì giữ mặc định cũ 360 để tương thích; chỉ chấp nhận 360 hoặc 420. API session-policy công bố giờ từ cùng hàm chính sách; hộp thoại quản trị hiển thị giờ API trả về và giải thích reset tuần tự.

Baseline epoch gốc được tính theo lịch tại thời điểm triển khai ban đầu (13:00), không tính lại khi đổi lịch. Dấu reset từng thiết bị 13:00 của các ngày trước vẫn đọc được; dấu mới chỉ được advance khi tới ranh giới mới và trong khóa MAC. Cách này tránh xoay epoch hàng loạt hoặc làm token cũ báo không hợp lệ ngay khi triển khai.

Các phiên còn quyền đã có lịch 13:00 phải được chuyển sang 14:00 trong khóa MAC; giữ nguyên consent, authorizedAt, expiresAt và native grant. Chỉ cập nhật phiên queue v1 đang active/pending, còn hạn, không exempt, không có intent reset bắt buộc, có lịch 13:00 chưa tới hạn. Không phục hồi đè toàn ledger nếu người dùng đã đăng nhập lại. Có backup và audit riêng cho đợt chuyển lịch.

Kiểm thử trước thay đổi tái hiện hai lỗi: vẫn chọn 13:00 và từ chối advance mốc 14:00. Sau vá, 209 kiểm thử liên quan qua, typecheck qua. Bao gồm ranh giới 13:00/14:00/00:59, epoch baseline, dấu lịch cũ, cấp quyền/worker và CAPPORT. Lượt reset riêng máy 192.168.2.51 sau triển khai được ghi trong JSON kiểm chứng cùng tên. Đây là mô phỏng nhận lượt, không đẩy đồng hồ/epoch toàn hệ thống sang 14:00; vẫn cần nghiệm thu chu kỳ 14:00 thực tế và tải nhiều thiết bị.

## Kết quả production

Đã triển khai image `reset1400-final-20261111`. Dời 129 phiên và đọc lại xác nhận giữ nguyên consent/hạn quyền. Không còn lịch 13:00 tương lai, có 129 lịch 14:00. API/runtime trả `00:59`, `14:00`; giao diện production qua ba kiểm thử browser dùng API mock. Sáu baseline/reset flag giữ nguyên.

Lượt thử riêng máy bắt đầu 09:41:59, giữ active khi chờ; worker thu hồi rồi pulse done lúc 09:42:17, CAPPORT captive=true. Đọc AP mới lúc 09:43 xác nhận máy đã authorized và ledger active, lịch tiếp theo 14:00. Epoch trước/sau thử giữ nguyên theo chủ đích mô phỏng nhận lượt. Không còn block tạm hoặc quá hạn. Chưa có xác nhận popup/Internet từ người dùng tại thời điểm lập báo cáo; quyền backend không thay nghiệm thu đầu cuối.

Audit chuyển lịch ban đầu thiếu actorId sau khi đã cập nhật phiên; đã ghi audit riêng sau khi đối chiếu đủ 129 phiên, không chạy lại migration hoặc ghi đè backup. Worker vẫn có 10 scope legacy bị chặn từ trước; failed=0/queuePending=0 trong snapshot cuối.

[JSON kiểm chứng](../outputs/afternoon-reset-1400-2026-11-11-verification.json).
