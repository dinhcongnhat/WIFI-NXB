# Roaming và giữ phiên khi chuyển tầng — 06/11/2026

## Phạm vi và chẩn đoán

Người dùng phản ánh nhiều máy có sóng nhưng khựng Internet khi đi tầng 10 → 9 → 8, rồi yêu cầu áp dụng cho toàn bộ AP online. Giữ cấu hình riêng các AP tầng 11 và hai AP T1 - Sảnh/T1 - Phòng sách phục vụ vùng phủ rộng; không reset phiên đang hoạt động, không xóa DHCP lease. AP đang đổi radio có thể làm thiết bị nối lại ngắn.

Snapshot ban đầu: 72 AP được quản lý; sau khi thêm một AP lên lại, có 71 online. Phần cứng gồm U7 LR và các mẫu AC-LR/nanoHD; không coi tất cả là cùng một model. HL-T10 thực tế là UAP-AC-LR 6.8.2, trước chỉnh vẫn dùng công suất Auto và 5 GHz 40 MHz. HL-T8/T9 đã dùng công suất cố định và 20 MHz, cùng kênh 48. Chưa có khảo sát RSSI lúc đi bộ để kết luận nguyên nhân RF duy nhất.

Đo ngắn từ ba AP hành lang: gateway trung bình 0,350 / 0,479 / 0,578 ms; 1.1.1.1 trung bình 1,071 / 1,464 / 1,479 ms, mỗi đích 5 gói, không mất gói. Đây là đường quản trị có dây, không phải phép đo tốc độ/mất gói từ điện thoại lúc chuyển tầng. MikroTik CPU 0% trong snapshot; không sửa DNS, DHCP, NAT hoặc firewall trong lượt này. HL-T2 vẫn uplink 100 Mbps; cần kiểm tra cáp/PoE/cổng switch nếu muốn đạt GbE, không ép tốc độ bằng phần mềm.

Kiểm tra read-only trực tiếp 71 AP: 70 AP đọc được mca-dump và forwarding ipset, một AP Phòng họp 702 (70:a7:41:e8:d3:f2) timeout SSH handshake. Đã thấy một máy trên PHÒNG HỌP 602 có station authorized=true nhưng MAC thiếu trong forwarding ipset; Controller cùng ledger vẫn active/cùng AP. Mẫu này chứng minh có thể lệch trạng thái giữa Controller và thực thi tại AP, không chứng minh mọi lượt khựng có cùng nguyên nhân. Các AP không nhất thiết có toàn bộ MAC còn phiên trong allow-set; việc thiếu MAC trên AP chưa có association không tự được coi là lỗi.

## Cấu hình RF đã áp dụng

- Pilot HL-T8: 5 GHz kênh 157, 20 MHz; HL-T9: 149, 20 MHz; HL-T10: 40, giảm 40 → 20 MHz. Đã đọc cấu hình AP, kiểm tra channel trực tiếp bằng iw ở U7 và VAP/config ở AC-LR. Telemetry mca/VAP có thể tạm giữ kênh cũ, không dùng nó làm bằng chứng duy nhất.
- Minimum RSSI 5 GHz: -80 dBm cho các AP trong phạm vi. 2,4 GHz giữ trạng thái Minimum RSSI hiện hữu, không ép ngưỡng trên các máy cũ. NXBST-2026 tiếp tục BSS Transition và Roaming Assistant -75 dBm.
- Các radio Auto ngoài phạm vi bảo vệ chuyển công suất cố định 2,4 GHz 10 dBm / 5 GHz 17 dBm; giữ công suất custom đang có. Mức phát thực tế chịu giới hạn phần cứng/quy định và có thể khác trường cấu hình.
- Độ rộng radio trong phạm vi là 20 MHz; giữ kênh cố định sẵn có, chỉ chốt những kênh còn Auto về kênh vận hành hợp lệ. Không lập lại toàn bộ kênh các phòng theo số phòng khi chưa có đo vị trí.
- Triển khai tuần tự 62 AP bổ sung, không có AP bị bỏ qua vì offline trong lượt ghi. Cùng ba AP pilot, tổng phạm vi 65 AP; sáu AP vùng phủ/tầng 11 giữ nguyên. Controller xác nhận đủ 62 lượt; kiểm tra runtime sau đó xác nhận min-RSSI trên 64/65 AP, một AP Phòng họp 702 còn cần xác minh SSH.

Minimum RSSI ngắt thiết bị dưới ngưỡng; thiết bị tự quyết định AP mới và có thể chọn lại AP cũ nếu vùng phủ không đủ. Không cam kết một ngưỡng đảm bảo roaming không gián đoạn. Ngưỡng -80 là mức khởi đầu bảo thủ, cần walk test trước khi siết lên -75/-70. Nguồn: [Ubiquiti Minimum RSSI](https://help.ui.com/hc/en-us/articles/221321728-Understanding-and-Implementing-Minimum-RSSI), [BSS Transition và Roaming Assistant](https://help.ui.com/hc/en-us/articles/32065480092951-UniFi-WiFi-SSID-and-AP-Settings-Overview).

## Sửa đối soát quyền Internet

Mã cũ trong campaign-roaming-worker bỏ qua client nếu Controller báo authorized=true, AP không đổi và không có cờ roamingPending. Nếu bảng forwarding của AP đã lệch, worker không có cơ hội đọc lại AP để khôi phục.

Bản sửa giữ hàng đợi ưu tiên tối đa 12 client vừa đổi AP/chưa được Controller xác nhận; thêm hàng đợi audit luân phiên tối đa 8 client đang được báo bình thường. Audit gọi luồng resume có khóa MAC, kiểm tra AP forwarding, SSID/WLAN, thời hạn và reset epoch hiện hữu. Chỉ cấp lại khi đủ điều kiện, không bắt consent lại, không gia hạn expiresAt/authorizedAt. Máy hết hạn, miễn xác thực, campaign khác hoặc bị reset không bị tự cấp quyền theo nhánh này. Phần khôi phục chờ phát hiện/đối soát, không phải cam kết 0 ms khi roaming.

Đã kiểm thử red trước sửa: hai test mới thất bại trên mã cũ. Sau sửa 154 test thuộc bốn suite roaming/session/AP-association đạt; TypeScript không lỗi. Chưa có walk test sau cấu hình vì người dùng chưa thể đi thử. Kết quả triển khai image và hậu kiểm ghi bổ sung bên dưới.

## Rollback

Mọi snapshot/plan và log chứa MAC/credential nằm trong `.tmp/roaming-20261106/`, thư mục 700/file 600, không đưa vào Git. `rollback.cjs` khôi phục đúng các trường của plan và dừng nếu phát hiện chỉnh sửa mới. Chạy ở backend, dùng plan full; nếu cần rollback pilot thì cung cấp plan.json riêng. Thứ tự rollback full trước, pilot sau. Chỉ thực hiện khi quyết định khôi phục:

```bash
docker cp .tmp/roaming-20261106/rollback.cjs wifi-marketing-backend:/app/tmp/roaming-rollback.cjs
docker cp .tmp/roaming-20261106/full-plan.json wifi-marketing-backend:/app/tmp/roaming-full-plan.json
docker exec -e RF_ROLLBACK_CONFIRM=20261106 wifi-marketing-backend node /app/tmp/roaming-rollback.cjs
```

Có thể thêm `-e RF_ROLLBACK_MAC=<MAC>` để phục hồi riêng một AP. Backend trước sửa là image `wifimarketing:portal-reconcile-v2-20261106`; đổi APP_IMAGE và recreate backend/frontend để rollback code, giữ DB và DHCP. Rollback code sẽ khôi phục điểm bỏ sót audit vừa phát hiện.

## Kết quả triển khai và hậu kiểm

Image `wifimarketing:roaming-guard-20261106` đã chạy trên backend/frontend production khoảng 15:21 giờ Việt Nam. Manifest list `sha256:e1404e5f10c33f8b4c23392736ca965fa76dea1dfc52710194fb42899d6d0efc`; hash file worker trong image khớp host. Bộ kiểm thử mở rộng: 237 test thuộc bảy suite đạt, TypeScript không lỗi.

Hậu kiểm giữ đủ 111 native grant có trước cập nhật, thêm hai grant phát sinh hợp lệ, không grant cũ bị xóa; Controller không MAC bị block, không intent pulse đang blocking. Phép thử một phiên đang active qua API Portal: 200/bypass=true trong 857 ms, authorizedAt/expiresAt giữ nguyên, không reset client. Đây không phải phép thử đi bộ qua các tầng.

Worker mới đã có các lượt healthy, audited=8, pending=0/failed=0; duration quan sát 1,44–3,60 giây tùy lượt và số client cần khôi phục. `restored` là số kết quả resume xác nhận authorized, không phải số lần luôn phát lệnh authorize-guest. Hàng đợi luân phiên có độ trễ phát hiện; không hứa mọi máy không mất một gói hay chuyển AP tức thời. Session worker riêng còn các hồ sơ cũ waiting/deferred và retry cleanup/reconnect; không đánh đồng trạng thái roaming healthy với mọi lịch sử reset đã đối soát sạch.

AP Phòng họp 702 thực tế vẫn online, không có client trong mẫu; không reboot. Công cụ audit mặc định chọn khóa khác khóa RSA controller lưu, làm timeout kiểm tra. Đã dùng RSA đã đối chiếu, kiểm tra MAC/IP qua ARP và khóa public Ed25519 qua kênh xác thực; kiểm tra đăng nhập Ed25519 độc lập và lưu pin tương ứng. Trước thao tác AP này chưa có pin trong bảng SystemSetting. Đọc lại bằng client mặc định thành công và min-RSSI đúng; đây là sửa bootstrap/audit trust, chưa có bằng chứng AP này gây lỗi roaming người dùng trước đó.

Trong lúc triển khai, AP T10-1003 vừa lên online. Đã bổ sung Minimum RSSI 5 GHz -80 riêng AP này, giữ các thông số cố định đã có. Cùng phạm vi ban đầu, tổng 66 AP có chính sách này; sáu AP bảo vệ giữ nguyên. Kiểm tra cũng phát hiện pin cũ không khớp ở T8-808 và T10-1003. Chỉ cập nhật pin sau khi đối chiếu fingerprint do Controller adopted cung cấp, IP/MAC trên ARP router và đọc MAC qua phiên SSH xác thực. Backup JSON cũ/mới lưu private, ghi bằng compare-and-swap; sau đó tắt cờ chấp nhận fingerprint controller của công cụ và xác nhận lại bằng pin mới. Không tắt host-key verification của ứng dụng hoặc sửa khóa SSH trên AP.

Rollback RF có ba plan: full-plan.json (62 AP), plan.json (3 AP pilot), late-plan.json (AP vừa online). Khôi phục theo trường patch và dừng nếu có drift; không phục hồi toàn bộ cấu hình AP bằng snapshot cũ. Pin chỉ khôi phục nếu đã xác minh AP thực sự trình bày khóa tương ứng, không ghi trả pin cũ đang sai. Bản vá code độc lập: outputs/roaming-continuity-20261106.patch.

Hậu kiểm cuối đọc được 71 AP online, không có lỗi đọc trong mẫu; 65 AP đang online thuộc phạm vi đạt min-RSSI -80. HL-T2 đã đạt ở lượt runtime trước nhưng rời online ở lượt quét cuối; trạng thái đọc riêng sau đó là 1. AP này trước đó chỉ thương lượng uplink 100 Mbps. Không coi snapshot thiếu AP offline là đã xác minh lại radio của AP đó; cần kiểm tra cáp/nguồn/cổng switch nếu tái diễn. Không có máy active đang có association bị thiếu forwarding trong snapshot cuối.

Người dùng xác nhận đã bấm lại dây. Đọc lại HL-T2 lúc 15:30–15:31 giờ Việt Nam: online, uplink up=true, 1000 Mbps/full-duplex, rx_errors=0/tx_errors=0. Cấu hình 5 GHz vẫn 20 MHz, công suất custom 18, min-RSSI enabled/-80. Việc AP offline ngắn trước đó phù hợp thao tác dây/nguồn đang diễn ra; không kết luận đó là lỗi tái phát sau bấm dây.
Đọc runtime HL-T2 sau bấm dây xác nhận min-RSSI bật đúng ngưỡng; ping gateway 5/5 gói không mất. Hai lần lấy uplink liên tiếp đều 1 Gbps/full-duplex. Cùng 65 AP đã xác minh trong snapshot cuối, đủ 66 AP cấu hình đã được xác minh runtime ít nhất một lần; chưa có walk test thực địa.


## Sự cố mất gói trong walk test sau triển khai

Người dùng đã cung cấp mất gói thực tế và bổ sung lỗi tầng 2 → 1. Điều tra, thay đổi kênh có chọn lọc, sửa pin T6-607 và các giới hạn xác minh được ghi tại [staircase-packet-loss-2026-11-06.md](staircase-packet-loss-2026-11-06.md). Chưa kết luận roaming toàn hệ thống đã hết mất gói; T6-601/T8-803 đã trả cấu hình kênh về giá trị cũ vì runtime chưa chuyển; 7 AP còn lại đã xác minh kênh mới trực tiếp.


## Điều chỉnh công suất theo vai trò phòng/hành lang

Sau phản hồi tiếp theo đã áp dụng thử chênh lệch công suất nhỏ trên 65 AP, bảo vệ T11/sảnh/Bãi xe và giữ hai băng có station yếu. Chi tiết, công suất thực tế, kiểm tra và rollback tại [rssi-power-review-2026-11-06.md](rssi-power-review-2026-11-06.md). Chưa có kết quả walk test T11 → T1 sau thay đổi; không coi hậu kiểm cấu hình là bảo đảm không mất gói.


Cập nhật sau lượt đi T11 → T6: người dùng báo lỗi còn ở T10 → HL-T9. Cấu hình mới cho ba AP chuyển tiếp và hai AP tầng 1, cùng giới hạn xác minh, nằm trong [hl10-hl9-roaming-2026-11-06.md](hl10-hl9-roaming-2026-11-06.md). Baseline mới này thay thế trạng thái Minimum RSSI của HL-T10/T9/T2 và công suất hai AP T1 trong các mục trước.


Cập nhật lúc 18:02 ngày 06/11: chưa thấy bằng chứng trùng IP HL-T9 .17 qua Controller/DHCP/ARP và arping. Đã triển khai pilot đối soát trực tiếp AP để giảm phụ thuộc stat/sta khi roaming; giữ nguyên grant và thời hạn. Chi tiết mã nguồn, kiểm thử, hậu kiểm và rollback tại [hl9-ip-and-session-2026-11-06.md](hl9-ip-and-session-2026-11-06.md). Chưa có walk test sau bản code mới.


## Cập nhật ngày 07/11: vùng phủ hành lang và phòng

Đã tăng công suất phát thực tế hành lang lên 14/23 dBm (HL-T10 AC-LR 14/22), giảm phòng về 6/12 với ngoại lệ băng yếu. Chi tiết kiểm chứng từng AP, kênh, phạm vi bảo vệ và rollback trong [corridor-room-power-2026-11-07.md](corridor-room-power-2026-11-07.md). Đây là baseline mới thay thế mức công suất ngày 06/11; chưa có heatmap/walk test sau thay đổi.


Cập nhật 07/11 lúc 13:55: đã tái hiện lỗi quyền guest trên T6-601 khi RSSI -53 dBm và mở observer toàn AP có guest WLAN. Xem [bằng chứng, giới hạn và triển khai](roaming-authorization-fleet-2026-11-07.md). Không xem các phép đo ping có dây trước đó là bằng chứng handoff WiFi không mất gói.


Cập nhật 07/11 lúc 14:30: bổ sung chuẩn bị native guest cache trước khi chuyển AP, sau phản hồi 601 ổn nhưng 607 còn rớt. Đã triển khai backend và xác minh cache máy thử trên 69/69 AP online phát NXBST-2026; không thay radio hoặc ngắt phiên người dùng. Chi tiết nguyên nhân, kiểm thử, phạm vi và rollback: [roaming-authorization-fleet-2026-11-07.md](roaming-authorization-fleet-2026-11-07.md). Cần walk test lại để đánh giá mất gói thực tế.
