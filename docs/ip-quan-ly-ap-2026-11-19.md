# Kiểm tra IP quản lý của AP và VLAN — 19/11/2026

## Kết quả

| Hạng mục | Thực tế | Đánh giá |
|---|---|---|
| 69/75 AP: IP static | 192.168.0.11–0.90, mask 255.255.252.0 (/22), gateway 192.168.0.1, DNS 192.168.0.1, mạng quản lý "Default" (không gắn tag) | **Đúng** |
| IP static có trùng dải DHCP `pool-lan` (192.168.0.100–192.168.3.254) | Không AP nào | Không xung đột |
| IP static trùng nhau | Không | — |
| 6 AP dùng DHCP, lease **động** trên `dhcp-lan` | T9 - 903 (192.168.1.126), T7 - 704 (192.168.1.168), T12 - Phòng Thể Thao (192.168.2.15), "Phòng họp 702" `70:a7:41:e8:d3:f2` (192.168.2.39), Tầng Hầm - Bảo Vệ (192.168.3.155), AC LR (192.168.1.136) | IP có thể đổi khi lease hết hạn hoặc máy khác chiếm. Vẫn chạy được, nhưng không đồng bộ với 69 AP còn lại |
| AC LR `74:ac:b9:69:68:c1` | `adopted=false`, `state=2` (chờ adopt), firmware 6.8.2, không phục vụ khách | Thiết bị treo trên LAN, cần adopt hoặc gỡ |
| Router: `192.168.1.1/22` "TEMP old AP gateway recovery" | Không AP nào dùng làm gateway (cả 69 AP static đều dùng 192.168.0.1) | Có thể gỡ, nhưng thuộc mạng LAN nhân viên nên **không đụng** khi chưa có quyết định của anh/chị |

## VLAN có bị "trỏ sai" không?

**Không.** Thiết kế hiện tại đúng chuẩn UniFi:
- **Quản lý AP** (IP của AP, controller, SSH): mạng Default, không gắn tag, 192.168.0.0/22. AP bắt buộc có IP ở mạng này để controller quản lý.
- **Dữ liệu của khách**: AP gắn tag theo SSID:
  - NXBST-2026 → VLAN 20 (192.168.16.0/21);
  - WIFI PHÒNG HỌP → VLAN 11 (192.168.8.0/22);
  - WFH / Management-Wifi → không gắn tag (LAN).
- AP **không cần** IP ở VLAN 20/11. Đó là mạng của máy khách.
- Các IP 192.168.1.x, 2.x, 3.x **vẫn cùng mạng** 192.168.0.0/22 (/22 gồm 192.168.0.0 → 192.168.3.255), nên không sai.

Sự cố T5-501-2 ngày 19/11 là AP bị kẹt phần chuyển VLAN 20, không liên quan tới IP quản lý.

## Phương án

1. **Chuyển 5 AP đang dùng DHCP sang IP static** (cấu hình trên UniFi, không sửa DHCP của LAN):
   - Dùng IP chưa có thiết bị dùng, ngoài dải pool (dưới 192.168.0.100), mask /22, gateway và DNS 192.168.0.1, giống 69 AP còn lại.
   - Dải 192.168.0.91–0.99 hiện chỉ còn mục ARP cũ của điện thoại (failed/stale, không ai trả lời ping). Phải kiểm tra lại từng IP ngay trước khi gán.
   - Mỗi AP khởi động lại phần mạng khoảng 1–2 phút; mọi SSID trên AP đó, kể cả WFH/Management, rớt trong thời gian này. Làm sau 22:00.
2. **AC LR**: adopt vào controller nếu đang dùng, hoặc gỡ nếu là thiết bị thừa.
3. **Hai AP cùng tên "Phòng họp 702"**: xác định vị trí thực tế của `70:a7:41:e8:d3:f2` và đặt lại tên.
4. (Tùy chọn, dài hạn) Tách VLAN quản lý riêng cho AP/switch, tách khỏi LAN nhân viên. Đây là thay đổi lớn, đụng tới mạng LAN, cần lập kế hoạch riêng. **Hiện chưa cần.**
5. Gỡ IP TEMP `192.168.1.1/22` khỏi router: chỉ làm khi anh/chị đồng ý, vì đây là cấu hình mạng LAN.
