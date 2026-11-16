# Reset buổi chiều 13:30 — 11/11/2026

Theo yêu cầu, đổi mốc buổi chiều từ 14:00 sang 13:30 giờ Việt Nam (`UNIFI_WORK_RESET_AFTERNOON_UTC_MINUTE=390`). Mốc 00:59 giữ nguyên. Hàng đợi buổi chiều chạy tuần tự tới khi hết, giữ Internet cho thiết bị chưa tới lượt.

Triển khai trước 13:30. Không mô phỏng reset, không thu hồi/cấp lại native grant, không đổi consent, authorizedAt, expiresAt hoặc epoch/baseline. Với phiên queue v1 đang active/pending còn hạn và chưa có reset intent, dời workResetAt tương lai thuộc cụm 14:00 sớm hơn 30 phút, giữ nguyên độ lệch theo MAC. Mỗi bản ghi được khóa, đọc lại, sao lưu và kiểm chứng ngoài trường workResetAt không thay đổi. Không thay lịch của phiên revoked/released/exempt hoặc đã có reset intent.

Chấp nhận marker lịch sử 13:00, 13:30 và 14:00 để việc chuyển lịch không vô hiệu hóa token/consent cũ. Hệ thống chỉ cập nhật epoch khi thiết bị được nhận lượt reset theo chính sách.

Kiểm thử: 161 kiểm thử liên quan phiên, worker, lịch buổi chiều và Zabbix qua; thêm 24 kiểm thử CAPPORT qua với cấu hình lịch cô lập 13:00 cho bộ fixture cũ. TypeScript qua. Kiểm thử mới xác nhận trước 13:30 chưa nhận lượt, 13:30 bắt đầu đủ điều kiện, giữ marker 14:00 cũ và mốc 00:59.

Kết quả runtime và migration được lưu tại outputs/afternoon-reset-1330-2026-11-11-verification.json. Không coi kiểm thử máy giả lập hoặc backend là nghiệm thu Internet đầu cuối; không reset máy thật trong đợt đổi lịch này.

## Production đã xác nhận

Triển khai trước 13:00 ngày 11/11/2026 giờ Việt Nam. Backend, frontend và collector đều nhận giá trị 390; runtime công bố 00:59/13:30, mốc kế tiếp 2026-11-11 13:30 +07:00. Đã dời 145 lịch chờ, còn 0 lịch 14:00 của nhóm phiên còn quyền. Đọc lại xác nhận consent, expiry, epoch và native quyền không thay đổi; 1 AP được worker cập nhật vì roaming đồng thời. Không gọi thu hồi/cấp lại Internet và không reset máy thử. Audit thay đổi đã được lưu.

Health backend/frontend HTTP 200. Worker failed=0, revoked=0, queuePending=0, không có pulse blocking hoặc quá hạn. Trạng thái needs-attention vẫn phản ánh 10 bản ghi scope legacy riêng, không phải lỗi đổi lịch. 90 kiểm thử giám sát/lịch mới nhất đã qua.

Đọc lại sau 13:00 (13:01 giờ Việt Nam): 146 lịch 13:30 do có thêm một phiên mới, 0 lịch 14:00; worker revoked=0, failed=0, queuePending=0. Bản cuối `reset1330-final2-20261111` gồm sửa đối chiếu trigger Zabbix, không chạy lại migration hoặc reset máy. Backend/frontend HTTP 200. 91 kiểm thử giám sát/lịch qua.
