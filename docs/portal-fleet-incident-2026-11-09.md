# Sự cố No Internet/không mở Portal sau reset

Ngày 2026-11-09, thời gian vận hành UTC+7.

## Quan sát trực tiếp

- Đọc đủ 73 AP guest đang online, gồm AP hành lang, phòng và tầng hầm; không có lỗi SSH trong lượt quét. Không thấy IP quản trị AP online trùng nhau hoặc nhiều lease bound cùng IP. Một AP `AC LR` cũ không online; AP quản trị phòng 702 chỉ phát SSID quản trị/WFH.
- Trong 115 MAC có trong snapshot NXBST-2026, có 16 MAC thiếu quyền chuyển tiếp. Đọc lại hostapd và DHCP trước khi thực hiện bất kỳ cấp quyền nào: 11 máy được cấp lại phiên thường và xác nhận quyền tại AP, gồm 901, HL-T9, 907, 507, 502, 504, 804, 807, 701, 202 và sảnh T1. Không tạo miễn xác thực vĩnh viễn hay ghi nhận điểm danh thay người dùng. Năm máy còn lại gồm bốn trạng thái radio/chậm phản hồi cần đọc lại và một máy có IP 10.1.0.102, không có định danh DHCP hợp lệ trên mạng guest /22.
- MAC 46:6E:14:6A:97:EA / 192.168.3.182 có một lần API captive trả 503 lúc 15:40:27, kéo dài 9,62 giây. Không có lượt xác thực của MAC này trong backend. Đến thời điểm dò trực tiếp toàn bộ radio, máy không còn hiện diện; người dùng sau đó xác nhận có vẻ máy đã tắt WiFi. Không cấp quyền dựa vào lease lưu lại.
- MAC 46:58:F4:CB:D3:35 ở phòng họp 902 có hostapd xác nhận kết nối, nhưng đọc identity AP mất 3.061 ms, toàn bộ bước kiểm chứng mất 3.538 ms. Giới hạn 3.000 ms trước đây loại bỏ một quan sát hợp lệ; log captive của IP 192.168.3.42 có các lượt 503 quanh 3,2 giây.

## Sửa nguyên nhân

API captive phân biệt thông báo cần xác thực với xác nhận đã có Internet. Sau khi kiểm tra nguồn proxy, định danh Controller duy nhất, lease DHCP, WLAN/chiến dịch được quản lý, AP online có pin, phiên/reset và quyền native, nếu kể cả AP đang cho chuyển tiếp cũng không thể làm phiên này hợp lệ thì trả ngay `captive:true` cùng link Portal. Không chờ đọc SSH để thông báo một phiên đã hết hạn/chưa xác thực. Trước trả lời vẫn đọc lại ledger và epoch để chống thay đổi đồng thời.

Đường nhanh này không cấp quyền, không trả `captive:false`, không suy đoán SSID chỉ từ DHCP và không thay cơ chế kiểm chứng AP khi bấm kết nối. Phiên đang hợp lệ muốn được xác nhận có Internet vẫn phải có bằng chứng radio/forwarding mới từ AP có SSH pin. CAPPORT và bước theo AP khi cấp quyền dùng cùng giới hạn 5 giây thay vì 3 giây, vẫn nằm trong giới hạn tổng của yêu cầu.

Bổ sung trường hợp cache IP của Controller/AP còn trống hoặc `0.0.0.0` sau kết nối radio: chỉ dùng IP từ lease bound đã kiểm tra khi có bằng chứng hostapd mới của đúng MAC/WLAN trên AP có pin. Đây là xử lý cache chưa học IP; một IP khác đã có giá trị vẫn bị từ chối. Không tạo trạm radio giả, không suy đoán SSID/AP từ DHCP và không dùng riêng DHCP để xác nhận Internet. Năm bài kiểm tra tái hiện trường hợp này trước sửa và qua sau sửa, gồm một trường hợp phiên hợp lệ vẫn phải có radio, native grant và epoch đúng.

Không thay RSSI, công suất, kênh, SSID hay DHCP. Không bật/tắt SSID toàn hệ thống, không reset toàn chiến dịch để thử.

## Thử reset trên điện thoại thật

IP 192.168.2.51 được xác định bằng lease đang bound là MAC 3A:10:9B:C5:37:D7, AP HL-T6. Đã kiểm chứng phiên Internet đang hợp lệ trước thử. Lúc **16:05:58** tạo intent hết phiên riêng máy theo cùng cấu trúc queue của reset giờ làm việc (`pending`, hết hạn, boundary/queuedAt và retry). Worker production tự thu hồi native, dọn cache, ngắt tạm và mở lại; không sửa epoch toàn chiến dịch hay giờ hệ thống.

Worker xác nhận nhả chặn khoảng **16:06:14**; API lúc 16:06:21 trả 200, `captive:true`, đúng MAC và Portal. Người dùng xác nhận **tự hiện Portal và bấm kết nối có Internet**. Đây là kiểm tra đường worker hết phiên trên một máy; không phải dời đồng hồ hoặc chạy lại boundary 13:00 cho toàn bộ người dùng. Không reset thêm máy này sau khi người dùng xác nhận.

## Kiểm chứng và giới hạn

Ba bài kiểm tra tái hiện lỗi trước sửa: AP cần 3,5 giây bị timeout ở bước captive/cấp quyền; phiên đã reset không thể quảng bá Portal khi SSH AP tạm thời không đọc được. Bổ sung tám trường hợp bảo vệ lease, wired, WLAN, ownership, IP trùng, pin và hai cuộc đua reset/ledger.

Kết quả hồi quy, build, hash và đối soát HTTP production được lưu trong `outputs/portal-fleet-incident-2026-11-09-verification.json`. Cần phân biệt xác nhận quyền chuyển tiếp AP với kiểm tra Internet trên điện thoại. Không thể bảo đảm tự bật popup trên mọi hệ điều hành, đặc biệt khi máy tắt WiFi hoặc ứng dụng chỉ dùng HTTPS. Giữ Option 114 và chuyển hướng HTTP cùng hoạt động; không bỏ HTTPS của API captive.

Worker reset còn báo 11 bản ghi lịch sử ngoài phạm vi WLAN hiện tại; không bỏ kiểm tra ownership để xóa cảnh báo. Thiết bị dùng IP ngoài dải DHCP hợp lệ cần kiểm tra cấu hình IP của thiết bị trước khi kết luận lỗi cấp quyền Portal.

## Đối soát triển khai

Bản đầu chạy lúc 16:19:33. Trước triển khai, API của 192.168.3.42 trả 503 trong 3.324 ms; sau triển khai trả 200 `captive:true` và đúng Portal trong 275 ms. API của 192.168.2.51 và một máy đã khôi phục vẫn trả `captive:false`. Worker đọc 73 AP, 0 lỗi; prewarm không còn đích chờ trong lượt kiểm tra.

Lượt khôi phục bổ sung xác nhận thêm bốn máy, tổng 15 MAC được cấp lại quyền tại AP. Một máy đã đi khỏi AP trong lúc đối soát; không dùng snapshot cũ để ép cấp. Máy Intel ở T3-Bãi Xe, MAC 8C:8D:28:C0:38:98, vẫn dùng 10.1.0.102 và không có lease bound guest hợp lệ; cần kiểm tra IP tự động trên chính thiết bị, không mở rộng route/NAT toàn mạng để hợp thức hóa IP sai dải.
