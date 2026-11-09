# DNS nội bộ và tốc độ Portal — 06/11/2026

> Cập nhật 06/11/2026: CAPPORT API và DHCP Option 114 đã được bật; trạng thái mới nhất, kiểm chứng và rollback nằm trong [biên bản triển khai Option 114](capport-option114-deployment-2026-11-06.md). Các mô tả “chưa bật” bên dưới là ghi nhận tại thời điểm audit trước đó.

## Nguyên nhân kết quả nslookup vẫn là IP public

Bản ghi tĩnh trên MikroTik đã đúng: wifi.nxbctqg.net → 192.168.1.253. Tuy nhiên máy chủ nxb dùng systemd-resolved stub 127.0.0.53 với upstream trên eno1 là 8.8.8.8. Truy vấn đó không đi qua resolver LAN nên vẫn nhận 103.238.68.47. 127.0.0.53 không phải lỗi và không cần thay symlink /etc/resolv.conf.

## Đã áp dụng

- Đổi DNS của **eno1** sang 192.168.0.1 trong `/etc/netplan/50-cloud-init.yaml`, giữ nguyên IP 192.168.1.253/22, default route, eno2 và các interface khác.
- Cập nhật DNS runtime bằng resolvectl, flush cache máy chủ. Không chạy netplan apply, không down/up card mạng, không restart Docker hoặc controller.
- Chạy netplan generate thành công; cấu hình networkd được sinh có `DNS=192.168.0.1`. File Netplan lưu thay đổi để dùng khi khởi động/cấu hình lại. Chưa reboot để kiểm thử; nếu cloud provisioning bên ngoài ghi lại Netplan thì cần giữ thay đổi DNS này trong nguồn cấu hình đó.
- Tailscale tiếp tục dùng 100.100.100.100 và các domain route riêng. eno2 không có DNS scope đang hoạt động, giữ nguyên cấu hình cũ của card dự phòng.
- Backend và frontend chạy host network, cùng dùng resolver host. Node `resolve4` trong cả hai container đã trả 192.168.1.253; không cần ghi /etc/hosts hoặc hardcode IP vào code.

Kết quả lệnh trên máy chủ lúc 00:13 giờ Việt Nam:

```text
Server: 127.0.0.53
Address: 127.0.0.53#53
Name: wifi.nxbctqg.net
Address: 192.168.1.253
```

Chỉ hostname Portal được MikroTik trả bản ghi LAN; những tên miền khác vẫn được resolver gateway hỏi upstream khi chưa có cache. Không tuyên bố toàn bộ truy vấn Internet không bao giờ dùng DNS bên ngoài.

## DHCP và pre-authorization

Đọc lại MikroTik xác nhận network 192.168.0.0/22 đang phát `dns-server=192.168.0.1`; không sửa DHCP, pool, lease, Option43 hoặc Option114. Máy tự đặt DNS ngoài/DoH, còn cache cũ hoặc đang dùng dữ liệu di động có thể vẫn nhận IP public. Không ép chặn DNS ngoài hoặc intercept HTTPS để sửa hiện tượng này.

Phát hiện ảnh hưởng phụ cần khắc phục: worker `syncPortalWalledGarden` quản lý IP theo kết quả lookup trên server. Khi lookup đổi từ public sang LAN, nó dọn mục public do service sở hữu. Sau kiểm tra ownership đã được worker xóa, đã khôi phục `allowed_subnet_3=103.238.68.47/32` thành **mục cố định do quản trị**, không đưa vào danh sách IP do worker sở hữu. Điều này giúp khách còn cache public DNS vẫn truy cập Portal trước auth.

Sau readback, UniFi có:

- `allowed_subnet_1=192.168.1.253/32`.
- `allowed_subnet_2=wifi.nxbctqg.net`.
- `allowed_subnet_3=103.238.68.47/32`, mục cố định.

Code hiện hữu chỉ dọn mục mà service còn sở hữu, giữ mục quản trị. Hai suite walled-garden đạt **9/9 tests**. Không cần sửa code hoặc rebuild image. Khi IP public thay đổi, cần cập nhật mục cố định theo địa chỉ mới đã xác minh.

## Kiểm chứng tốc độ và hoạt động

- nslookup/resolvectl trên host và Node resolve4 trong backend/frontend đều trả IP LAN.
- Curl qua hostname đã ghi nhận peer=192.168.1.253; Portal 200 và TLS verify 0.
- Ép hostname về public IP để kiểm tra đường dự phòng: Portal 200, TLS verify 0.
- API mở lại phiên còn hạn: **2.996 / 541 / 576 ms**; bypass đúng, authorizedAt/expiresAt không đổi. Lượt đầu vẫn chậm hơn, nên không coi thay DNS là đã giải quyết toàn bộ độ trễ xác thực.
- Worker báo portalDnsFailures=0, portalSetupFailures=0; vẫn có một blockedOwnership trong trạng thái tổng từ trước. Không tuyên bố toàn hệ thống đã hết cảnh báo.
- Chưa có phép đo từ điện thoại về thời gian OS mở popup hoặc grant lần đầu trong lượt này.

## Những phần tối ưu tiếp cần đúng phạm vi

Portal đã dùng ảnh responsive/nén, font nội bộ, compression và gom login controller từ đợt trước. DNS nội bộ loại đường public cho máy dùng resolver gateway; không bảo đảm hệ điều hành mở popup ngay khi bước vào vùng sóng. Thiết bị cần tự nối SSID đã lưu và gửi captive probe. Trong phiên còn hạn, chuyển AP nên giữ Internet và không yêu cầu consent lại.

RFC8908/8910 CAPPORT và DHCP Option114 là bước có thể hỗ trợ nhận diện captive rõ hơn. **Chưa bật toàn mạng:** DHCP hiện dùng chung nhiều SSID/máy LAN, chưa có phân loại DHCP riêng cho guest; API còn yêu cầu xác minh source client qua đường LAN. Cần pilot đúng client/SSID, xem DHCP ACK và trạng thái API trước khi quảng bá rộng. Không dùng Option114 toàn /22 hoặc cho captive.apple.com đi Internet tự do để tạo dấu hiệu thành công giả.

Không thay RF, RSSI, Fast Roaming hoặc ép tốc độ switch trong lượt DNS này. Xem [audit roaming trước](latency-roaming-audit-2026-11-05.md) về pin AP hành lang đã sửa và uplink HL-T2 100 Mbps.

## Backup và rollback

Backup riêng `.tmp/dns-portal-20261106/`: Netplan before/after, router read-only snapshot, preauth before/after, tests và kết quả API; mode thư mục 700, file 600.

- Khôi phục đúng dòng DNS eno1 về giá trị backup trong Netplan, chạy netplan generate; đặt lại runtime bằng `resolvectl dns eno1 8.8.8.8`, rồi `resolvectl flush-caches`. Các lệnh hệ thống cần quyền root. Không thay các interface/route khác.
- Không gỡ DNS tĩnh MikroTik hoặc mục public pre-authorization chỉ vì rollback DNS host: các mục đó giữ đường truy cập Portal hợp lệ cho client. Nếu cần hoàn tác riêng preauth, chỉ sửa đúng slot khi giá trị còn khớp bản đã ghi, dưới lease hotspot; không restore toàn bộ setting.
- Không cần rollback database schema/media hoặc image ứng dụng vì tác vụ này không đổi các phần đó.
