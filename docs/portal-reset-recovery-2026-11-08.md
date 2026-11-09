# Khôi phục xác thực Portal sau reset và nhận diện Android — 08/11/2026

## Bằng chứng và giới hạn kết luận

Người dùng xác nhận roaming giữa tầng/phòng đã ổn, nhưng một số máy sau reset kẹt 93%, phải tắt WiFi hoặc Quên mạng. Không có IP/MAC của lượt lỗi nên chưa thể gắn ảnh với một phiên cụ thể hoặc kết luận mọi máy cùng nguyên nhân.

Log backend và proxy ngày 08/11 có 7 phản hồi pending liên tiếp lúc 17:56:46–17:57:02 giờ Việt Nam, sau đó authorized lúc 17:57:06. Có một 502 lúc 16:50:41, lần kế tiếp 16:50:43 thành công. Gần giờ trong ảnh, log 13:19:53 và 13:21:54 là authorized; không có định danh để kết luận một trong hai là máy trong ảnh. Không dùng các log này để tuyên bố đã tái hiện đúng chiếc máy đó.

Hai lỗ hổng đã tái hiện bằng fault injection trên code đang chạy:

1. `authorizeTimedGuest` lưu intent pending và gửi một lần `authorize-guest`. Nếu AP chưa áp dụng quyền, những lần poll sau chỉ đọc/chờ tới hết cửa sổ 45 giây; không gửi lại native grant cho consent đó. Cả trường hợp RPC timeout mơ hồ và Controller nhận lệnh nhưng AP chưa áp dụng đều bị mắc ở đường này.
2. `connectPortalInline` chỉ gọi `AbortController.abort()` khi quá hạn rồi tiếp tục await fetch/body. Với transport không hoàn tất promise sau abort, toàn bộ hàm vẫn treo dù có vòng lặp giới hạn 45 giây. Test giả lập fetch và body không phản hồi tái hiện treo; không khẳng định mọi iPhone đều có lỗi transport này.

Phần trăm 93 là tiến trình ước tính, không phải UniFi báo đã mở 93% đường Internet. Chỉ thành công khi backend xác nhận AP thực tế.

## Thay đổi ứng dụng

- `src/lib/network/campaign-sessions.ts`: bổ sung `authorizationAttempts` và `authorizationLastSentAt` trong JSON session hiện hữu. Initial grant cộng tối đa hai lần gửi lại, cách nhau ít nhất 10 giây trong cửa sổ pending gốc. Lưu số lần trước RPC, giữ MAC lease, kiểm tra live association, reset epoch, miễn xác thực và deadline. Không tạo consent mới, không kéo dài pending window/Portal expiry để thử lại. Sau RPC xác nhận native cap và AP; vượt hạn/reset trong khi retry phải thu hồi lại và không báo thành công.
- `src/lib/portal-connect-client.ts`: dùng Promise.race cho cả headers và JSON body, giới hạn 8 giây/lượt và 45 giây tổng chờ; tối đa ba lỗi transport liên tiếp. Hủy do người dùng không phụ thuộc fetch có chịu abort hay không. Giữ URL khôi phục cùng origin, chỉ `/portal`; không đi theo URL khôi phục bên ngoài.
- `src/components/renderer/PortalRenderer.tsx`: sau 12 giây có nút Thử lại kết nối ngay trên mẫu; chỉ hủy lượt chờ phía trình duyệt, không reset/deauth thiết bị. Timeout hiển thị lỗi và link mở lại Portal thay vì giữ nút ở 93% vô hạn. Phân biệt AbortController của từng lượt, tránh callback lượt cũ làm lỗi lượt mới.
- `src/app/api/connect/route.ts`: log pending phân biệt `association`, `grant-propagation`, `session-busy`; không log token, IP/MAC hoặc secret vào dòng chẩn đoán mới.

Không thay công suất/kênh/RSSI, không tắt SSID, không bỏ HTTPS, không thay roaming prewarm. Không cần migration SQL; schema JSON tương thích bản trước.

## Android và DHCP Option 114

Audit thực tế thấy option `nxb-capport-114` tồn tại nhưng network `192.168.0.0/22` có `dhcp-option=""`; chỉ matcher Client ID máy pilot nhận option set CAPPORT. Vì vậy không thể coi Android toàn mạng đã nhận Option 114.

Đã kiểm tra trước mở rộng:

- API với nguồn client thật đã xác minh, qua request nội bộ niêm phong của operator: máy có quyền 200/captive:false, máy chưa có quyền 200/captive:true; application/captive+json, no-store; GET không đổi ledger. Đây không phải phép đo từ điện thoại vật lý.
- Giả IP/MAC/header qua public HTTPS và request nội bộ thiếu secret đều 503, không lộ trạng thái máy khác.
- HTTPS chứng chỉ hợp lệ; HTTP `/generate_204` trên entry server trả 302 về `https://wifi.nxbctqg.net/wifi`. UniFi giữ HTTP redirect, `redirect_https=false`; không giả chứng chỉ Google/Apple và không whitelist các probe Google để trả Internet thành công trước xác thực.

Đã gắn `nxb-capport-114` vào network DHCP chung, giữ URI `https://wifi.nxbctqg.net/api/captive` và giá trị force=true hiện hữu. Giữ các option/matcher/server/DNS/gateway/pool khác. Không xóa lease hay restart DHCP. DHCP ACK qua DHCPINFORM từ IP/MAC server đang có cho thấy URI đúng trong cả ba trường hợp: PRL yêu cầu 114, không yêu cầu 114, và vendor ubnt yêu cầu 43+114. Trường hợp ubnt vẫn nhận Option 43 `0104c0a801fd`. Không cấp IP mới trong phép đo này.

Client đang dùng lease cũ có thể chỉ nhận option sau lần trao đổi DHCP tiếp theo; không ép ngắt hàng loạt để cập nhật. AP không phát NXBST/SSID quản trị không được API tự suy đoán captivity; giữ cơ chế fallback khi không đủ bằng chứng.

Android 11+ hỗ trợ DHCP Option 114 và Captive Portal API. Cách hiển thị UI do hệ điều hành quyết định: có thể là thông báo Đăng nhập WiFi rồi người dùng chạm mở, không thể ép tất cả Android tự mở cửa sổ chỉ bằng cấu hình máy chủ. Tài liệu gốc: [Android captive portal API](https://developer.android.com/about/versions/11/features/captive-portal), [AOSP captive portal](https://source.android.com/docs/core/connect/android-custom-tabs-captive-portal), [RFC 8910](https://www.rfc-editor.org/rfc/rfc8910.html).

## Kiểm thử

- Red trước sửa: 7 lỗi trên hai suites, gồm native grant không được retry, fetch/body không phản hồi abort và thiếu recovery URL.
- 435 unit/integration tests, 20 suites pass: session/retry/reset, roaming/prewarm, signed portal/gates, CAPPORT và transport.
- 5 browser tests phù hợp phạm vi pass: mẫu thực kết nối/chuyển hướng, pending tự hoàn tất, no-JavaScript và nút thử lại khi fetch không phản hồi.
- Thử chạy nguyên suite browser cũ bị dừng ở test background poll; đã ngắt và chạy riêng nhóm phù hợp trên. Không báo cả suite browser cũ đạt.
- TypeScript pass trước build. Docker build/deployment/readback bổ sung ở phần kết quả bên dưới.

## Nghiệm thu thực tế

1. Với một máy thử đã đăng nhập, mô phỏng hết phiên chỉ trên máy đó khi có người quan sát; không reset toàn hệ thống ngoài lịch.
2. Giữ WiFi, không Quên mạng; sau reconnect/popup bấm Kết nối ngay một lần. Nếu AP chậm nhận, trang chờ và tự thử lại trong cùng consent, chỉ chuyển website khi AP xác nhận.
3. Nếu mạng thực sự không phản hồi, nút Thử lại xuất hiện sau 12 giây; hết lượt chờ có lỗi/link mở Portal, không giữ phần trăm vô hạn. Không dùng thao tác này làm bằng chứng AP đã mở Internet.
4. Android nhận DHCP ACK mới: xác minh Option 114 và API trước/sau xác thực. Quan sát cả thông báo Đăng nhập WiFi lẫn cửa sổ tự mở, tùy máy. Không cam kết auto-popup trên mọi Android/phiên bản.
5. Sau login giữ ping khi roaming để kiểm tra cơ chế đã ổn không bị hồi quy. Khi phát sinh lỗi mới, lấy giờ/IP/MAC để đối chiếu reason của pending, AP cache và native grant.

## Rollback

- Ứng dụng: backend trước `wifimarketing:roaming-prewarm-20261107`; frontend trước `wifimarketing:roaming-guard-20261106`. Chạy riêng từng service với APP_IMAGE tương ứng, `docker compose up -d --no-deps --no-build SERVICE`. Không khôi phục toàn bộ .env hoặc DB từ snapshot. Hai trường JSON mới được bản cũ bỏ qua.
- DHCP: gỡ riêng `nxb-capport-114` khỏi danh sách option network /22 nếu cần rollback; giữ Option 43, matcher pilot, force và các option khác. Không xóa option definition khi còn matcher sử dụng. Giữ API hoạt động vì client có thể vẫn giữ URI đã nhận.
- Backup trước và bằng chứng private: `.tmp/portal93-20261108/`, không đưa raw logs, session, cấu hình hoặc secrets vào Git.

## Kết quả triển khai production

- Backend và frontend khởi động **18:49:24 ngày 08/11/2026 (giờ Việt Nam)**, image `wifimarketing:portal-recovery-20261108`, ID `sha256:2bf0bbec199e185ded00832d706082da644247ac444c7cfbfd7ba86d4e21ca3b`. Build thành công gồm kiểm tra kiểu Next.js; tsc độc lập pass. So với source backend trước build, chỉ bốn file ứng dụng thuộc bản vá khác nhau.
- HTTP `/portal` và HTTPS `/wifi` trả 200, TLS verify=0. Request connect thiếu signed session bị từ chối 403. API CAPPORT kiểm tra lại sau rollout trả đúng true/false, ledger GET không đổi, spoof public/direct unsealed vẫn bị từ chối.
- Chạy lại **5 browser tests trên frontend production đã biên dịch: 5/5 pass**. API mạng trong những test này được mock theo fixture, không cấp quyền cho MAC giả hay reset thiết bị thật. Đây là kiểm thử trình duyệt/luồng, không phải iPhone/Android vật lý đi qua AP.
- Snapshot 18:48:34 trước rollout và 18:49:56 sau rollout: **24/24 phiên active giữ nguyên authorizedAt, expiresAt và state**, không native grant ordinary nào vượt Portal expiry. Không block/deauth/reset người dùng để nghiệm thu.
- Worker prewarm healthy, 71 AP read, failed=0, 1.449 cặp consent–AP confirmed, remaining=0. Observer healthy, 71 AP read, failed=0. Session worker failed=0, còn các record bị blocked=11/waiting cũ như trước; không mô tả toàn bộ ledger là hoàn toàn sạch.
- Máy mở trang trước cập nhật cần tải lại/mở lại Portal để lấy JavaScript mới. Không thể thay code của trang đã treo từ xa chỉ bằng cập nhật server; không yêu cầu Quên mạng.
- Option 114 có hiệu lực trong DHCP ACK mới; không ép cắt các lease cũ đang dùng để nhận option. Walk/reauth test vật lý sau reset tiếp theo vẫn cần quan sát để xác nhận các máy từng bị lỗi.

Patch ứng dụng và test theo đúng baseline đang chạy: [portal-reset-recovery-2026-11-08.patch](../outputs/portal-reset-recovery-2026-11-08.patch).

Lệnh đọc cấu hình RouterOS:

```routeros
/ip dhcp-server network print detail where address="192.168.0.0/22"
/ip dhcp-server option print detail where code=114
/ip dhcp-server option print detail where code=43
/ip dhcp-server matcher print detail
```

Nếu rollback đúng baseline đợt này và chưa có option mới được thêm vào network sau đó, `dhcp-option` ban đầu là rỗng:

```routeros
/ip dhcp-server network set [find where address="192.168.0.0/22"] dhcp-option=""
```

Nếu đã có thay đổi vận hành sau triển khai, chỉ gỡ tên `nxb-capport-114`, không dùng lệnh đặt rỗng để mất các option mới khác.
