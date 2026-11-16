# Sự cố WiFi phòng họp — 16/11/2026

Chuẩn bị phiên chiều 13:30, dọn quyền AP còn sót và sửa cleanup: [biên bản phiên chiều](meeting-afternoon-readiness-2026-11-16.md).

## Phiên bị ảnh hưởng

Phiên ACTIVE bắt đầu 08:20 giờ Việt Nam, ID 24e3653c-5323-4867-9bd4-4abf11e8acef. Hai AP: PHÒNG HỌP T11 - 2 (192.168.0.28) và PHÒNG HỌP T11 - 1 (192.168.0.27). Người dùng báo có máy dừng ở khoảng 97%, cửa sổ captive đóng hoặc quay lại màn hình xác minh.

## Nguyên nhân đã xác định

hostapd_cli trả SSID tiếng Việt dưới dạng printf-encoded bytes, ví dụ WIFI PH\xc3\x92NG H\xe1\xbb\x8cP. mca-dump và campaign trả chuỗi Unicode WIFI PHÒNG HỌP. Ba vị trí kiểm tra control socket trong src/lib/network/ap-ssh.ts so sánh trực tiếp hai biểu diễn, nên từ chối bằng chứng radio hợp lệ. Lỗi bị lớp association chuyển thành unavailable/ASSOCIATION_PENDING. Những người đã bấm kết nối tiếp tục chờ; retry và poll làm hàng đợi AP tăng thêm.

Đối chiếu trực tiếp trên cả hai AP xác nhận state=ENABLED, đúng interface/BSSID và client có flags AUTH/ASSOC. AP SSH và mca-dump phản hồi dưới một giây trong lượt đọc đầu. Worker grant khi đó có 31 lượt pending, lâu nhất trên 12 phút; một thời điểm tiếp theo lên 45 lượt pending. Riêng phiên họp mới chỉ có một lượt ready trước khắc phục. Đây là lỗi so sánh biểu diễn tên mạng, không phải bằng chứng AP mất nguồn.

Ngoài ra, tác vụ prewarm đọc cả fleet nhưng đang dùng ưu tiên interactive, tranh tài nguyên với người đang mở Portal.

## Khắc phục

- Thêm decodeHostapdSsid để giải mã byte escape thành UTF-8 trước khi so SSID tại cả ba vị trí xác minh AP, observer và disconnect. Escape không hợp lệ vẫn bị từ chối. Không thay điều kiện MAC, BSSID, interface, trạng thái association, native forwarding, chữ ký consent hoặc DHCP binding.
- Đặt việc đọc AP của prewarm thành background để áp dụng giới hạn tác vụ nền hiện có.
- Áp dụng backend image wifimarketing:meeting-recovery-20261116. Do cuộc họp đang diễn ra, image được tạo từ backend đang chạy, cập nhật đúng các compiled chunk tương ứng và hai source file; đã kiểm tra cú pháp chunk. Không tuyên bố đã chạy full build hoặc bộ test trong lượt xử lý khẩn này. Source đã sửa để lần build đầy đủ tiếp theo bao gồm bản sửa.
- Sau khi dừng process backend cũ, đưa bảy consent đang xử lý trở lại hàng đợi, tăng revision và bỏ lease cũ. Không tạo consent mới, không gia hạn consent đã hết hạn; worker tiếp tục kiểm tra đầy đủ trước cấp quyền.
- Frontend giữ image CMS đang dùng. Không đổi credential, reset AP, xóa lease DHCP, đổi SSID hoặc kết thúc phiên họp.

## Kết quả quan sát

- Các lượt ready của chính phiên họp tăng lần lượt 1 → 15 → 32 → 63 → 80 → 87 → 90 sau sửa. Lúc 08:50:03 có 90 MAC khác nhau đã ready, còn sáu lượt chờ xác minh association (ba resolving, ba retryable). MAC khác nhau không mặc định là số người duy nhất. Trước đó, số pending trên toàn worker đã giảm từ 45 xuống khoảng chín.
- Tại lượt đọc AP 08:47, AP T11 - 1 có 18 lượt consent đang gắn AP và cả 18 ready; AP T11 - 2 có 64 lượt đang gắn AP, 62 ready và hai đang granting. Một số lượt cũ vẫn pending vì thiết bị không còn association; không bỏ xác minh để cấp quyền cho các lượt này.
- Số station đã được AP ghi nhận authorized tăng từ 0 và 2 ban đầu lên 62 và 18 tại lượt đọc 08:47. Snapshot AP có thể tạm thiếu VAP khi đang cập nhật; không diễn giải snapshot thiếu thành chứng cứ tất cả client đã offline.
- Phiên họp tiếp tục ACTIVE; HTTPS health trả ok. Hash hai source file trong container khớp workspace.
- Người dùng đã thử lại trên máy vừa bị kẹt và xác nhận: “Đã vào được Internet”. Xác nhận này thuộc máy được thử; không suy ra mọi điện thoại đều đã được nghiệm thu.

Chẩn đoán cục bộ không chứa credential được lưu trong .tmp/meeting-incident-20261116/. Các log kỹ thuật có thể chứa MAC nên không đưa vào tài liệu chia sẻ công khai. Không rewrite lịch sử Git hoặc commit các thay đổi có sẵn của người dùng trong lượt này.

## Xử lý riêng thiết bị chưa điểm danh, 09:06–09:15

### Phân loại trước khi tác động

Danh sách chưa điểm danh lấy từ `AttendanceUnregisteredClient`, được monitor cập nhật từ `stat/sta` của Controller. Danh sách này mô tả thiết bị chưa gắn với đăng ký điểm danh; nó không xác nhận thiết bị đang bị chặn Internet. Khi bắt đầu đối chiếu có 22 dòng, trong đó có thiết bị đã có native grant còn hiệu lực. Vì vậy không dùng danh sách này làm lệnh ngắt hàng loạt.

Đã đọc trực tiếp cả hai AP, kiểm tra host key đã pin, AP identity, VAP, SSID/BSSID, hostapd association, station authorization và `guest_authorized_mac`. Đã đối chiếu thêm đăng ký hiện tại, consent, ledger, guest skip và native grant. Các máy có bất kỳ bằng chứng cấp quyền nào đều được bảo vệ. Snapshot thiếu VAP được bỏ qua; không suy luận thành máy đang lỗi.

### Thao tác đã thực hiện

- Ngắt radio riêng 14 MAC chưa điểm danh, chưa có consent đang xử lý, chưa có ledger bảo vệ và chưa có quyền Internet. Mỗi MAC nhận đúng một lệnh `hostapd_cli deauthenticate` trên VAP phòng họp đã xác minh.
- Giữ khóa phiên theo MAC của ứng dụng trong lúc xử lý và kiểm tra lại trạng thái ngay trước lệnh ngắt. Lượt đầu ngắt 12 MAC; lượt đọc lại chỉ xử lý hai MAC trước đó thiếu bằng chứng AP. Không lặp lệnh cho 12 MAC đã xử lý.
- Lượt đầu giữ nguyên năm dòng có bằng chứng authorization, một máy vừa đến, một máy không còn hiện diện/không xác định duy nhất và một máy được trạng thái ứng dụng bảo vệ. Hai dòng thiếu bằng chứng ban đầu được xác minh lại như trên.
- Không gọi block, forget, unauthorize, purge forwarding, reset campaign, đổi thiết bị chính hoặc xóa hồ sơ điểm danh. Không thay cấu hình WLAN/radio, DHCP, credential, image Docker hay restart dịch vụ trong lượt này.

Lệnh ngắt chỉ giúp thiết bị bắt đầu kết nối lại. Thiết bị tự kết nối lại nhưng chưa gửi biểu mẫu vẫn có thể xuất hiện trong danh sách. Không xóa dòng dữ liệu để làm giảm con số hiển thị; monitor sẽ quan sát lại thiết bị trong chu kỳ tiếp theo.

### Kết quả và giới hạn

- Lúc 09:15:12: phiên vẫn ACTIVE, 103 đăng ký, 101 consent ready và 101 ledger active; không có ledger active hết hạn hoặc bị yêu cầu reset. Có sáu consent còn granting/retryable. Đây là các chỉ số khác nhau, không quy đổi thành số người đang dùng Internet.
- Lượt đọc AP lúc 09:13:51: các consent đang gắn với hai AP đều ready (62 trên T11 - 2, 20 trên T11 - 1); AP tiếp tục RUN với uptime hơn 12 ngày. Không phát hiện pending consent đang gắn AP trong lượt đọc đó.
- Sau hỗ trợ có một thiết bị trước đó xuất hiện trong danh sách chưa điểm danh đã hoàn tất submit, connect/status và redirect. Thiết bị này không thuộc 14 MAC bị ngắt; không quy kết thành kết quả của thao tác ngắt.
- Đến 09:15, chưa MAC nào trong nhóm 14 đã hoàn tất đăng ký mới. Danh sách chưa điểm danh đang có 19 dòng; các máy cần mở lại Portal và gửi biểu mẫu. Việc ngắt không tự tạo điểm danh.
- Đọc lại lúc 09:17:20: 104 đăng ký, 103 consent ready, 103 ledger active; vẫn không có ledger active hết hạn hoặc yêu cầu reset. Danh sách chưa điểm danh còn 19 dòng. Backend vẫn giữ nguyên process bắt đầu 08:43:02; không triển khai hoặc khởi động lại trong lượt hỗ trợ này.
- Luồng giám sát điểm danh chỉ ghi nhận trạng thái và thời lượng, không gọi API ngắt WiFi. Một chu kỳ Controller không thấy thiết bị đã có thể chuyển trạng thái sang mất kết nối; nhãn này không đủ để xác định ai đã chủ động ngắt hoặc thiết bị còn dùng Internet qua AP khác hay không.
- Log AP có sự kiện thiết bị gửi disassociation reason 8 và có sự kiện roam. Chưa đủ bằng chứng kết luận nguyên nhân của tất cả các lần mất kết nối. Giữ nguyên cấu hình radio trong cuộc họp.
- Vẫn có lỗi HTTP 502/503 ở `/api/captive` trong cửa sổ quan sát. Đọc lại một máy vừa hoàn tất kết nối trả `captive:false`, AP/controller đều authorized. Máy còn lại không có association trực tiếp và trả trạng thái chờ AP. API này chỉ đọc trạng thái, không thu hồi quyền. Không tuyên bố toàn bộ lỗi captive hoặc tình trạng rớt kết nối trên mọi điện thoại đã được xử lý dứt điểm.

Chi tiết thao tác theo MAC và thống kê được lưu cục bộ trong `.tmp/meeting-stability-20261116/`; không đưa thông tin nhận dạng thiết bị vào báo cáo công khai.

## Kiểm tra yêu cầu mới, phiên ACTIVE lúc 11:03

### Hành vi được xác nhận

- Phiên trên hai AP phòng họp vẫn `ACTIVE`; luồng quản lý WiFi đang giới hạn SSID họp vào hai AP đích.
- Ảnh iPhone đặt `NXBST-2026` trong mục “Mạng của tôi” (mạng đã lưu), còn `WIFI PHÒNG HỌP` là mạng đang dùng. Snapshot VAP đọc được tại hai AP HL‑T11 và T11‑P.TrưngBày không thấy chúng phát `NXBST-2026`. Vì vậy ảnh không chứng minh SSID khách đang quảng bá tại hai AP này; không thay WLAN trong lúc họp.
- Danh sách “chưa hoàn tất điểm danh” là phát hiện station, không phải trạng thái quyền Internet. Đối chiếu cho thấy có station chưa đăng ký nhưng có native guest grant. Bản sửa worker chỉ thu hồi grant khi Controller và AP khỏe, đúng SSID/WLAN/AP họp, station được xác nhận authorized, đúng một grant native còn hiệu lực, và đăng ký vẫn thiếu hoặc đang `ALERT_ABSENT`. Thiếu hoặc mâu thuẫn bằng chứng thì bỏ qua và thử lại ở chu kỳ sau.

### Bản sửa cục bộ

- `ALERT_ABSENT` không tự đổi lại thành `PRESENT` khi radio xuất hiện; không cộng thời gian hiện diện cho trạng thái này. Người tham dự phải mở Portal và gửi lại biểu mẫu. Submit hợp lệ chuyển đăng ký về `PRESENT`, đóng interval vắng và mở interval hiện diện mới.
- API đăng nhập và CAPPORT giữ thiết bị ở trạng thái captive cho đến khi điểm danh đủ điều kiện; skip-as-guest và gia hạn quyền cũ không vượt qua điều kiện của phiên họp được quản lý.
- Worker roaming không khôi phục grant meeting cũ cho thiết bị thiếu đăng ký hợp lệ. Worker attendance chỉ ngắt native grant theo điều kiện chặt nêu trên; không reset session hoặc can thiệp grant của SSID thường.
- Các thay đổi hiện mới nằm trong workspace. Không phát hành image, restart backend, đổi WLAN, hoặc ngắt client trong lúc cuộc họp đang diễn ra.

### Xác minh

- `tsc --noEmit` thành công.
- Toàn bộ Vitest: 187 file qua, 2 file skip; 1.808 test qua, 11 test skip.
- `git diff --check` không có lỗi whitespace.
- Chưa nghiệm thu trên điện thoại thật sau bản sửa vì production chưa được cập nhật. Sau khi có cửa sổ triển khai an toàn, thử tại T11: máy chưa điểm danh phải được đưa về Portal, gửi biểu mẫu rồi mới kết nối Internet; máy `ALERT_ABSENT` phải làm lại tương tự; thiết bị đã điểm danh hợp lệ phải giữ Internet khi roaming giữa hai AP họp.
