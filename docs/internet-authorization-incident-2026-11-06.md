# Khôi phục Internet NXBST-2026 — 06/11/2026

## Xử lý tức thời theo yêu cầu quản trị

Lúc 09:14:31 Việt Nam, controller ghi nhận 74 client NXBST-2026, trong đó 41 authorized; 68 AP online, 5 offline. SSID quản trị và WFH không dùng guest policy, nên trường authorized của chúng không dùng để kết luận mất Internet.

Theo chỉ thị cấp mạng cho các máy hiện tại, lúc 09:15:11 chụp lại được 71 client guest đang kết nối. Đã chạy cấp quyền cho **71/71** bằng chính `authorizeTimedGuest`, không tắt Portal, không thêm miễn xác thực vĩnh viễn hoặc mở toàn bộ subnet. Cơ chế khóa theo MAC, reset epoch, deadline phiên và miễn xác thực hiện hành được giữ nguyên. Máy mới xác thực thuộc chính sách Phiên làm việc được cấp tới mốc 13:00; phiên đang còn hạn không bị gia hạn chỉ vì tác vụ này.

Sau cấp quyền, đọc trực tiếp mca-dump có xác minh SSH host key trên **28 AP / 71 client**: tất cả client trong snapshot đều được AP ghi nhận authorized, không có mismatch controller/AP tại lần đọc này. Đây là bằng chứng về trạng thái quyền, chưa phải phép thử trình duyệt từ từng máy. Không gọi 71 kết quả hàm thành công là 71 phép thử Internet đầu cuối.

Kiểm tra tiếp từ **30 AP** đang có khách: ping gateway và `1.1.1.1` đều nhận 2/2 phản hồi; DNS `example.com` qua resolver AP có kết quả trên 30/30 AP. Bảng `guest_authorized_mac` sau đó vẫn có 70/71 MAC đã cấp; client có thể rời/chuyển AP giữa các snapshot. Không coi một kết quả ping 2 gói là chứng nhận mạng không bao giờ rớt.

RouterOS 7.24.5: default route PPPoE active, srcnat masquerade cho `192.168.0.0/22`, rule forward LAN→PPPoE hiện hữu, CPU 0% tại lần đo. Không thay DHCP, bridge, VLAN, firewall/NAT, DNS, radio hoặc SSID trong tác vụ này. Bản sao đầy đủ cấu hình/identity lưu private trong `.tmp/internet-incident-20261106/`, không đưa vào Git.

## Lỗi mã nguồn xác định được

Hai nhánh có thể báo cấp quyền thành công mà chưa có bằng chứng AP thực thi:

1. `authorizeTimedGuest` gọi `readLive(false)` với phiên active. `readUnifiPortalAssociation` khi đó có thể trả ngay controller authorized. Nhánh tiếp tục phiên active trả thành công và redirect mà chưa đọc AP hiện tại.
2. Ngay cả khi `confirmOnAp=true`, catch lỗi đọc AP vẫn trả `live` từ controller nếu có. Timeout SSH do đó có thể biến thành thành công thay vì trạng thái chờ.

Đã tái hiện bằng unit test: controller authorized nhưng AP chưa cấp quyền dẫn tới bỏ qua repair; AP SSH timeout nhưng hàm xác nhận vẫn resolve authorized. Hai test thất bại trước bản sửa. Những nhánh này giải thích **khả năng** chuyển hướng sớm; chưa có packet capture gắn đúng một lần lỗi của người dùng để khẳng định đó là nguyên nhân duy nhất của mọi phản ánh mất Internet. Audit trực tiếp sau cấp quyền không còn thấy mismatch trong snapshot kiểm tra.

## Bản vá

- `src/lib/network/campaign-sessions.ts`: mọi nhánh thành công, kể cả phiên active/exempt/pending, đọc quyền từ AP hiện tại (`readLive(true)`). Nếu AP chưa có quyền, luồng cấp lại dùng deadline cũ rồi xác nhận như bình thường.
- `src/lib/network/unifi-portal-association.ts`: discovery vẫn có thể dùng telemetry controller khi AP unavailable; xác nhận cấp quyền bắt buộc đọc AP, không dùng controller làm kết quả thay thế khi timeout. Luồng HTTP chờ/retry sẵn có xử lý pending; không redirect thành công sớm.
- `tests/campaign-sessions.test.ts`, `tests/unifi-portal-association.test.ts`: bổ sung hai hồi quy. Fixture recovery của pending grant cung cấp AP evidence rõ ràng.
- `tests/campaign-hotspot-portal.test.ts`: fixture có AP/settings/snapshot và mô hình association nhất quán, thay cho việc phụ thuộc vào fallback controller khi thiếu AP.

Không migration database, không đổi chính sách reset/miễn xác thực. Không cấp quyền tự động vĩnh viễn cho mọi người tới sau snapshot xử lý sự cố.

## Kiểm thử và rollback

247 tests đạt trong 8 suite: campaign-sessions, unifi-portal-association, campaign-session-roaming, campaign-session-worker, campaign-session-policy, capport, capport-evidence, campaign-hotspot-portal. TypeScript `--noEmit --incremental false` đạt. Không tuyên bố toàn bộ repository đều đã được kiểm thử.

Rollback mã: chuyển APP_IMAGE về `wifimarketing:capport-retry-20261106`, recreate riêng backend/frontend. Giữ volume và cấu hình mạng. Không thu hồi hàng loạt quyền vừa cấp chỉ để rollback mã; chúng tiếp tục hết hạn theo chính sách. Mã trước sửa, danh sách snapshot, kết quả cấp quyền và audit nằm trong thư mục private nói trên. Có thể rollback riêng hai file bằng bản sao trước sửa khi cần review; không reset cả workspace đang có nhiều thay đổi hợp lệ.

Kiểm tra thực tế: dùng một máy từng lỗi, tắt dữ liệu di động, giữ NXBST-2026 rồi mở trang Internet. Nếu còn lỗi, lấy IP/MAC hiện tại, đồng thời đối chiếu native grant, ledger, AP station/IPset, DNS và TCP hai chiều. Cần kết quả này để phân biệt lỗi cấp quyền với lỗi riêng của máy/trang đích; chưa nhận xác nhận đầu cuối tại thời điểm viết phần audit.

## Phát hiện bổ sung và bản triển khai cuối

### Bằng chứng forwarding khác cờ trạng thái

09:23:21, client `192.168.0.110` trên T5 - 501-1 có controller authorized và station AP authorized, nhưng MAC không nằm trong `guest_authorized_mac`. Readback rule ebtables cho thấy chain AUTHORIZED_GUESTS dùng chính set này để cho phép lưu lượng. Gửi lại lệnh UniFi `authorize-guest` tới AP hiện tại với thời hạn giới hạn bởi native grant và ledger đang còn hiệu lực; 09:24:37 readback thấy MAC đã có trong set. Không tự thêm MAC bằng ipset để vượt cơ chế UniFi.

Bản cuối bổ sung:

- `readManagedApSnapshot` đọc thêm `ipset list guest_authorized_mac` trong cùng kết nối SSH xác minh host key/MAC. Parser yêu cầu đúng tên/type `hash:mac`, thành viên MAC hợp lệ; không suy đoán khi lệnh/định dạng lỗi.
- Xác nhận cấp quyền yêu cầu có forwarding evidence; cờ station true mà set thiếu MAC được coi là chưa mở Internet. Luồng phiên còn hạn cấp lại qua UniFi tới AP đang được xác minh và kiểm tra lại, giữ deadline cũ.
- CAPPORT cũng xét forwarding set, không trả uncaptive chỉ từ cờ authorized.
- Discovery bằng snapshot thô có thể đọc trạng thái telemetry, nhưng đường xác nhận thành công và CAPPORT bắt buộc có forwarding evidence.

**268 tests đạt / 10 suite**, TypeScript và production build đạt. Bổ sung ap-ssh-policy, ap-guest-disconnect và hồi quy CAPPORT khi set thiếu MAC. Hash bốn source file trong image khớp workspace. Image cuối **`wifimarketing:ap-confirm-20261106`**, manifest `sha256:baabd8d1ea234de398555d619faf7812198d4d5e974bb5b9e01ca3d12c670ddc`; backend/frontend chạy từ **09:33:56 Việt Nam**. Portal HTTPS LAN 200, TLS verify 0, khoảng 132 ms sau triển khai. Không migration. Patch source: `outputs/ap-enforcement-20261106.patch`.

### Client thử 192.168.1.112

Quản trị viên cung cấp IP; controller/DHCP xác định MAC `DA:9F:30:74:FD:16`. 09:25:56 trên PHÒNG HỌP 606: controller false, station false, forwarding false. 09:26:43 cấp quyền riêng qua hàm production; 09:27:59 cả controller/station/set đều true. ARP router khớp đúng MAC, lease bound, không thấy IP bị cấp nhầm AP.

Người dùng vẫn báo không Internet, sau đó xác nhận vào được nhưng chập chờn. Bắt gói 09:32 tại AP thấy TCP/TLS và UDP 443 hai chiều giữa IP điện thoại với máy chủ Internet, không chỉ traffic Portal. Đây là bằng chứng tại cửa sổ capture, không phủ nhận lỗi gián đoạn ngoài cửa sổ đó.

Controller ghi nhận MAC này chuyển từ PHÒNG HỌP 606 → HL - T6 → T6 - 605 → T6 - 603. Server log 09:33:28 cảnh báo một lượt roam không được fast-roaming pipeline xác nhận trong 15 giây. Lượt theo dõi 09:35:52–09:36:26: controller vẫn trỏ T6 - 605 nhưng snapshot AP không thấy association; 09:36:35 mới trỏ T6 - 603, lúc đó có association, forwarding và native grant hợp lệ. Native grant vẫn tồn tại trong các lượt đo. Không đồng nhất telemetry stale với chứng minh máy hoàn toàn mất WiFi trong cả 40 giây.

Như vậy còn hạn chế về thời gian phát hiện vị trí AP thực tế khi roaming. Không tuyên bố bản sửa set/redirect đã loại bỏ toàn bộ sự chập chờn hoặc bảo đảm roaming tức thì. Endpoint legacy stat/event bị controller từ chối ở lần audit này; bằng chứng cảnh báo lấy từ `/config/logs/server.log`, không giả vờ đọc được danh sách event qua API.

### Option 114: chuyển về fallback để ổn định

Access log của `192.168.1.112` lúc 09:23:30 và 09:24:01 ghi `/api/captive` **503** khoảng 1,1 / 1,0 giây; cùng IP đi qua guest redirect rồi `/portal` **200** nhiều lần. HTTP 200 của tài liệu không chứng minh cửa sổ CNA đã hiện/hoàn tất render. Chưa truy được chính xác nhánh identity gây 503 của hai request lịch sử này.

Vì CAPPORT chưa ổn định khi client vừa vào/đổi AP, **09:30:20 đã tạm gỡ riêng tên `nxb-capport-114` khỏi trường dhcp-option của network `192.168.0.0/22`**. Giữ definition 114 và API đang bật để tiếp tục chẩn đoán; giữ Option 43, matcher/set ubnt, DNS, gateway, mask, pool, lease time, NAT/firewall và radio. Readback chỉ khác trường quảng bá 114 này.

DHCPINFORM trên dây từ chính IP/MAC server xác nhận cả PRL có/không 114 đều không nhận URI; vendor ubnt vẫn nhận Option 43 `0104c0a801fd`. Không xin lease mới hoặc ngắt client trong phép thử. Client đã nhận URI trước đó có thể giữ tới DHCP phản hồi mới; không nói việc gỡ option lập tức xóa URI khỏi mọi iPhone.

Không bật lại quảng bá 114 chỉ vì một phép thử API sau khi ổn định trả 200. Cần xử lý và kiểm thử độ sẵn sàng lúc DHCP mới/roaming, chứng minh đúng client và không lộ trạng thái chéo, rồi kiểm tra iPhone thật trước khi bật lại. Option 114 là cơ chế cung cấp địa chỉ API, không tự tạo quyền Internet hoặc ép hệ điều hành luôn hiện popup.

Rollback riêng Option 114, sau khi đáp ứng kiểm thử trên: đọc network hiện tại, thêm lại tên option vào danh sách dhcp-option mà không ghi đè các option mới khác. Bản trước/sau lưu `option114-before.json` / `option114-after.json` trong thư mục private. Không cần xóa/tạo lại definition hoặc thay Option 43.

## Kiểm tra sau rollout và trạng thái bàn giao

Sau bản cuối, chạy lại cấp/đối soát bằng hàm production với forwarding evidence bắt buộc trên snapshot **77 client** lúc **09:41:27**: **75 confirmed, 2 unconfirmed**. Không báo thành công cho hai ngoại lệ. Readback riêng:

- `192.168.1.122`: controller chỉ PHÒNG HỌP 802, nhưng AP không có association MAC này; không cưỡng ép cấp cho một association không xác minh được.
- `192.168.1.28`: lỗi snapshot AP tạm thời ở lượt đầu; lượt đọc sau trên T8 - 804 thấy đúng MAC/WLAN và station authorized. Cần lần gọi strict/readback cuối để xác nhận forwarding.

CAPPORT operator poll riêng `192.168.1.112` sau rollout vẫn có lượt 503 khoảng 1,1 giây khi không đủ bằng chứng; vì vậy giữ quyết định ngừng quảng bá 114, không tuyên bố CAPPORT đã hoàn thiện. Không đổi JSON thành `captive:false` giả để che lỗi. Người quản trị xác nhận máy này có lúc vào được nhưng chập chờn; tại thời điểm bàn giao chưa có walking test kéo dài chứng minh hết lỗi roaming.

Kiểm thử sau thay đổi parser tương thích TypeScript: 36 tests / 3 suite AP SSH, association và CAPPORT evidence đạt lại; tổng regression của bản sửa là 268 tests / 10 suite. Giữ image trước và các snapshot private để đối chiếu. Những mục chưa đóng: nhận diện CAPPORT lúc mới DHCP/đổi AP; độ trễ controller so với association thực tế; xác nhận popup trên iPhone chưa có phiên sau khi nhận DHCP mới không quảng bá 114.

09:43:45 retry strict riêng `192.168.1.28` đã confirmed trong 615 ms. Tổng snapshot cuối: **76/77 đã xác nhận quyền; một client `192.168.1.122` chưa xác nhận vì không có association trên AP được controller chỉ định**. Không coi client không xác minh được là đã mở Internet.

## Reset riêng điện thoại quản trị — kiểm tra thực tế

Theo yêu cầu tiếp theo, chỉ reset MAC `E2:D7:1E:A5:60:95`, IP cũ `192.168.1.51`: lưu bản trước thay đổi, đặt durable reset intent dưới khóa MAC, xóa đúng một lease DHCP động, thu hồi guest grant, xóa MAC khỏi cache AP hiện tại và thực hiện reconnect. Không đổi reset epoch của cả chiến dịch hoặc tác động client khác.

Lệnh thu hồi đầu tiên được controller nhận nhưng readback chưa phản ánh ngay; không báo hoàn tất khi native grant vẫn hiện active. Sau đó đọc lại thấy grant expired, hoàn tất đối soát riêng dưới khóa và ghi state revoked lúc **09:51:15 Việt Nam**, tránh để intent chờ ngắt thêm vào lượt kết nối mới. Cache các AP khác còn pending được giữ cho cơ chế cleanup có kiểm tra generation sẵn có.

Người quản trị xác nhận: **“Popup đã tự hiện và có internet”**. Readback sau đó thấy phiên mới active, lease mới có ID khác nhưng vẫn được cấp địa chỉ `192.168.1.51`, có native grant mới. DHCP cấp lại cùng IP không có nghĩa reset thất bại. Forget Network trên điện thoại không tự xóa grant còn hạn ở controller được lưu theo MAC.

Bằng chứng private: `.tmp/phone-reset-20261106/` (0700, file 0600). Xác nhận này là cho lượt reset một điện thoại, không chứng nhận mọi máy hoặc toàn bộ roaming đã hết lỗi.
