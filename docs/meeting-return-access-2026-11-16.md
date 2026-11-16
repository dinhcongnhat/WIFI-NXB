# Kết nối lại trong phiên họp — 16/11/2026

## Chính sách

Trong cùng phiên đang diễn ra, cảnh báo vắng là trạng thái điểm danh, không phải lệnh block Internet. Người đã điểm danh hoặc khách đã xác nhận hợp lệ được nhận lại quyền mạng khi quay về đúng WiFi/AP của phiên. Khi có station mới từ một trong hai AP, giám sát chuyển Hiện diện và khép interval vắng; tổng phút hiện diện/vắng và cảnh báo lịch sử được giữ để chốt Excel. Không đặt lại tổng vắng về 0 khi kết nối lại.

Quyền của NXBST-2026 không thay thế admission phòng họp. Thiết bị chưa xác thực phải điểm danh hoặc chủ động chọn khách và bấm kết nối. Không mở mạng đại trà, không unblock thiết bị đang có lệnh block quản trị riêng.

## Bằng chứng đọc trực tiếp lúc 15:20 giờ Việt Nam

- Hai AP đọc thành công, 79 station, 65 station có registration phiên chiều.
- Cả 65 có AP forwarding, native grant còn hiệu lực, ledger đúng chiến dịch meeting và đều đang PRESENT.
- Không có máy đã đăng ký đang bị block, không có máy đã đăng ký đang associated nhưng thiếu forwarding trong lượt đọc này.
- Có 13 registration đang PRESENT sau khi từng có cảnh báo vắng; 65 registration PRESENT vẫn giữ lịch sử giây vắng. Đây là bằng chứng số liệu không bị xóa khi quay lại.

Ảnh No Internet là triệu chứng; không có MAC/thời điểm khớp để kết luận chính xác nguyên nhân của chiếc iPhone đó từ ảnh. Forwarding/native grant không phải phép đo Internet đầu cuối ngay trên điện thoại.

## Lỗi tiềm ẩn đã tìm thấy và sửa

1. `meeting-access-renewal.ts` dùng `stat/user` không kèm ID để kiểm tra block. Controller thực tế trả `api.err.IdRequired`. Endpoint `stat/alluser` đọc thành công, cho phép kiểm tra block đúng trước gia hạn.
2. Gia hạn chỉ chọn ledger chưa hết hạn và đòi forwarding đã true trước khi phục hồi. Nới riêng cho consent hiện có của cùng meeting: ledger vẫn ACTIVE, không resetRequired, epoch không thay đổi, registration/guest admission còn hợp lệ, station đang được Controller nhìn thấy và có bằng chứng association trực tiếp, đúng WLAN. Có thể phục hồi native lease đã hết hạn hoặc forwarding đang false; sau cấp phải xác nhận lại forwarding và hạn native. Không tạo phiên mới từ quyền WiFi thường hoặc bỏ qua reset/kết thúc phiên.
3. Lựa chọn khách được đọc từ metadata bền vững của phiên, không chỉ Redis, để tránh bỏ sót khách đã xác nhận khi gia hạn.
4. `observePortalDiscovery` bỏ qua registration/guest admission của meeting trước và sau khi lấy MAC lease. Thiết bị đã xác thực không được đưa vào block/unblock discovery chỉ vì native lease hết hạn hoặc mất forwarding. Luồng resume/gia hạn phụ trách phục hồi.

Không thay cấu hình phiên, AP, radio, DHCP/gateway; không kick hoặc unblock hàng loạt. Bản backend build chỉ thay hai module, kế thừa sửa timer, bảng khách và Excel đã chạy.

## Portal và giới hạn

HTTP entry hiện trả 302, trang HTTPS Portal trả 200. Chưa có điện thoại để xác nhận captive popup iOS/Android. Không thể hứa mọi máy tự bật popup chỉ dựa trên kiểm tra từ server. Khi admission cùng phiên còn hợp lệ và lease được phục hồi, máy không cần nhập lại biểu mẫu. MAC riêng tư thay đổi sẽ là định danh mạng khác, không tự gán danh tính người cũ theo IP.

Khi kết thúc phiên, worker chốt các interval theo thời điểm kết thúc và giờ giải lao; Excel giữ phút hiện diện, phút vắng và phút thiếu dữ liệu. Không kết thúc thử phiên họp thật để kiểm tra xuất file.

## Đối chiếu sau triển khai lúc 15:29

Backend meeting-return-20261116 chạy, health HTTP 200. Cả hai AP đọc thành công: 73 station, trong đó 64 có registration. Cả 64 được mở forwarding và đang PRESENT, không có block hay máy registered thiếu forwarding. Có 12 người PRESENT sau cảnh báo; cả 64 PRESENT vẫn giữ lịch sử thời gian vắng. Phiên vẫn ACTIVE, ngưỡng 15 phút. Số lượng thay đổi theo thời điểm đến/rời, không suy diễn so với ảnh trước đó thành mất kết nối do triển khai. Không chạy tải hoặc kết thúc thử phiên thật.
