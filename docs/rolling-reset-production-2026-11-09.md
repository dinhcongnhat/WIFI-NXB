# Reset theo thiết bị và khắc phục Portal — 09/11/2026

Giờ vận hành trong tài liệu: Việt Nam (UTC+7). Thay đổi phục vụ NXBST-2026 trên toàn bộ phạm vi AP guest do hệ thống sở hữu. Không thay RF, công suất, kênh, SSID hoặc lease DHCP. Không reset điện thoại 192.168.2.51 để nghiệm thu trong lượt này.

## Chính sách reset mới

**Chính sách hiện hành:** 13:00 chỉ bắt đầu hàng đợi bền vững theo MAC; không có giờ kết thúc 13:21 hoặc 13:21:30. Worker xử lý đến hết, qua tick/restart tiếp tục từ ledger. Máy chưa được nhận xử lý vẫn giữ quyền Internet. Lịch độc lập với IP/AP. **00:59 là cutoff chung cho toàn bộ consent phiên làm việc cũ**, theo phần điều chỉnh cuối ở dưới; mô tả trước đó về việc 00:59 cũng chạy hàng đợi rải lượt đã bị thay thế.

Worker nhận tối đa bốn lượt mỗi tick và tối đa một lượt trên một AP. Một AP có pulse chưa mở lại sẽ không nhận thêm lượt ở tick kế tiếp. Nếu bận, lượt còn lại chờ hàng đợi; không thu hồi quyền của máy chưa đến lượt chỉ vì đồng hồ vừa qua 13:00. Đây là hạn mức công việc, không phải cam kết mọi RPC luôn hoàn tất trong năm giây.

Mốc token xác thực chỉ đổi cho MAC đang được xử lý, trong khóa của chính MAC đó. Reset thủ công của quản trị viên vẫn giữ fence toàn chiến dịch. Một sự đồng ý mới sau 13:00 thuộc kỳ kế tiếp, không bị cuốn vào lượt reset cũ trong đợt hiện tại. Polling, roaming và prewarm không đổi thời điểm người dùng đã đồng ý.

Khoảng ngắt 10 giây được lưu thành intent bền vững trước khi chặn. Worker không đứng chờ hết khoảng này; bộ recovery riêng mở lại và đọc xác nhận UniFi. Intent còn lại sau restart vẫn được phục hồi. Không mở một block có sẵn của chính sách quản trị khác. Khi intent của hệ thống chưa mở lại xong, yêu cầu cấp quyền chờ thay vì tạo một grant bị chặn ngay sau đó.

Tách `workResetAt` (đến lượt xét reset) khỏi `expiresAt` (lease quyền Internet). Schema `workResetQueueVersion=1` dùng lease hữu hạn tối đa 24 giờ, luôn chặn tại hạn chiến dịch. Backend gia hạn từ khi còn dưới 30 phút, có xác nhận quyền hiện hữu trực tiếp trên AP, giữ nguyên thời điểm đồng ý và mốc reset. Cơ chế này thay dự phòng native ba phút của v2; 13:21 không còn là hạn cắt mạng. Backend phải hoạt động để gia hạn: mất backend quá toàn bộ lease hữu hạn vẫn có thể làm quyền hết hạn, cần cảnh báo vận hành. Lệnh thu hồi chạy ở lượt thực tế, không đợi hết dự phòng. Giữ mốc cấp quyền native gần nhất riêng với mốc đồng ý ban đầu, bao gồm cấp lại vì roaming/prewarm, để reset nhận đúng grant do hệ thống phát. Không coi grant không xác định là quyền có thể thu hồi tùy ý.

## Chuyển các phiên đang dùng

Chuyển đổi tối đa hai phiên mỗi tick. Chỉ ưu tiên MAC được Controller báo đang nối; trước khi điều chỉnh hạn phải đọc trực tiếp đúng AP, đúng WLAN/SSID, xác nhận quyền đang có và một native grant hợp lệ. Giữ `authorizedAt`, fence quản trị và IP; ghi intent chuyển đổi trước RPC, ghi hoàn tất sau kiểm tra hạn. Máy đã rời mạng không bị cấp lại quyền chỉ từ lease hoặc ledger cũ. Khi quay lại, hệ thống tiếp tục đối soát từ kết nối thực tế.

Trạng thái worker phân biệt tổng phiên có thể cần chuyển với phần Controller đang báo hiện diện. Không xóa các bản ghi chờ hoặc bỏ kiểm tra ownership để làm trạng thái xanh. Các bản ghi cũ ngoài phạm vi sở hữu vẫn được giữ để điều tra; chưa có bằng chứng đủ để tự dọn an toàn.

## Bảo mật và vận hành

- Caddy ghi đè định danh nguồn cho mọi yêu cầu HTTPS. Portal/discovery, resume và cấp quyền kiểm tra nguồn đã được niêm phong cùng lease bound duy nhất của MAC, kiểm tra lại trước thao tác cấp quyền. Header do khách tự gửi không trở thành định danh.
- Đăng nhập quản trị có hạn mức Redis atomic: 10 lượt/tài khoản và 60 lượt/nguồn trong 15 phút. Không xác thực khi bộ giới hạn không hoạt động; chờ Redis tối đa 1,5 giây. Khóa không chứa nguyên username hoặc IP.
- Nâng runtime lên Node 22.23.4, Next 16.4.5, React 19.3.1, Sharp 0.35.5. Chuyển API dynamic route sang async params, sửa tương thích kiểm thử CAPPORT và Excel export; bỏ dependency không sử dụng. `npm audit` cho cả cây dependency trả **0 cảnh báo** tại thời điểm kiểm tra, không phải chứng nhận ứng dụng không còn mọi lỗ hổng.
- 3000/3001, PostgreSQL 5432, Redis 6379 và MinIO 9000/9001 chỉ nghe trên loopback. Truy cập Portal và media qua HTTPS vẫn hoạt động; HTTP entry cổng 80 vẫn chuyển hướng tới Portal.
- Dịch vụ HTTP REST/WebFig của MikroTik chỉ nhận từ `192.168.1.253/32` và nguồn quản trị cũ `192.168.0.253/32`. Đã sao lưu, dựng rollback độc lập, đọc lại ACL và kiểm tra API sau áp dụng; rollback kết thúc mà không phải hoàn tác. Không thay ACL SSH/WinBox, DHCP, DNS hoặc tuyến Internet.
- Collector theo dõi pool/conflict DHCP, tốc độ uplink, heartbeat worker và hạn chứng chỉ; cảnh báo có chống lặp. Dữ liệu thiếu không biến thành giá trị khỏe giả. Lịch sử giám sát phân biệt metric không được hỗ trợ, giữ max thực của trend và lọc đúng khoảng thời gian sự kiện.
- Có request ID và thời gian từng bước source/context/authorization để tìm đuôi trễ; không ghi token hoặc mật khẩu vào log chẩn đoán này.

Giữ **HTTP discovery + HTTPS CAPPORT**. Đo trước đó chưa cho thấy TLS là phần gây chờ AP nhiều giây. Không can thiệp HTTPS của website bên ngoài. iPhone/Android quyết định thời điểm popup hoặc thông báo đăng nhập; server không thể bảo đảm mở cửa sổ khi mọi thiết bị đang ngủ.

## Kiểm chứng

- Kiểm thử mới: hàng đợi 35 máy cùng AP kéo dài 35 phút; tại 13:22 còn 12 máy chờ vẫn giữ quyền, cuối cùng xử lý đủ 35. CAPPORT vẫn `captive:false` cho máy có quyền đang chờ lúc 15:30. Kiểm tra gia hạn lease sau gần 24 giờ giữ nguyên consent, reset boundary và epoch.
- Mô phỏng 100 MAC qua 13:00: máy online, máy ngủ/vắng mặt, đổi AP và đồng ý mới sau mốc. Không reset trước lượt; không quá bốn công việc/tick; phiên mới giữ đến kỳ kế tiếp; độ trễ hàng đợi trong mẫu thấp hơn dự phòng native. Đây là mô phỏng với Controller giả lập, không phải đo tải 100 điện thoại thật.
- Kiểm tra pulse: mở lại đúng hạn, restart/recovery, lỗi block/unblock, mất lease, grant mới và block quản trị có sẵn.
- Hồi quy trên runtime mới, gồm kiểm tra Redis atomic với Redis tách riêng; build production và TypeScript đạt. Kết quả cuối được ghi ở phần triển khai bên dưới. Bảy bài còn bỏ qua thuộc fixture tích hợp quản trị/publishing chưa cấu hình; không tính là đạt.
- 14 bài trình duyệt đạt trên bản production: kết nối/chuyển hướng, phản hồi chậm, lỗi mạng ban đầu, thử lại khi transport đứng, video có tiếng và fallback khi không tải video. Test âm thanh đợi xác nhận video thực sự tiến trước lượt chạm thứ hai để không nhầm cử chỉ double-tap của trình duyệt thành sự kiện click.
- Kiểm tra nguồn hợp lệ đạt; MAC khác lease và header không niêm phong bị từ chối 403. Yêu cầu HTTPS giả header gửi qua Caddy cũng bị từ chối.
- Quét trước triển khai đọc đủ 73 AP guest, không lỗi SSH; tất cả 38 máy NXBST đang có mặt trong snapshot đều có ledger, không có grant online không được theo dõi. Có thêm một AP quản trị online; không gọi đó là AP guest thứ 74.
- Sau triển khai đầu: health HTTPS/HTTP entry/MinIO đạt; hai ảnh đã xuất bản qua `/api/media/` trả 200. Ba mẫu captive của máy còn quyền trả 200 `captive:false` (809/3.191/623 ms). Đây không phải số đo thời gian bấm “Kết nối ngay”, chưa đủ kết luận đạt P95 mục tiêu.

## Giới hạn còn cần xử lý riêng

- T3-305: AP bật autoneg, quảng bá 1/2,5 Gbps nhưng link partner chỉ quảng bá 10/100 Mbps. Cần kiểm tra cổng switch/PoE/dây; ép tốc độ trên AP có thể làm mất uplink. Đã có cảnh báo, chưa sửa được phần vật lý bằng mã.
- Ba địa chỉ conflict thuộc một MAC vắng mặt vẫn giữ cách ly; chưa có bằng chứng an toàn để phát lại. Không có bằng chứng chúng là nguyên nhân các máy đã gửi ảnh bị treo Portal.
- MFA cho tài khoản quản trị chưa triển khai/enroll. Tách VLAN quản trị và thay TLS quản trị MikroTik/Controller cần triển khai riêng có đường quản trị đã kiểm chứng. ACL hiện tại chỉ giảm phạm vi truy cập HTTP, không mã hóa đường quản trị trong cùng LAN.
- Chứng chỉ Portal hiện hợp lệ tới 15/05/2027; có cảnh báo hạn dùng nhưng chưa có thông tin tài khoản cấp chứng chỉ để tự động gia hạn tệp tĩnh.
- Chưa nghiệm thu popup trên điện thoại thật ở đợt 13:00 kế tiếp, chưa đo tải đông hoặc P95 thao tác mới sau triển khai. Không cam kết hết mọi lỗi trên mọi thiết bị từ kết quả mô phỏng.

## Triển khai thực tế

Bản đầu chạy backend/frontend lúc **19:23:39 ngày 09/11**. Giữ nguyên mốc `UNIFI_WORK_RESET_ROLLING_STARTED_AT=2026-11-09T12:21:51.637454+00:00` qua các lần cập nhật; không đổi mốc này mỗi lần restart. Proxy seal được triển khai trước khi bật source binding.

Bản hoàn thiện `wifimarketing:rolling-reset-production-20261109-v2` chạy backend lúc **19:31:14**, digest `sha256:e6790f785c467afa10b463813bd259f7ea3322fafd6336d2130c17839a18713e`. Đã đối chiếu hash **484 tệp runtime/public/config** với image đang chạy. Bộ kiểm thử cuối đạt **1.347 bài, 7 bỏ qua, 0 lỗi**; 14 bài trình duyệt trên cùng mã UI đạt. Một bài transport thật từng không ổn định trong lượt chạy đồng thời: đã yêu cầu chứng minh request tới server và socket đóng, dùng timeout client 1 giây và ngân sách test 10 giây để bao gồm kiểm tra đóng socket; không đổi timeout production để làm bài qua.

Snapshot lúc **19:35**: đã chuyển 30 phiên active, trải 21 hạn cá nhân; không còn phiên đủ điều kiện chuyển mà Controller đang báo hiện diện.129 phiên cần xét khi quay lại vẫn được giữ, không cấp lại từ dữ liệu vắng mặt. Worker reset `failed=0`, vẫn giữ 10 bản ghi ngoài phạm vi sở hữu và 5–6 waiting ở mẫu cleanup. Observer và prewarm đều đọc 73 AP, không lỗi; prewarm đã hết hàng đợi. Trong lúc khởi động/chuyển đổi có snapshot observer chỉ đọc 70/73; một lượt chẩn đoán chỉ đọc và các tick sau đều trở lại 73/73. Không xóa các cảnh báo tạm thời này khỏi bằng chứng.

DHCP network, Option114 và cấu hình WLAN đối chiếu trước/sau bằng nhau. Ba mẫu captive cuối trả 200 `captive:false` trong786/2.062/547 ms. Source binding hợp lệ đạt, MAC sai và request không niêm phong trả 403. [Kết quả máy đọc được](../outputs/rolling-reset-production-2026-11-09-verification.json) ghi phạm vi kiểm chứng và các việc còn cần nghiệm thu. Bản sao DB đã kiểm tra danh mục archive, `.env`, cấu hình cũ, image/hash nguồn, log kiểm thử và snapshot nằm riêng trong `.tmp/rolling-reset-20261109/`; không đưa dữ liệu thô hoặc secret vào tài liệu công khai.

Không hạ về image cũ sau khi đã chạy lượt reset đầu tiên mà không đánh giá marker từng MAC, native deadline và fence. Tắt rolling hoặc đặt lại mốc khởi tạo có thể tái tạo hiệu ứng đổi epoch đồng loạt. Ưu tiên sửa tiếp bằng phiên bản hiểu cùng schema và giữ nguyên mốc triển khai.

## Trigger giám sát bổ sung — hàng đợi không có giờ chốt

Bật bằng `UNIFI_WORK_RESET_DRAIN_ENABLED=true`, giữ nguyên rolling và mốc khởi tạo cũ. Worker roaming chạy liên tục, tick kế tiếp sau khi hoàn tất lượt trước; không chồng các lượt quét AP. Worker reset ghi thêm `queuePending`, `queueOldestAt`, `queueOldestAgeMs`; lease cần gia hạn được theo dõi trong adoption. RF quan sát trực tiếp cũng có thể kích hoạt gia hạn khi Controller chưa cập nhật vị trí.

- Phiên `pending` có consent, epoch và hạn hợp lệ: giữ ledger khi cửa sổ đợi trình duyệt hết; thử cấp lại tối đa một lượt/30 giây/MAC, dưới cùng khóa MAC. Snapshot cũ không được tái cấp một phiên vừa bị thu hồi hoặc thay thế.
- Phiên active thiếu quyền trên AP: tiếp tục đối soát/khôi phục hiện có, giữ consent. Đây là kiểm tra quyền forwarding; không đồng nghĩa đã đo thành công Internet đầu cuối trên điện thoại.
- Radio xác nhận chưa có quyền và không có consent còn hiệu lực: theo dõi 90 giây; nếu không có hoạt động Portal trong năm phút, kiểm tra health HTTPS, đúng AP/WLAN và không có native grant trước một pulse riêng MAC 10 giây. Tối đa hai ứng viên discovery/tick, một pulse/AP và một lần thành công/MAC/kỳ. Recovery bền vững chịu trách nhiệm mở lại sau restart. Không tạo quyền Internet thay consent, không gỡ block quản trị.
- Yêu cầu `/api/portal` đã qua kiểm tra nguồn đánh dấu hoạt động; CAPPORT polling không được coi là người dùng đã thấy Portal. Lỗi Portal origin khiến recovery báo lỗi và giữ nguyên kết nối.

Popup vẫn do iOS/Android quyết định. Giữ cả HTTPS CAPPORT và chuyển hướng HTTP; không bỏ TLS hoặc can thiệp HTTPS bên ngoài. Cần nghiệm thu thực tế sau 13:00; kiểm thử giả lập không chứng minh mọi điện thoại sẽ tự mở cửa sổ khi đang ngủ.

### Áp dụng hàng đợi tiếp tục đến hết

Release `wifimarketing:reset-drain-20261109-release`, image ID `sha256:15bf4243763c68e97f94da458ff1d2359838ac9e398f5c317d41cd4de12e9d32`, backend chạy **20:14:30 ngày 09/11/2026**. Cả backend/frontend đã bật drain, rolling và giữ nguyên baseline `2026-11-09T12:21:51.637454+00:00`. Chỉ khởi động lại hai dịch vụ ứng dụng; không ngắt SSID, đổi DHCP hoặc reset điện thoại để nghiệm thu.

Bản release build/TypeScript đạt, đối chiếu 361 tệp `src` với image không khác biệt. Kiểm thử trong chính image đạt **1.364 bài, 7 bỏ qua**, gồm Redis atomic tách riêng; **16 bài trình duyệt** đạt trên bản release. Trong một lượt chạy cùng lúc build, bài transport HTTP thật bị quá ngân sách 10 giây; giữ nguyên assertion/timeout production, chạy lại toàn bộ bộ kiểm thử trên release với hai worker khi build đã hoàn tất và không còn lỗi. Không tính bảy fixture tích hợp chưa cấu hình là đạt.

Snapshot đầu sau cập nhật: 73 AP guest được đọc, không lỗi AP; ba mẫu CAPPORT của máy đang có quyền trả 200 `captive:false`, source hợp lệ đạt và nguồn sai bị từ chối 403. DHCP network, Option114 và WLAN trước/sau bằng nhau. Chín phiên đã chuyển sang queue contract lúc 20:15:05, giữ nguyên thời điểm đồng ý, native lease khoảng 24 giờ; chuyển đổi/prewarm còn tiếp tục. Một MAC lịch sử ở trạng thái pending, hết quyền từ trước, có 380 lượt retry; lỗi reconnect của nó vẫn được báo trong status, không coi toàn bộ lịch sử là sạch lỗi. Kết quả cuối và giới hạn nghiệm thu nằm trong báo cáo máy đọc được riêng cho lần cập nhật drain.

Không hạ về image không hiểu `workResetQueueVersion=1` hoặc đặt lại baseline để rollback. Intent đã nhận lượt reset giữ nguyên `resetQueuedAt` khi thử lại để recovery không tạo lại pulse cho cùng một lượt. Chưa nghiệm thu trên điện thoại thật tại mốc 13:00 kế tiếp.

### Bổ sung điều kiện vận hành

Khi có lượt reset đến hạn, worker kiểm tra Portal origin trước khi nhận lượt thu hồi. Nếu health không trả đúng dịch vụ backend, ghi `resetPaused=true`, `pauseReason=portal-origin-unavailable` cùng số máy/tuổi hàng đợi; giữ các phiên chờ và tiếp tục kiểm tra ở tick sau. Công việc gia hạn quyền hiện hữu vẫn được xét trước bước tạm dừng này.

Gia hạn/chuyển đổi một consent đang active, native grant duy nhất còn hiệu lực dùng AP hiện được Controller báo làm điểm bắt đầu và xác minh trực tiếp quyền trên AP đó. Không dùng một hint AP cũ trong ledger để buộc tìm duy nhất một radio trên toàn bộ AP từng thấy MAC. Điều này chỉ áp dụng gia hạn consent đã có; không thay cơ chế xác minh vị trí của đăng nhập mới, không cấp quyền từ Controller-only hoặc DHCP-only. Trường hợp quan sát thực tế lúc 20:17–20:21: hai AP đều giữ bản ghi radio cùng MAC; AP hiện tại xác minh trực tiếp được đúng WLAN/IP và quyền, trong khi tìm qua toàn bộ hint trả 409. Bản hoàn thiện có kiểm thử hồi quy cho trường hợp này.

### Kết quả hoàn thiện

Bản đang chạy cuối cùng: `wifimarketing:reset-drain-20261109-production`, image ID `sha256:3a84ef8abd96d26cfd36d4dd0d7d0806250d3f61b589d6ac350d93a31befe6a2`, backend khởi động **20:26:47**. Kiểm thử trong chính image đạt **1.366 bài, 7 bỏ qua, 0 lỗi**; build/TypeScript đạt; 361 tệp nguồn đối chiếu không khác biệt. 16 bài trình duyệt đã đạt trên cùng mã UI Portal của bản release trước hai bổ sung chỉ thay worker backend cuối cùng.

Snapshot **20:27:20**: 16 phiên đã chuyển sang queue contract, giữ nguyên consent; cả 14 máy NXBST Controller báo online đều có queue contract. Phiên còn vướng hint AP cũ đã chuyển thành công. DHCP network, Option114 và WLAN trước/sau bằng nhau. Ba mẫu CAPPORT còn quyền trả 200 `captive:false`; source đúng đạt, MAC sai và request không seal bị từ chối 403. Đây là mẫu kiểm tra quyền, không phải đo P95 thời gian bấm nút trên điện thoại.

Trạng thái **20:28:35–44**: observer/prewarm đọc 73 AP, không lỗi, prewarm `remaining=0`; worker session `failed=0`, `queuePending=0`, `adoptionPresentPending=0`. Vẫn có 143 phiên legacy không đủ điều kiện chuyển trực tiếp khi vắng mặt, 10 scope block và 6 waiting lịch sử. Một bản ghi pending hết quyền lâu ngày tiếp tục có lỗi reconnect ở các lượt retry riêng; không xóa cảnh báo hoặc cấp quyền mù để làm status xanh. Chưa có đợt 13:00 thật sau cập nhật để nghiệm thu popup trên điện thoại.

[Báo cáo kiểm chứng bản drain](../outputs/reset-drain-2026-11-09-verification.json) lưu các điều kiện giữ quyền, trigger recovery, kiểm thử và giới hạn. Bản sao DB đã kiểm tra archive, môi trường, log build/test và snapshot thô nằm riêng trong `.tmp/reset-drain-20261109/` và `.tmp/rolling-reset-20261109/`; không đưa dữ liệu thô vào báo cáo công khai.

## Điều chỉnh cuối theo yêu cầu: chỉ 13:00 dùng hàng đợi giữ quyền

**Phần này thay thế mô tả trước đó nói 00:59 cũng rải lượt giống 13:00.** Giờ Việt Nam:

- **13:00:** bắt đầu xử lý theo MAC, không có mốc chốt 13:21; máy chưa được nhận lượt giữ Internet. Nếu Portal origin lỗi health thì tạm dừng nhận lượt thu hồi.
- **00:59:** kết thúc chung toàn bộ phiên làm việc WiFi Marketing cũ. Epoch/token của các MAC cũ cùng hết hiệu lực tại mốc; ledger và quyền native được giới hạn tới 00:59, không cộng offset theo MAC hoặc dự phòng ba phút. Sweep toàn chiến dịch ghi intent thu hồi/dọn AP cho máy online và phiên cũ vắng mặt. Các thao tác cleanup có khóa và giới hạn RPC; chúng không cho phiên cũ được tiếp tục dùng Internet trong khi đợi giống chính sách 13:00.
- Người dùng sáng quay lại phải xác thực lại qua Portal. Consent được tạo sau 00:59 được giữ khi worker dọn nốt phiên cũ; không tự khôi phục consent ngày trước qua roaming/prewarm/recovery.
- Các chính sách miễn xác thực được quản trị phê duyệt vẫn là cơ chế riêng; không thay danh sách miễn xác thực trong lần chỉnh lịch này.

Bật bằng `UNIFI_WORK_RESET_NIGHTLY_ENABLED=true` và mốc khởi tạo riêng `UNIFI_WORK_RESET_NIGHTLY_STARTED_AT`. Giữ nguyên hai cờ rolling/drain và baseline rolling. Mốc khởi tạo nightly bảo đảm triển khai vào buổi tối không làm hết phiên đồng loạt ngay lập tức; lần 00:59 tiếp theo mới đổi epoch chung. Gia hạn native và ledger hiện hữu phải cắt tại 00:59 tới, luôn chặn tại hạn chiến dịch. Độ chính xác phút của UniFi có thể làm native timeout kết thúc sớm hơn mốc tối đa khoảng một phút; không cấp vượt mốc để bù. Không tắt SSID, AP, DHCP hay xóa lease.

### Cập nhật runtime theo chính sách 13:00 / 00:59

Bản backend `wifimarketing:noon-rolling-night-full-20261109-v2` (image `sha256:1a359cc21393e9d4b181cf2eaaf20455e7c9840ca1227eeed6e9611625a8f279`) chạy từ **21:06:20 ngày 09/11/2026**. Bản này giữ nguyên các cờ rolling/drain/nightly và mốc triển khai; phần sửa bổ sung làm cho lần sweep 00:59 có tính lặp an toàn sau lỗi hoặc restart, không tạo lại intent/pulse cho một MAC đã được xếp lượt. Chỉ backend được thay image vì thay đổi nằm trong worker; không reset phiên, AP, SSID, DHCP hoặc lease mạng lúc triển khai.

Kiểm tra đọc lúc **21:07 ngày 09/11**: `/portal` trả 200; 74 AP đọc được; 8 máy guest đang hiện diện trong snapshot; ba yêu cầu CAPPORT lấy mẫu trả 200 `captive:false`, kiểm tra nguồn đúng thành công và MAC sai/nguồn không niêm phong bị từ chối 403. Tới **21:11**, hai worker roaming/prewarm đều khỏe, đọc 73 AP, không lỗi. Đây là kiểm tra đọc trạng thái, chưa phải lượt reset 00:59 thật hay nghiệm thu popup trên điện thoại.

Worker phiên vẫn báo `needs-attention` vì 10 bản ghi thuộc scope bị chặn đã ghi nhận từ trước; `failed=0`, `queuePending=0`, `adoptionPresentPending=0`. Có 143 phiên legacy cần đối soát khi thiết bị xuất hiện lại, hiện không thấy trong snapshot radio; không cấp lại Internet cho chúng chỉ từ ledger cũ. Các con số này là việc tồn đọng đã có từ lần kiểm tra trước, không phát sinh do thay image.

Ba mẫu CAPPORT mất 10,381 ms / 514 ms / 555 ms; mẫu đầu có độ trễ cao và cần đo lại riêng trước khi kết luận về thời gian bấm “Kết nối ngay”. Không coi việc API trả 200 là bằng chứng thời gian Portal hoàn tất nhanh trên điện thoại. [Snapshot kiểm chứng đã lược bỏ định danh thiết bị](../outputs/noon-nightly-reset-2026-11-09-verification.json).
