# Hiện diện khi chuyển AP phòng họp — 16/11/2026

## Nguyên nhân và phạm vi sửa

Monitor đang chạy chỉ lấy `stat/sta` từ Controller và chuyển một đăng ký đã hiện diện sang tạm mất kết nối ngay sau một lần không thấy thiết bị. Các lượt kiểm tra buổi chiều đã ghi nhận khoảng trống 15–48 giây quanh sự kiện chuyển AP. Vì vậy cần đối chiếu association trực tiếp trên cả hai AP và có khoảng đệm ngắn cho roaming.

Quyền Internet còn hạn hoặc MAC còn trong forwarding set không đủ để kết luận người đó hiện diện. Bốn MAC kiểm tra lúc 13:41 vẫn có quyền nhưng không có association trên cả hai radio. Bản sửa không biến các trường hợp này thành hiện diện giả.

## Thay đổi

- `ap-ssh.ts`: thêm đọc bulk `hostapd_cli all_sta` trên VAP phòng họp. Kiểm tra SSH host key đã pin, MAC AP, interface, SSID UTF-8, BSSID và trạng thái radio trước khi nhận association. Chỉ các station có cờ AUTH/ASSOC mới được dùng; authorization được đối chiếu forwarding set. Không grant, revoke, kick, block hoặc sửa cấu hình AP.
- `live-presence.ts`: đọc song song tối đa hai AP được phiên chọn, giới hạn sáu giây mỗi lượt và dùng admission background hiện có. Gộp theo MAC, chấp nhận xuất hiện trên bất kỳ AP nào thuộc phiên. Kết nối trực tiếp trên AP được ưu tiên hơn telemetry Controller chậm. Chỉ loại bỏ station Controller cũ khi AP tương ứng đã đọc thành công.
- `monitor.ts`: dùng nguồn hợp nhất trước khi cập nhật điểm danh. Khi thiếu dữ liệu AP và không có bằng chứng station khác, giữ luồng UNKNOWN, không kết luận vắng từ lỗi đọc. Sync health phản ánh cả việc đọc AP.
- `state-machine.ts`: riêng WIFI PHÒNG HỌP, giữ PRESENT tối đa 60 giây sau lần quan sát thật cuối cùng khi mất dấu ngắn. Không cập nhật giả `lastSeenAt`, không kéo dài khoảng đệm vô hạn. Sau khoảng đệm, vẫn ghi nhận mất kết nối nếu cả hai AP không thấy thiết bị và nguồn quan sát đầy đủ. Thiết bị chuyển sang mạng khác có bằng chứng rõ không được hưởng khoảng đệm này.

Phiên Internet, deadline và consent giữ nguyên khi chuyển AP. Tính hiện diện không phát lệnh cấp quyền hay ngắt thiết bị. Bản sửa này xử lý nhận định hiện diện sai và khoảng gián đoạn telemetry; không thể buộc điện thoại luôn bật WiFi hoặc bảo đảm radio không bao giờ mất gói.

## Kiểm tra trước triển khai

Đọc hostapd trực tiếp thành công trên hai AP, thu được 70 và 33 bản ghi trong lượt kiểm tra đầu. Lượt đọc qua helper mới thu được 67 và 32 station, trong đó 58 và 27 có forwarding; thời gian lần lượt 1.297 ms và 712 ms. Đây là các snapshot khác thời điểm, không phải số người duy nhất hoặc phép đo Internet đầu cuối. Không chạy bộ test trong lượt này.

Build tách biệt từ image backend production, chỉ chép source của thay đổi hiện diện vào môi trường build. Các thay đổi khác đang có trong workspace không được đưa vào image. Frontend và cấu hình radio giữ nguyên.

Chứng cứ cục bộ: `.tmp/meeting-presence-20261116/`.

## Triển khai và kết quả

- Image `wifimarketing:meeting-presence-20261116` đã hoàn tất full production build và TypeScript. Backend bắt đầu chạy image mới lúc **13:54:00**. Không restart frontend, AP hoặc DHCP; không gửi lệnh tác động kết nối các thiết bị đang dùng.
- Bản cuối giới hạn khoảng đệm 60 giây cho SSID phòng họp và phản ánh lỗi đọc AP trong sync health. Source workspace giữ nguyên các thay đổi khác đang có; image sử dụng baseline production cộng phần sửa hiện diện. Hành vi phục hồi hiện diện của phòng họp được giữ cả khi đăng ký trước đó có cảnh báo vắng; lịch sử cảnh báo không bị xóa.
- Lúc **13:54:27**, đọc trực tiếp 68 station trên T11 - 2 và 32 trên T11 - 1, gồm 58 và 30 có forwarding. Hai station trên AP thứ nhất không có trong snapshot Controller lấy trước lượt AP. Thời gian đọc AP 2.223 ms và 1.818 ms trong lượt này.
- Đối chiếu cùng lượt với 88 đăng ký: **78 MAC đã đăng ký có association trực tiếp, cả 78 trạng thái PRESENT**, không còn MAC trong nhóm trực tiếp quan sát được bị đánh dấu mất kết nối. Mười đăng ký còn TEMPORARY_ABSENT không xuất hiện trong bằng chứng association vừa đọc; không sửa tay thành PRESENT.
- Monitor có chu kỳ mới sau triển khai lúc 13:54:19, sync healthy, cả hai AP online. Backend health trả ok; cửa sổ log sau triển khai không thấy lỗi persist/observe/Prisma trong các mẫu tìm kiếm. Đây là xác minh vận hành, không phải bảo đảm mọi sự cố RF trên điện thoại đã biến mất.
