# Reset phiên: ngắt có thời hạn và mở lại kết nối

## Bằng chứng và phạm vi

iPhone MAC `e2:d7:1e:a5:60:95`, IP `192.168.1.51` không tự hiện Portal trong các lượt thu hồi quyền/kick nhanh. Ở lượt thử ngày 06/11/2026, AP xác nhận máy nối đúng NXBST-2026 trước thử; hết phiên được đưa qua worker, sau đó block-sta được xác nhận lúc **11:29:46**, unblock-sta được xác nhận lúc **11:29:54** (Asia/Ho_Chi_Minh). Người dùng xác nhận **Portal tự hiện, không cần Quên mạng**. Lượt 11:22 không dùng làm bằng chứng vì máy ở WiFi khác.

Kết quả này chứng minh cơ chế hiệu quả trên máy thử. Nó chưa phải kiểm chứng thực tế trên mọi loại điện thoại; giao diện popup vẫn do hệ điều hành thiết bị quyết định.

## Bản vá

- `src/lib/network/unifi-guest-pulse.ts`: lưu ý định ngắt/mở lại theo MAC, site và thế hệ phiên trước khi gọi UniFi; giữ ngắt khoảng 8 giây; xác nhận đã gỡ chặn. Dùng block-sta/unblock-sta đã được xác minh trên Controller 10.6.109.
- `src/lib/network/unifi-guest-reconnect.ts`: sau thu hồi quyền và bằng chứng AP/WLAN hiện tại, dùng ngắt có thời hạn cho phiên hết hạn thuộc phạm vi triển khai. Tiếp tục kiểm tra thiết bị đã rời association cũ hoặc uptime được tạo lại.
- `src/lib/network/campaign-hotspot.ts`: giới hạn toàn bộ thao tác block (kể cả đăng nhập Controller lại) trong 10 giây bằng client riêng; không dùng tín hiệu hủy đó cho unblock.
- `src/instrumentation.ts`: chạy tác vụ mở lại độc lập với worker hết phiên, kể cả khi backend vừa khởi động. Thất bại sẽ được thử lại; không cấp Internet thay người dùng.
- `.dockerignore`: loại thư mục chứng thư TLS khỏi build context; chứng thư tiếp tục được mount vào proxy.

Không cần migration: ý định ngắt/mở lại được lưu trong SystemSetting, prefix `campaignHotspot:reconnectPulse:`. Một bản ghi cuối mỗi MAC giúp tránh lặp lại lượt ngắt đã hoàn tất. Retry kiểm tra lại native grant và khóa phiên trước khi có thể ngắt.

## Giữ các máy đang có mạng

`UNIFI_PORTAL_RESET_PULSE_AFTER` là mốc UTC triển khai cố định. Không tạo reset hàng loạt khi triển khai. Cơ chế chỉ áp dụng cho lần hết phiên/reset từ mốc đó trở đi; phiên còn hạn không đi vào luồng ngắt. Giữ nguyên lịch **00:59 và 13:00 Asia/Ho_Chi_Minh**, thời hạn UTC, chính sách miễn xác thực và DHCP.

Không đổi công suất/kênh/AP, không xóa lease hoặc reset WLAN trong rollout. Các phiên mới được bảo vệ bởi khóa MAC và kiểm tra thế hệ phiên hiện hữu. Nếu MAC đang ở SSID/WLAN khác hoặc có native grant mới, không tạo ngắt tạm. Nếu đã bị quản trị viên chặn trước đó, không gỡ chặn.

Worker xử lý có giới hạn số thiết bị đồng thời; 13:00 là mốc hết hạn, không phải cam kết tất cả popup xuất hiện cùng một mili giây. Tác vụ quét/thu hồi và độ sẵn sàng của AP có thể làm chậm từng máy.

**Option 114:** giữ nguyên cấu hình hiện tại, gồm pilot theo Client ID của iPhone thử. Bản vá này không mở Option 114 toàn DHCP và không thay Option 43. Không suy diễn rằng kết quả pilot đã kiểm chứng Option 114 cho toàn bộ thiết bị.

## An toàn phục hồi

`finally` mở lại thiết bị và đọc lại trạng thái. Nếu backend dừng giữa chừng, ý định đã lưu giúp worker độc lập gỡ đúng chặn của tác vụ. Khi có xác nhận block, recovery có hạn chót 10 giây (luồng bình thường giữ 8 giây); trước xác nhận block, hạn chót ban đầu 20 giây. Đây là thời điểm bắt đầu phục hồi, không phải cam kết gỡ được khi Controller mất kết nối. API lỗi sẽ retry và giữ bản ghi để tiếp tục đối soát.

Thao tác mở lại được gom theo operation ID, cập nhật trạng thái có điều kiện; không thu hồi hay tạo native grant trong recovery. Không xóa bản ghi sau lỗi mở lại.

## Kiểm thử

TDD: kiểm thử ban đầu chứng minh thiếu ngắt có thời hạn; kiểm thử tích hợp chứng minh luồng reconnect còn dùng kick nhanh; kiểm thử timeout bổ sung chứng minh phải thử lại lượt ngắt chưa giữ đủ thời gian. Sau bản vá, chạy lại các bộ session/reset/roaming/CAPPORT/AP liên quan và TypeScript. Kết quả build, rollout và thử thực tế sau rollout được ghi bên dưới khi hoàn tất.

Kiểm thử vật lý: chỉ giả lập hết phiên máy `192.168.1.51`, giữ DHCP. Không gọi script block thủ công: chính worker production phải tạo bản ghi pulse và gỡ chặn. Người dùng giữ nguyên WiFi, không Quên mạng/tắt bật, quan sát popup và bấm Kết nối ngay. Sau đó kiểm tra native grant, trạng thái phiên, AP và CAPPORT.

## Rollback

Ảnh trước triển khai: `wifimarketing:ios-capport-completion-20261106`.

Trước rollback phải để backend mới hoàn tất gỡ các chặn do nó tạo, xác nhận không còn bản ghi `status=blocking` và đối chiếu MAC liên quan trên UniFi. Không thay về ảnh cũ khi còn chặn chưa mở: ảnh cũ không có tác vụ phục hồi mới. Nếu Controller lỗi, khôi phục kết nối Controller và chạy recovery bằng ảnh mới trước.

Sau khi không còn pulse đang xử lý: khôi phục APP_IMAGE về ảnh trên, bỏ biến kích hoạt pulse, rồi chạy:

```sh
docker compose -f docker-compose.yml -f compose.wifi-domain.yml up -d --no-deps backend frontend
```

Không xóa hàng loạt block của quản trị viên, không khôi phục database cũ hoặc lease DHCP để rollback bản vá này.


## Triển khai production

- Image: `wifimarketing:reset-pulse-20261106`.
- Manifest: `sha256:5ec00e2a04201a80804a7fbb2bed4daff1eac691556345f936cba32d75d82310`.
- Mốc kích hoạt: `2026-11-06T04:50:37Z` (**11:50:37 Việt Nam**).
- Docker build thành công; **306 kiểm thử / 16 suites pass**, TypeScript không lỗi. Hash ba module runtime khớp source trước khi triển khai.
- Chỉ recreate backend/frontend; Portal HTTPS trả HTTP 200 sau cập nhật.
- Đối chiếu 11:50:20 → 11:51:04: **134/134 native grant trước đó vẫn active**, không mất grant nào; số MAC bị block giữ 0 → 0. Đây là readback quyền UniFi, không thay thế kiểm thử Internet trên từng máy.
- AP kiểm tra lúc 11:51:20 xác nhận máy thử còn nối NXBST-2026, IP 192.168.1.51. Chỉ máy này được giả lập hết phiên sau triển khai; không reset hàng loạt.

Patch: `outputs/reset-pulse-20261106.patch`. Chứng cứ vận hành nằm trong thư mục riêng `.tmp/reset-pulse-20261106/`, không đưa thông tin truy cập thiết bị vào báo cáo.

### Kết quả thử sau triển khai

1. **192.168.1.51**: worker được yêu cầu hết phiên lúc 11:51:41; pulse hoàn tất/mở lại lúc **11:52:05**. Người dùng xác nhận tự kết nối lại. Readback lúc 11:55:09 thấy phiên mới active, native grant active và station authorized. Ngay sau pulse từng có trạng thái pending/waiting trong giai đoạn AP/controller cập nhật; không coi pulse hoàn tất là bằng chứng Internet đã được cấp.
2. **192.168.1.111**, MAC `5e:a0:65:4b:f5:91`: đã kiểm tra lease bound, cùng NXBST-2026, không miễn xác thực và AP xác nhận forwarding trước thử. Hết phiên lúc 11:54:59; mở lại lúc **11:55:25**. Người dùng xác nhận hoạt động. Máy này không thuộc Client ID của pilot Option 114; không quy kết kết quả cho việc bật Option 114 toàn hệ thống.
3. **192.168.1.51** thử lặp: hết phiên lúc 11:57:04; mở lại lúc **11:57:30** bằng operation ID mới, không lặp job cũ. Người dùng xác nhận **OK**.
4. Người dùng yêu cầu thêm lượt cuối trên **192.168.1.51**; đã đưa vào worker lúc **11:59:07**, có kiểm tra lease/MAC, AP và miễn xác thực trước khi giả lập. Lượt cuối hoàn tất/mở lại lúc **11:59:33**; người dùng xác nhận **đã ổn**. Bản ghi operation mới hoàn tất và không còn chặn sau thử.

Đối chiếu sau các lượt đầu: **132/132 native grant ban đầu của các MAC ngoài hai máy thử vẫn active**, không có MAC nào còn bị block. Không xóa lease và không cấp quyền hàng loạt trong các thử nghiệm này.


### Chốt áp dụng lịch 13:00

Sau xác nhận cuối, người dùng yêu cầu giữ đúng chế độ đã thử và áp dụng toàn hệ thống. Readback lúc **12:02:41 ngày 06/11/2026** xác nhận:

- Backend đang chạy đúng `wifimarketing:reset-pulse-20261106`; biến kích hoạt vẫn có hiệu lực.
- Chiến dịch NXBST-2026 đang bật Phiên làm việc; **135/135 phiên active thông thường có deadline 13:00 Việt Nam**, tức `2026-11-06T06:00:00Z`. Không có native deadline metadata nào vượt mốc đó.
- Chiến dịch còn lại không bật Phiên làm việc: giữ nguyên thời hạn hiện tại, không tự đổi chính sách của chiến dịch này sang reset 13:00. Cơ chế pulse được dùng khi phiên của nó hết hạn theo cấu hình của chính chiến dịch.
- Không còn pulse `blocking`; không có MAC nào bị block. **132/132 grant ban đầu ngoài hai MAC thử vẫn active**.
- Không reset bổ sung hoặc đổi DHCP/Controller/MikroTik khi chốt cấu hình. Các lượt hết phiên tiếp theo dùng cùng callback production đã thử, bao gồm mốc 13:00 của NXBST-2026; chính sách miễn xác thực vẫn giữ nguyên.

Không cần thêm thao tác kích hoạt lúc 13:00. Việc thiết bị tự hiển thị Portal đã được xác nhận trên hai máy thử, gồm các lượt lặp ở 192.168.1.51; vẫn cần quan sát vận hành thực tế khi lượng lớn phiên hết hạn cùng lúc.


Cập nhật: các lần thử tiếp theo trên iPhone có tái diễn No Internet/không popup. Xem [báo cáo đối soát và triển khai mới](portal-production-reconcile-2026-11-06.md); các lượt thành công trước không chứng minh popup luôn ổn định.
