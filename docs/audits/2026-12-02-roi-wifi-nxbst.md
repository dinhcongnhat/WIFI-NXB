# NXBST-2026 · Thiết bị rời Wi-Fi rồi kết nối lại

07:00–09:22 ngày 02/12/2026, giờ Việt Nam. Đọc SSH 73 AP đã xác minh danh tính và đối chiếu sự kiện trên controller toàn site. T7‑704 chỉ có dữ liệu controller. Mẫu đếm chọn các khung rời mạng mã 8 từ phía máy khách trên SSID khách, lần kết nối quan sát tiếp theo về cùng AP sau 10–600 giây, và controller xác nhận kết nối thành công trên cùng SSID trong vòng 10 giây quanh mốc quay lại. Dữ liệu mang tính quan sát, có thể thiếu sự kiện của thiết bị hoặc firmware. Khoảng giữa hai mốc không đo trực tiếp thời gian mất Internet. Một MAC có thể xuất hiện ở nhiều AP.

| AP | Lượt | MAC riêng | Khoảng cách giữa hai mốc (giây) |
|---|---:|---:|---:|
| T9 - 901 | 32 | 2 | 10–426 |
| T2 - 205 | 21 | 1 | 10–407 |
| T4 - 405(Phòng họp) | 19 | 1 | 13–297 |
| T7 - 701 | 17 | 5 | 10–270 |
| T4 - 404 | 13 | 2 | 18–585 |
| T9 - 908 | 12 | 1 | 28–594 |
| T3 - 303 | 11 | 1 | 11–590 |
| T7 - 707 | 9 | 1 | 16–518 |
| T1 - Sảnh | 7 | 2 | 41–413 |
| T3 - 302 | 4 | 1 | 16–130 |
| T5 - 502 | 3 | 1 | 77–195 |
| PHÒNG HỌP 902 | 2 | 1 | 38–403 |
| T1 - Phòng sách | 1 | 1 | 21–21 |
| T5 - 503 | 1 | 1 | 110–110 |
| T9 - 907 | 1 | 1 | 50–50 |

Tổng 153 lượt, 19 MAC, 15 AP. T7‑701 có 5 MAC. T2‑205 và T4‑405 mỗi nơi tập trung ở một MAC. Có 789 sự kiện roaming thành công và 13 thất bại với SSID đích NXBST-2026 trong cửa sổ. Log AP cũng có khung ngắt do AP gửi. Tại sảnh, mẫu chi tiết 09:25:51 (sau cửa sổ thống kê) cho thấy AP nhận thông báo máy đã roam trước khi gửi disassoc mã 8. Không thể dùng riêng mã 8 để kết luận người dùng tắt Wi-Fi hoặc AP làm rớt cuộc gọi.

## Rà soát và hiệu chỉnh lúc 09:39 ngày 02/12, giờ Việt Nam

T1‑Sảnh có Minimum RSSI bật trên 2,4 GHz ở −75 dBm. Đã tắt riêng tùy chọn này theo cấu hình vận hành đã chốt. Sau khi AP nhận cấu hình, 74/74 AP quản lý online và 0 AP còn bật Minimum RSSI. Sảnh phát 2,4 GHz kênh 1 ở 6 dBm và 5 GHz kênh 44 ở 17 dBm, cả hai 20 MHz. Các lần iPhone gửi disassoc trên 5 GHz trước đó chưa được giải thích bằng thay đổi này.

R1 báo PPPoE liên tục hơn 5 tuần, CPU 1%, khoảng 3.700 kết nối trên sức chứa 1.048.576. Timeout UDP một chiều 30 giây, luồng hai chiều 3 phút. VLAN 20 có NAT ra PPPoE, cho phép lưu lượng ra WAN sau xác thực và loại lưu lượng established/related khỏi FastTrack. DHCP khách lease 1 ngày, số lease conflict hiện tại là 0. Phiên hotspot của iPhone bắt đầu lúc 07:51:38 và còn active lúc kiểm tra. Proxy ghi /api/captive trả HTTP 200 trong khoảng 20 ms lúc 08:04:12 và 08:07:50 cho IP của máy. Log HTTP chỉ xác nhận phản hồi của endpoint.

R2 và bốn switch tầng nhận đúng RSTP root từ core. Hai mẫu cách nhau khoảng 18 giây trên bảy thiết bị MikroTik không thấy tăng ở các bộ đếm FCS, RX error events, link-downs hoặc TX queue drops đã đọc. Cổng T2 ether24 nối sảnh ghi lần link-down cuối ngày 06/11. Chưa có phép đo luồng âm thanh từ điện thoại khi sự cố diễn ra để kết luận nguyên nhân hoặc xác nhận cuộc gọi đã ổn định.
