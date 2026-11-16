# Điểm danh bắt buộc và năng lực cấp mạng — 16/11/2026

## Phạm vi và yêu cầu

Phiên chiều `b7b92323-47ba-4cf5-bd87-a4a9834902d0`, WIFI PHÒNG HỌP, hai AP T11-1 và T11-2. Người quản trị xác nhận: quyền từ NXBST-2026 không thay thế điểm danh buổi họp. Chỉ máy hoàn tất điểm danh và chủ động bấm kết nối mới được cấp Internet. Giữ nguyên phiên họp và thiết bị đã điểm danh.

Không khởi động lại backend/frontend, không đổi SSID, radio, DHCP hay cấu hình/bản ghi phiên họp trong đợt xử lý này.

## Nguyên nhân đã có bằng chứng

1. UniFi đang dùng quyền guest theo site/MAC; quyền NXBST-2026 có thể còn hiệu lực khi MAC chuyển vào WiFi phòng họp. Tại 13:59 có 3 máy chưa đăng ký nhưng được mở mạng từ quyền WiFi thường.
2. Bản API đang chạy cho phép xác nhận bỏ qua điểm danh theo chế độ khách. Phát hiện thêm 6 MAC có lượt kết nối phiên chiều ở trạng thái ready nhưng không có registration. Cả 6 có khóa Redis `attendance:guest:<session>:<mac>`; không có lịch sử đổi thiết bị tương ứng. Đây là bỏ qua điểm danh, không phải điểm danh đang chờ ghi cơ sở dữ liệu.
3. Bảng thiết bị chưa hoàn tất điểm danh không đồng nghĩa tất cả đang có Internet. Lượt chụp đầu: 16 MAC chưa đăng ký, 13 không có quyền forwarding/native, 3 mang quyền từ WiFi thường. Số lượng thay đổi theo thời điểm quan sát.
4. Mã nguồn hiện có thêm ràng buộc strict meeting tại lớp cấp quyền và từ chối skip, nhưng những ràng buộc này chưa có trong image backend đang phục vụ. Không được kết luận đã triển khai dựa vào đọc source trên host.

## Biện pháp đang chạy, không restart ứng dụng

Thêm `scripts/meeting-attendance-access-guard.ts`, đóng gói riêng từ image backend đang chạy. Container `wifi-meeting-admission-guard-20261116` chỉ kiểm tra phiên chiều và hai AP được chỉ định.

- Đọc association trực tiếp và forwarding của AP, đối chiếu đúng guest VAP/SSID/WLAN; không suy luận chỉ từ danh sách client của controller.
- Bảo vệ mọi MAC có registration của phiên hiện tại trước khi lấy lease hoặc thực hiện thao tác riêng trên máy đó. Kiểm tra lại registration, thế hệ ledger và trạng thái phiên trước từng bước ghi.
- Chỉ máy chưa đăng ký, có bằng chứng đang được mở mạng trên WiFi phòng họp mới bị xử lý. Thiếu dữ liệu, chuyển AP chồng lấn hoặc không xác minh được thì bỏ qua và thử lại.
- Thu hồi native grant đúng MAC, kiểm tra lại, xóa forwarding đúng MAC trên hai AP, chỉ gửi một lần yêu cầu kết nối lại cho MAC trong phiên.
- Xóa xác nhận khách cũ, làm hết hạn lượt kết nối cũ để người dùng có thể tạo lượt mới sau khi điểm danh. Không tạo bản ghi điểm danh giả.
- Quan sát lại sau mỗi lượt xử lý và khoảng nghỉ 15 giây. Tự dừng khi phiên kết thúc hoặc quá 8 giờ; đây là biện pháp tạm thời riêng cho phiên này.

Lượt xử lý bắt đầu khoảng 14:12: đã hoàn tất thu hồi và gửi yêu cầu kết nối lại cho 9 MAC chưa đăng ký; 76 MAC có registration và quyền forwarding được bảo vệ. Controller xác nhận các quyền cũ của 8 MAC trong danh sách kiểm tra bổ sung đã expired. Không suy diễn native expired là toàn bộ forwarding đã sạch nếu chưa có dữ liệu AP tương ứng. Có lượt sau xuất hiện lại một MAC được mở mạng, cho thấy đường API bỏ qua chưa được khóa tận gốc trong image đang chạy.

Backend giữ thời điểm khởi động `2026-11-16T06:54:00.959Z`; frontend giữ `2026-11-16T06:15:32.143Z`.

## Giới hạn cần nói rõ

Bộ kiểm tra là thu hồi sau khi phát hiện. Nó không bảo đảm thời gian hở bằng 0, và việc iOS/Android tự mở popup còn phụ thuộc cơ chế phát hiện captive portal của điện thoại. Chưa có điện thoại thực tế để xác nhận popup sau xử lý. Không tuyên bố đã khóa hoàn toàn đường bỏ qua trong API đang chạy.

Sau giờ họp cần phát hành bản server có kiểm tra registration tại mọi đường cấp quyền, kể cả worker, exemption và guest skip; UI không cho bỏ qua điểm danh của WiFi phòng họp. Phải kiểm tra tương thích schema trước khi phát hành vì workspace có thay đổi Prisma chưa áp dụng lên database.

Muốn ngăn tuyệt đối việc quyền guest của WiFi thường mang sang phòng họp phải đánh giá phạm vi enforcement thực tế của gateway/controller, và tách phạm vi quyền mạng phù hợp. Chỉ kiểm tra ở Portal không chặn được một quyền native đã được cấp trước khi trình duyệt mở Portal. Không đổi kiến trúc mạng trong lúc họp.

## Khả năng xử lý đồng thời và chậm

| Tầng | Giới hạn đang đọc được từ bản chạy | Ý nghĩa |
|---|---|---|
| Worker cấp quyền | Tối đa 8 tác vụ trong một batch | Không phải giới hạn 8 người có Internet |
| SSH toàn hệ thống | 12 tác vụ, tối đa 4 tác vụ nền | Dùng chung nhiều luồng |
| Mỗi AP | 2 lượt đọc hoặc 1 lượt ghi độc quyền | Hai AP có thể đọc đồng thời tối đa 4 lượt, không phải chỉ 4 người dùng |
| Ghi điểm danh | Khóa hàng theo phiên họp | Các đoạn transaction có cùng phiên được tuần tự hóa |

96 lượt ready của phiên chiều: từ acceptedAt đến updatedAt gần nhất, trung vị 4.774 giây, p95 24.186 giây, lớn nhất 118.972 giây. Đây không phải phép đo thuần thời gian cấp mạng lần đầu: updatedAt có thể gồm kiểm tra lại hoặc bấm lại.

Mẫu log worker sau restart trước đó có thời gian chờ hàng đợi tới 20.615 giây. Worker lấy batch và chờ toàn batch; các máy cũ mất association ở chiến dịch khác có thể gây chờ chung. Snapshot PostgreSQL không có lock wait; không đủ bằng chứng kết luận database quá tải. Một số máy chỉ gửi captive portal probe, chưa gọi API điểm danh; không thể quy tất cả là chậm server.

Chưa chạy tải đồng thời trên hệ thống đang họp, vì vậy chưa có con số người/giây hoặc số người đồng thời tối đa đã được chứng minh.

Ưu tiên sau họp: khóa các đường bỏ qua trước; tách công việc cấp quyền mới khỏi retry máy offline; lập lịch công bằng theo AP/chiến dịch thay vì chờ cả batch; giảm thời gian giữ khóa phiên; đo riêng submit/queue/native/AP confirmation. Chỉ tăng concurrency sau khi đo AP và controller, tránh tăng hàng đợi SSH rồi gây lỗi 97% trở lại.

## Đối chiếu cuối lúc 14:15 giờ Việt Nam

Hai lượt quan sát liên tiếp lúc 14:14:58 và 14:15:14: 91 station trên hai AP; 72 MAC đã đăng ký có forwarding được bảo vệ, không có MAC chưa đăng ký nào được bộ kiểm tra ghi nhận là còn forwarding. Số station khác số registration và không phải số người có Internet. API health trả HTTP 200. Đây là bằng chứng tại thời điểm quan sát, không phải cam kết không thể tái phát qua API cũ.
