# Thử lượt reset riêng 192.168.2.51 — 10/11/2026

Máy IP `192.168.2.51`, MAC `3A:10:9B:C5:37:D7` được xác minh bằng lease bound duy nhất, Controller và radio/forwarding mới trên AP. Trước thử máy có quyền Internet. Người dùng đã yêu cầu reset riêng để thử luồng 13:00.

Lúc 10:33:48 giờ Việt Nam, chỉ đưa `workResetAt` của phiên máy này tới hạn. Giữ nguyên consent, `authorizedAt`, `expiresAt`, đồng hồ và baseline/reset toàn hệ thống. Dùng worker production, không gọi lệnh reset toàn site hoặc tự thu hồi tất cả máy.

- 10:33:50–54: phiên còn active và giữ hạn Internet khi chờ worker nhận lượt.
- 10:33:56: worker đổi sang pending, expiresAt=0 và tạo pulse blocking có hạn mở.
- 10:34:06: pulse done/completed; 10:34:09 CAPPORT HTTP 200, captive=true và URL Portal đúng MAC/AP.
- Người dùng xác nhận: **“Portal tự hiện, kết nối được Internet.”**
- 10:34:29: đọc AP mới xác nhận authorized=true, đúng IP/MAC; ledger active. Dòng grant ready ghi execution tổng 4.711 ms, authorization 4.514 ms.
- 10:35:00: CAPPORT HTTP 200, captive=false; không còn block tạm hoặc block quá hạn toàn bộ ledger pulse.
- Kiểm thử cô lập rolling reset và durable grant: 21 passed, không lỗi.

Lượt này xác nhận luồng nhận lượt → thu hồi → pulse → Portal → khôi phục Internet trên máy thật, không cần Quên mạng/tắt WiFi theo xác nhận người dùng. Chưa phải nghiệm thu đầy đủ mốc 13:00: không đẩy đồng hồ hoặc epoch sang tương lai. Epoch sáng và authorizedAt gốc giữ nguyên, vì vậy còn bao gồm đường phục hồi consent cũ; không coi đây là bằng chứng kiểm tra thế hệ consent mới của buổi chiều. Cần theo dõi chu kỳ 13:00 thật để nghiệm thu epoch và tải nhiều máy.

Thời gian 4,7 giây là execution của lượt grant ready, không phải phép đo bấm trên điện thoại đến website hoàn tất. queuedMs trong log gắn yêu cầu durable cũ, không dùng làm độ trễ của lần bấm hiện tại. Chưa có mẫu đủ để kết luận P95 hoặc bảo đảm toàn AP.

Dữ liệu: [verification JSON](../outputs/noon-device-rehearsal-2026-11-10-verification.json). Backup session trước thử lưu riêng trong `.tmp`; không phục hồi đè ledger sau khi máy đã có quyền trở lại.
