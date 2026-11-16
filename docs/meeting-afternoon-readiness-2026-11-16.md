# Chuẩn bị WiFi phòng họp buổi chiều — 16/11/2026

Cập nhật sửa hiện diện và roaming lúc 13:54: [hiện diện khi chuyển AP](meeting-presence-roaming-2026-11-16.md).

## Phạm vi và thời điểm

Kiểm tra, xử lý lúc 13:04–13:10 giờ Việt Nam. Phiên sáng `24e3653c-5323-4867-9bd4-4abf11e8acef` đã ENDED, kết thúc 11:30. Phiên chiều `b7b92323-47ba-4cf5-bd87-a4a9834902d0` bắt đầu 13:30, sở hữu hai AP T11 và SSID WIFI PHÒNG HỌP. Hệ thống cho phép mở biểu mẫu trước giờ bắt đầu; thời gian điểm danh tính theo lịch phiên.

## Phát hiện và xử lý

125 ledger của phiên sáng đã revoked và Controller không còn native grant hiệu lực cho các MAC đó. Tuy nhiên, forwarding set `guest_authorized_mac` trên AP T11 - 2 còn 125 MAC, AP T11 - 1 còn 124 MAC của phiên sáng. Luồng cleanup trước đó chỉ xác minh native revoke rồi đánh dấu hoàn tất, chưa dọn forwarding cache AP. Không thể coi revoke trên Controller là bằng chứng AP đã chặn quyền cũ.

Đã dọn chính xác 125 MAC của phiên sáng trên cả hai AP. Mỗi MAC được giữ khóa phiên trong lúc xử lý, kiểm tra ledger vẫn thuộc đúng thế hệ revoked của phiên sáng, kiểm tra không có consent mới còn hiệu lực hoặc native grant mới trước khi xóa. Không flush cả set, không xóa quyền theo subnet, không tạo consent hoặc điểm danh hộ. Readback sau xử lý: **0 MAC phiên sáng còn trong forwarding set trên mỗi AP**, **0 native grant phiên sáng còn hiệu lực**.

Đã sửa `src/lib/attendance/meeting-access-cleanup.ts` để các lần kết thúc họp tiếp theo gọi `clearGuestCache` và chờ xác minh trên cả hai AP phòng họp trước khi lưu ledger revoked. AP chưa xử lý xong được lưu vào `cachePending`; hàng đợi cleanup tiếp tục giữ công việc để thử lại. Thiếu khả năng readback không được coi là thành công. Generation và trạng thái phiên được kiểm tra lại trước tác động để bảo vệ đăng nhập mới.

## Áp dụng

Backend image: `wifimarketing:meeting-cleanup-20261116`, process bắt đầu 13:08:09. Image được tạo từ bản backend đang chạy, cập nhật đúng compiled chunk chứa cleanup và source tương ứng; đã kiểm tra cú pháp chunk bằng `node --check`. Không chạy full Next build hoặc bộ test trong lượt vận hành này. Không đưa các thay đổi source/schema khác trong workspace vào image. Hash source cleanup và bản sửa SSID UTF-8 trong container khớp workspace ở thời điểm kiểm tra. Frontend, database, AP, radio và DHCP không restart.

## DHCP và đường mở Portal

- DHCP mặc định đúng ROUTER 1, server `dhcp-lan` đang bật; chưa thấy lease có trạng thái conflict.
- Network `192.168.0.0/22` phát gateway/DNS `192.168.0.1`; Option 114 trỏ `https://wifi.nxbctqg.net/api/captive`.
- DNS Portal nội bộ trả `192.168.1.253`. UniFi dùng Portal custom tại IP này, giữ đường preauthorization tới Portal qua LAN và IP public dự phòng.
- Giữ 125 DHCP lease của thiết bị phiên sáng. Đây là ánh xạ IP–MAC, không phải quyền Internet. Xóa lease phía server không buộc điện thoại bỏ địa chỉ nó đang giữ và có thể làm bước xác minh nguồn DHCP của Portal bị gián đoạn. Quyền cũ cần thu hồi nằm ở native grant và forwarding set; cả hai đã được đối soát như trên.

## Kết quả kiểm tra phía server

Lúc **13:09:26**, đọc qua backend production cho MAC/IP của một thiết bị thật vừa được quan sát trên AP phòng họp, dùng thông tin nguồn đã xác minh của hệ thống. Chỉ gọi GET đọc trạng thái; không gửi form, không cấp quyền:

| Kiểm tra | Kết quả |
| --- | --- |
| `/api/captive` | HTTP 200, `captive:true`, có URL Portal, 880 ms |
| `/api/portal` | HTTP 200, đúng ID phiên chiều, startTime 13:30, `isAlreadyRegistered:false`, `connectionPending:false`, 1.128 ms |
| HTTPS `/portal` | HTTP 200, TLS verify thành công |
| Backend health | `ok` |
| Worker WiFi phòng họp lúc 13:10 | `active`, đúng owner phiên chiều |

Thiết bị phiên sáng không được mang điểm danh sang phiên chiều. Đường mở Portal của thiết bị vừa đọc không ở trạng thái chờ xác minh AP. Bản sửa giải mã SSID tiếng Việt gây kẹt ở 97% buổi sáng vẫn được giữ trong backend mới.

Người quản trị không có điện thoại để thử lúc chuẩn bị. Chưa xác nhận popup thực tế trên iOS/Android hoặc grant sau khi người dùng điền biểu mẫu chiều. Kết quả server xác nhận mạng yêu cầu đăng nhập và trả đúng biểu mẫu phiên mới; không coi đây là bảo đảm hệ điều hành luôn tự mở cửa sổ trên mọi thiết bị.

Chứng cứ vận hành cục bộ: `.tmp/meeting-afternoon-20261116/`. Dữ liệu chi tiết theo MAC được giữ trong file cục bộ, không đưa vào tài liệu công khai.

## Kiểm tra lại và restart theo yêu cầu lúc 13:15–13:16

- Khởi động lại backend lúc 13:15:18, chờ health `ok`, rồi khởi động lại frontend lúc 13:15:32. Giữ nguyên image đã triển khai và quyền thiết bị; không reset AP, DHCP hoặc campaign.
- Frontend báo Ready trong 365 ms. HTTPS Portal HTTP 200, TLS verify thành công; health qua domain trả `ok`.
- Worker phòng họp đã có chu kỳ mới sau restart lúc 13:16:21, trạng thái `active`, đúng owner phiên chiều. Không chỉ dựa vào snapshot Redis trước restart.
- Readback AP lúc 13:15:35: cả hai AP chưa có station phòng họp, không có mục forwarding phiên sáng; Controller không có native grant sáng còn hiệu lực. Phiên chiều chưa có đăng ký hoặc consent cấp quyền. Vì vậy chưa có cơ sở xác nhận độ ổn định Internet thực tế trên điện thoại trong phiên chiều.
- Log frontend từng có `ECONNREFUSED` khi backend restart trước đó; ba phút trước lượt restart mới không lặp lỗi này. Cửa sổ log kiểm tra ngay sau restart mới không thấy lỗi ứng dụng trong các mẫu tìm kiếm; đây là kiểm tra vận hành ngắn, không phải chứng nhận hết lỗi hoặc audit toàn bộ firmware thiết bị.

## Kiểm tra nhanh mất kết nối lúc 13:40–13:42, chỉ đọc

Snapshot 13:40:34 có 68 đăng ký: 64 hiện diện, bốn tạm mất kết nối. Đối chiếu bốn MAC đó lúc 13:41:18: consent đều ready, ledger phiên chiều active, native grant còn hiệu lực; forwarding entry còn trên cả hai AP. Hostapd trên cả hai radio phòng họp không thấy association của bốn MAC; Controller cũng không có chúng trong danh sách station hiện tại. Vì vậy tại thời điểm đọc, vấn đề thuộc trạng thái kết nối radio/thiết bị rời mạng, không phải quyền Internet hết hạn hay đang chờ grant. Không đủ log lịch sử để kết luận nguyên nhân radio cụ thể của từng máy.

| Người tham dự | Lần cuối được thấy, giờ Việt Nam | Kết quả đọc trực tiếp |
| --- | --- | --- |
| Nguyễn Văn Thọ | 13:33:33 | Không association; grant vẫn hiệu lực |
| Đinh ái minh | 13:33:33 | Không association; grant vẫn hiệu lực |
| Trần Hồng Loan | 13:35:45 | Không association; grant vẫn hiệu lực |
| Trần Minh Thùy | 13:36:27 | Không association; grant vẫn hiệu lực |

Các trường hợp hồi phục: Trần Thuý Hằng mất dấu khoảng 15 giây rồi trở lại; Trần Xuân Nam khoảng 42 giây; DANG THANH TUAN khoảng 48 giây, đồng thời chuyển AP. Lượt Controller 13:41 vẫn ghi nhận ba thiết bị authorized. Hoàng Thị Thu Hường có nhiều sự kiện ROAM_AP; AP T11 - 1 ghi sự kiện gửi disassociation lúc 13:39:52, sau đó Controller vẫn ghi nhận authorized. Chưa đủ bằng chứng xác định nguyên nhân AP chủ động disassociation trong trường hợp này.

Một sự kiện khác lúc 13:40:32 ghi AP nhận disassociation từ thiết bị Lê Đình Trọng (reason 8); quyền phiên chiều vẫn còn. Đây là bằng chứng hướng sự kiện cho trường hợp này, không chứng minh người dùng tự tắt WiFi và không suy rộng cho mọi máy mất kết nối.

Không ngắt/kick/block/thu hồi quyền, không restart, không thay radio/roaming hoặc sửa bản ghi điểm danh trong lượt kiểm tra này. Chứng cứ theo MAC được giữ cục bộ trong `disconnect-db.json`, `disconnect-ap-proof.json` và snapshot cùng thư mục chẩn đoán.

Đọc lại 13:42:02: 70 đăng ký, 62 hiện diện và tám tạm mất kết nối; 73 consent ready, một resolving. Số thiết bị mất dấu có biến động trong khi kiểm tra; không coi các lần tự phục hồi là bằng chứng mọi kết nối đã ổn định.
