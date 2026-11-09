# Rà soát bảo mật, DHCP, Portal và reset phiên — 09/11/2026

> Cập nhật sau khắc phục: xem [Reset theo thiết bị và triển khai production](rolling-reset-production-2026-11-09.md). Các số đo/cảnh báo bên dưới là snapshot trước đợt sửa tiếp; không dùng chúng để mô tả phiên bản đang chạy.

Thời gian vận hành: UTC+7. Phạm vi: Controller/MikroTik đang cấu hình mặc định, máy chủ Portal và 73 AP guest online từ tầng hầm tới tầng 11. Đây là rà soát cấu hình, mã nguồn và log có kiểm chứng; không phải kiểm thử xâm nhập toàn diện hoặc nghiệm thu mọi điện thoại.

## Kết quả đo trước thay đổi

Mẫu log HTTP lấy từ 16:29:52 đến khoảng 17:07 ngày 09/11, sau bản `portal-discovery-dhcp-20261109`:

| Yêu cầu | Số lượt | Trung vị | P95 | Lớn nhất |
|---|---:|---:|---:|---:|
| Kết nối thành công, `/api/connect` 200 | 9 | 1.472 ms | 1.715 ms | 1.715 ms |
| Kết nối đang chờ, `/api/connect` 202 | 4 | 601 ms | 1.024 ms | 1.024 ms |
| Chuẩn bị Portal, `/api/portal` 200 | 10 | 842 ms | 1.273 ms | 1.273 ms |
| Nhận diện captive, `/api/captive` 200 | 345 | 681 ms | 3.732 ms | 10.859 ms |
| Nhận diện captive, `/api/captive` 503 | 54 | 1.282 ms | 10.166 ms | 11.217 ms |

Ngoài ra có 14 yêu cầu captive bị hủy ở proxy (499). Không cộng thời gian một phản hồi 202 vào thống kê thành công để gọi đó là thời gian toàn bộ lượt bấm. Một lượt bấm có thể gồm nhiều lần hỏi lại. Số lượt thành công còn nhỏ, chưa đại diện tải cao lúc 13:00.

Các IP 192.168.3.146, 192.168.0.172 và 192.168.2.62 có lỗi captive trong log nhưng không còn xuất hiện trong snapshot radio của lượt quét. Lease bound còn tồn tại không chứng minh điện thoại còn nối WiFi. Vì vậy không được quy toàn bộ 503 thành máy đang có mặt bị mất Internet, cũng không cấp quyền từ lease cũ.

Đo HTTPS trực tiếp trên LAN, giữ nguyên hostname/SNI và xác minh chứng chỉ: TCP khoảng 0,4 ms, hoàn tất TLS khoảng 77,7 ms, nhận byte đầu khoảng 86,5 ms. Chứng chỉ hợp lệ tới 15/05/2027. Chưa có bằng chứng TLS là nguyên nhân chờ AP nhiều giây.

## DHCP và thiết bị

- Đọc trực tiếp đủ **73 AP guest**, không lỗi SSH. Có thêm một AP chỉ phục vụ quản trị; một AP AC LR cũ không online.
- Chưa thấy IP AP online trùng hoặc nhiều lease bound cùng địa chỉ IP trong mẫu.
- DHCP tập trung trên MikroTik `dhcp-lan`, LAN `192.168.0.0/22`, gateway `192.168.0.1`, lease 8 giờ. AP chuyển tiếp DHCP; AP tầng 1 không tự sở hữu hoặc cấp một mạng IP khác với AP tầng 5.
- Pool có **919 địa chỉ**, đang dùng **262**, còn **657**. Bảng lease: 260 bound, 70 waiting, **2 conflict** tại `192.168.0.103` và `192.168.3.161`. Chưa xác định được chủ sở hữu đang hoạt động; ARP của hai địa chỉ ở trạng thái failed. Giữ cách ly của DHCP, không xóa conflict rồi phát lại mù quáng. Chưa có bằng chứng hai địa chỉ này gây lỗi Portal của các máy đã gửi ảnh.
- Option 114 được ép quảng bá URL HTTPS `/api/captive`; DNS nội bộ trỏ `wifi.nxbctqg.net` về `192.168.1.253`. Option 43 vẫn trỏ đúng Controller. Không đổi lease, xóa lease hoặc cấp IP mới khi roaming.
- T3-305 vẫn báo uplink **100 Mbps/full duplex**. Đây là điểm cần kiểm tra lại dây/cổng, chưa đủ để kết luận là nguyên nhân treo Portal toàn hệ thống.

## Tối ưu được triển khai trong lượt này

`readManagedApSnapshot` trước đây đọc lần lượt forwarding set, trạng thái hostapd và trạm cần xác thực. Sau khi xác thực SSH host key và MAC AP, các lệnh chỉ đọc độc lập được chạy song song trên cùng kết nối. Vẫn phải hoàn tất toàn bộ kiểm tra giao diện/BSSID/SSID, AUTH+ASSOC và forwarding trước khi chấp nhận kết quả. Không cache bằng chứng cấp quyền, không dùng lời báo thành công của Controller thay cho AP, không rút ngắn fence reset hoặc tự gia hạn phiên.

Thử đọc cùng AP trước sửa bằng cách tuần tự/song song xen kẽ trên HL-T6, T2-204 và T4-404: phần lệnh sau identity có trung vị khoảng **92,5 ms → 40,5 ms** trong 6 mẫu mỗi cách. Thời gian toàn bộ còn dao động theo AP/SSH; không diễn giải thành cam kết tốc độ Internet hoặc toàn bộ lượt bấm nhanh hơn cùng tỷ lệ. Đọc mã mới trên đại diện cả ba dòng AP hiện có: UAPA6B3, U7NHD và U7LR; các AP đời cũ vẫn có thể cần khoảng 1–2 giây cho một snapshot. Nếu không thấy MAC trên hostapd thì không xác nhận thành công.

Thay đổi bảo mật máy chủ: chỉ publish PostgreSQL 5432 và Redis 6379 trên **127.0.0.1**. Trước đó hai cổng bind mọi địa chỉ; Redis trả PONG không cần xác thực qua IP LAN. UniFi cho phép khách truy cập IP máy chủ Portal trong walled garden nên việc mở cả cổng dữ liệu trên máy này đặc biệt cần xử lý. Đã kiểm tra backend/frontend dùng loopback, giữ đúng volume dữ liệu và chuẩn bị bản sao riêng trước khi thay binding. Không đổi SSID, RF hoặc quyền Internet trên AP để thực hiện hardening.

## Quét thư viện production

`npm audit --omit=dev` trên đúng image xây dựng báo **14 mục phụ thuộc có cảnh báo: 2 critical, 8 high, 4 moderate**. Đây là số mục trong cây phụ thuộc, không phải 14 đường khai thác đã được chứng minh trên ứng dụng. Các dependency trực tiếp cần xử lý gồm Next.js, Swiper, Sharp và GrapesJS; công cụ cũng báo ExcelJS/UUID và các dependency gián tiếp.

Image hiện dùng Next.js 14.2.5. [Chính sách hỗ trợ chính thức](https://nextjs.org/support-policy) đã liệt kê 14.x là ngoài hỗ trợ. [Cảnh báo AVIF Image Optimization của Next.js](https://github.com/vercel/next.js/security/advisories/GHSA-2xp9-vwfh-vxw4) nêu bản vá từ 15.5.24/16.3.3; [cảnh báo Swiper](https://github.com/nolimits4web/swiper/security/advisories/GHSA-hmx5-qpq5-p643) nêu bản vá từ 12.1.2. Cần xác minh điều kiện khai thác và đường nhận dữ liệu không tin cậy; chưa thử khai thác RCE, tải tệp độc hại hoặc thực hiện thử phá dịch vụ.

**P0 tiếp theo:** nâng framework và bộ xử lý ảnh lên nhánh còn hỗ trợ, rà từng advisory theo tính năng thực sự sử dụng, đồng thời nâng Swiper/GrapesJS theo hợp đồng dữ liệu CMS. Gợi ý `fixAvailable` tự động của npm vẫn chọn Next 14.2.35 vì cùng nhánh; đó không phải bằng chứng bản này vá hết cảnh báo 2026. Chưa nâng major dependency trong đợt sửa nhỏ này: phải build và nghiệm thu Portal, CMS, ảnh/video, API, reset và captive trên staging trước khi thay runtime production. Các cảnh báo này vẫn tồn tại sau bản tối ưu đọc AP.

## Những việc cần ưu tiên tiếp

| Ưu tiên | Bằng chứng/rủi ro còn lại | Cải thiện đề xuất |
|---|---|---|
| P1 | Reset xử lý 4 máy đồng thời; mỗi pulse giữ ít nhất 8 giây, còn có đọc AP và dọn cache | Tách các trạng thái thu hồi → chặn → hạn mở lại → xác nhận thành các job bền vững. Khoảng giữ chặn không chiếm worker xử lý máy khác. Giữ recovery độc lập, khóa theo MAC, fence epoch và kiểm tra phiên mới. Chia hạn mức RPC theo AP/Controller, chưa tăng concurrency hàng loạt. |
| P1 | Nhiều truy vấn captive đọc đầy đủ Controller/DHCP rồi SSH; có đuôi trễ 10 giây | Đo riêng thời gian Controller, lease, chọn AP, SSH, native grant và readback bằng request ID không chứa token. Ưu tiên thao tác người dùng; giới hạn probe nền theo AP; chỉ coalesce metadata chỉ đọc có kiểm soát. Không cache `authorized=true` qua reset. |
| P1 | Không có rate limit trong handler đăng nhập quản trị; máy chủ còn mở 3000/3001, Controller 8443, MinIO 9000/9001 trên LAN | Giới hạn đăng nhập theo tài khoản/nguồn đã được proxy xác thực, thêm MFA cho quản trị. Tách giao diện quản trị và console MinIO khỏi mạng khách. Giữ đường media cần thiết; không chặn mù toàn bộ IP Portal. |
| P1 | API captive đã ràng buộc nguồn proxy; luồng Portal/connect ký MAC/AP nhưng chưa ràng buộc tương đương với nguồn LAN của lượt bấm | Bổ sung định danh nguồn đã được proxy niêm phong + đối soát lease cho yêu cầu cấp quyền, kiểm thử cả popup UniFi, mở lại Portal và roaming. Không tin `X-Forwarded-For` do client tự gửi. Đây là phát hiện từ mã, chưa khai thác cấp quyền từ xa. |
| P1 | Router cho phép quản trị từ cả /22; REST MikroTik đang dùng HTTP, Controller HTTPS bỏ xác minh chứng chỉ | Tách VLAN quản trị, giới hạn nguồn tới máy vận hành, triển khai TLS/chứng chỉ tin cậy cho REST và Controller. Phải giữ đường quản lý AP và DHCP/DNS/Portal khi chuyển; không đổi VLAN toàn hệ thống trong giờ làm việc. |
| P2 | Worker reset còn 11 bản ghi lịch sử bị chặn vì ngoài phạm vi sở hữu; `waiting=6`, không có lỗi xử lý ở snapshot | Dọn/đánh dấu lưu trữ bằng quy trình xác minh ownership, giữ audit. Tách cảnh báo lịch sử khỏi lỗi phiên đang online; không bỏ kiểm tra sở hữu để làm dashboard xanh. |
| P2 | 2 lease conflict, một uplink 100 Mbps; chứng chỉ Caddy là tệp tĩnh | Theo dõi ARP/DHCP decline và MAC đổi IP; xử lý thiết bị IP tĩnh sai dải khi có mặt. Cảnh báo pool trống dưới 20%, AP mất uplink, chứng chỉ còn dưới 30 ngày. |

Ví dụ sức chứa reset: **nếu** 100 máy đều cần pulse 8 giây và 4 slot đều bận chờ, riêng thời gian hold tương đương ít nhất khoảng 200 giây, chưa tính RPC. Đây là phân tích mã, không phải số đo rằng 100 máy hôm nay đã đợi đúng 200 giây. Đó là hạn chế kiến trúc quan trọng hơn việc bỏ HTTPS.

## HTTP, HTTPS và popup

Giữ hai đường: chuyển hướng **HTTP** để phát hiện mạng captive và **HTTPS CAPPORT qua Option 114** để thông báo phiên. Không bật can thiệp HTTPS của website bên ngoài. [RFC 8908](https://www.rfc-editor.org/rfc/rfc8908.html#section-4) yêu cầu API dùng HTTPS; [Apple](https://developer.apple.com/news/?id=q78sq5rv) và [Android](https://developer.android.com/about/versions/11/features/captive-portal) hướng dẫn dùng API bên cạnh các probe truyền thống. Vì vậy bỏ HTTPS toàn hệ thống sẽ làm giảm bảo mật và khả năng phát hiện Portal.

Thiết bị tự quyết định auto-join, popup hay thông báo “Đăng nhập mạng”. Hệ thống cần trả đúng URL captive nhanh, Portal mở thủ công được và kết nối thành công từ đúng AP hiện tại; không thể ép mọi iPhone/Android mở cửa sổ ngay khi máy ngủ. Bấm kết nối mới cấp phiên; polling không cấp Internet hoặc làm mới sự đồng ý.

## Kiểm chứng và nghiệm thu tiếp

- Tái hiện kiểm thử trễ lệnh trước sửa thất bại, sau sửa qua; thêm kiểm tra từ chối BSSID/SSID/state sai và forwarding set không đọc được.
- 752 kiểm thử liên quan ở 52 suite và TypeScript đạt trước build. Kiểm tra image và runtime ghi tại `outputs/portal-security-performance-2026-11-09-verification.json`.
- Kiểm thử trước đó lúc 16:05:58 trên riêng 192.168.2.51 đã được người dùng xác nhận tự popup và có Internet. **Không reset lại thiết bị hoặc toàn hệ thống trong đợt audit này.** Kết quả đó không thay cho nghiệm thu tải đông của image mới.
- Bước nghiệm thu kiến trúc reset tiếp: tải mô phỏng nhiều MAC ở mốc 13:00; máy online, máy ngủ và máy đi vắng quay lại; T1 → T5 trước xác thực; vào T2-204/T4-404; đổi MAC riêng tư và radio/controller cache lệch; worker restart khi đang chặn. Mục tiêu đề xuất khi AP khỏe: P95 nhận diện cần Portal ≤1 giây, P95 lượt bấm hoàn tất ≤3 giây, không trùng cấp quyền hoặc kéo dài quá reset. Đây là mục tiêu cần đo, chưa phải cam kết hiện đã đạt.

Các bằng chứng thô, bản sao dữ liệu và cấu hình được lưu riêng trong `.tmp/portal-security-perf-20261109/`, không đưa mật khẩu/token hoặc dump vào báo cáo công khai.

## Kết quả triển khai thực tế

- Image `wifimarketing:portal-security-perf-20261109`, digest manifest list `sha256:4306b36128c1a58f4eb9a6af0913db14155f15a53411ee16ea493bccf57cdda5`, triển khai lúc khoảng **17:21:19**. Lượt dừng/khởi động dịch vụ mất 4,9 giây; không gửi lệnh reset AP/SSID hay thu hồi Internet khách. Giữ volume PostgreSQL/Redis, đã lưu Redis trước recreate.
- Host kiểm thử: 752/752, TypeScript đạt. Image production build đạt, hash nguồn đã đối chiếu; 48/48 bài kiểm tra trực tiếp phần AP sửa mới đạt trong container. Lượt hồi quy đầy đủ trong container ban đầu có 24 lỗi: 23 bài CAPPORT mock Prisma không được áp dụng và một bài transport timeout. Đã tái hiện nguyên 23 lỗi CAPPORT trên image production cũ; bài transport chạy riêng đạt. Không báo toàn bộ kiểm thử container xanh. Môi trường host dùng Node 22, container dùng Node 20; cần đồng bộ môi trường và xử lý mock/import trong CI.
- Xác nhận TCP: 127.0.0.1:5432/6379 vẫn kết nối được; 192.168.1.253:5432/6379 không còn kết nối được. Docker chỉ publish hai cổng trên 127.0.0.1, không publish IPv6 công cộng.
- Health qua HTTPS, health frontend/backend và trang Portal đều trả 200. Lượt đầu API captive của ba phiên còn hợp lệ trả 200 `captive:false`: 192.168.2.51 khoảng 1.080 ms, 192.168.3.42 khoảng 2.041 ms, 192.168.3.174 khoảng 776 ms. Không so ba mẫu này với thống kê `/api/connect` để tuyên bố mức tăng tốc toàn bộ lượt bấm. Một IP khác 192.168.3.135 trả 503; đối chiếu lúc 17:23:28 thấy lease vẫn bound nhưng không còn Controller association hoặc hint radio gần đây. Không cấp quyền từ lease cũ.
- Observer sau restart vẫn đọc 73 AP, không lỗi; prewarm đã hết hàng đợi ở snapshot 17:23:29. Worker reset giữ 11 bản ghi lịch sử bị chặn vì phạm vi sở hữu, 6 waiting và 0 lỗi xử lý; không bỏ kiểm tra ownership để che cảnh báo.
