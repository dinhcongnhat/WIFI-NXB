# Giữ liên tục mốc vắng và ngưỡng 15 phút — 16/11/2026

## Yêu cầu

Phiên chiều đang ACTIVE có ngưỡng vắng 15 phút. Một lần mất kết nối đã xác nhận không được biến thành một lần mất kết nối mới chỉ vì giám sát AP tạm thiếu dữ liệu. Từ mốc đã xác nhận, đủ 15 phút vắng liên tục (trừ thời gian giải lao cấu hình) chuyển Vắng quá ngưỡng. Chỉ bằng chứng kết nối lại thực tế trên một trong hai AP mới chấm dứt lần vắng đó.

## Bằng chứng

Log lúc 14:52:37 ghi nhiều SYSTEM_SYNC với previousStatus TEMPORARY_ABSENT. Khoảng 3 giây sau, nhiều DISCONNECT được tạo lại với absentStartedAt mới lúc 14:52:40 dù không có kết nối lại. Mã cũ dùng `currentState.status === 'UNKNOWN' ? now : currentState.absentStartedAt || now`, làm mất mốc trước đó.

Kiểm tra lịch sử interval lúc 14:56: có 41 registration vắng/chưa xác định, trong đó 29 mốc đã bị đặt lại; chênh lệch lớn nhất 79 phút. Đây là kiểm tra lịch sử, chưa phải số thiết bị thật đang mất Internet.

Ngoài ra, live-presence giữ lại dòng Controller cũ khi AP tương ứng đọc lỗi. Dòng cũ có thể bị hiểu là kết nối lại và xóa timer. Không thể dùng dòng Controller cũ để kết luận máy đã trở lại phòng họp.

## Sửa mã

- `state-machine.ts`: khi đã xác nhận TEMPORARY_ABSENT hoặc ALERT_ABSENT, lỗi giám sát không đổi nhãn thành UNKNOWN và không xóa mốc. Interval thiếu dữ liệu vẫn được ghi UNKNOWN cho thống kê thời gian, tách biệt với trạng thái mất kết nối gần nhất đã biết.
- Nếu mốc vắng liên tục đạt 15 phút, chuyển ALERT_ABSENT và ghi cảnh báo một lần, kể cả lượt giám sát đang thiếu dữ liệu. Không bắt đầu đếm mới khi dữ liệu trở lại. Thời gian giải lao vẫn được loại trừ.
- `absence-continuity.ts`: phục hồi mốc từ ABSENT đầu tiên sau interval PRESENT gần nhất; UNKNOWN ở giữa không được coi là hiện diện. Không bịa mốc từ lastSeenAt khi chưa có bằng chứng mất kết nối.
- `monitor.ts`: truyền loại interval đang mở, nối đúng UNKNOWN/ABSENT, phục hồi cảnh báo đã có trong cùng lần vắng để không tăng cảnh báo lặp. Không sửa cứng trạng thái hàng loạt; worker đánh giá lại bằng quan sát thực tế.
- `live-presence.ts`: trên hai AP phòng họp, chỉ station đọc trực tiếp từ AP được dùng làm bằng chứng kết nối lại. Khi không đọc được AP, Controller row cũ không reset mốc vắng. Kết nối thực tế trên AP còn lại vẫn được công nhận.

## Phạm vi

Không thêm lệnh kick, unauthorize, đổi AP/radio, DHCP, gateway hoặc cấu hình phiên. Sửa state/interval của giám sát, giữ nguyên luồng khách mời và admission đã triển khai trong cùng đợt. Người đã kết nối lại thực tế được chuyển Hiện diện, không giữ nhãn vắng vĩnh viễn.

Backend build từ image guest-view đang chạy, chỉ thêm bốn file của sửa lỗi hiện diện. Frontend tiếp tục dùng image đã có bảng Khách mời. Kiểm tra compiler/TypeScript trong build, health, trạng thái phiên và diễn tiến monitor sau triển khai; không chạy tải lên hệ thống đang họp.

## Kết quả sau triển khai lúc 15:03 giờ Việt Nam

Backend `wifimarketing:meeting-stable-absence-20261116`, frontend `wifimarketing:meeting-guests-ui-final-20261116`. Health HTTP 200. Phiên vẫn ACTIVE, lịch/SSID/AP giữ nguyên theo đối chiếu ảnh chụp trước triển khai; ngưỡng 15 phút không đổi.

Kiểm tra lịch sử mốc sau các chu kỳ worker: số mốc còn bị reset so với chuỗi interval là 0. Tại 15:03:13 có 28 ALERT_ABSENT, 21 TEMPORARY_ABSENT và 46 PRESENT; không có TEMPORARY_ABSENT nào đã đủ 15 phút mà chưa được cảnh báo, không có chuyển TEMPORARY_ABSENT/ALERT_ABSENT sang UNKNOWN sau deployment lúc 15:01:47. Số lượng trạng thái là snapshot, không phải giới hạn số người sử dụng Internet.

Chưa có điện thoại trực tiếp để kiểm chứng popup captive trên iOS/Android. Không chạy test suite hoặc tạo tải lên AP trong lúc họp; đã chạy production build, kiểm tra TypeScript và đối chiếu dữ liệu thực sau triển khai.
