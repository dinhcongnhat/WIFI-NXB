# Lịch Reset 1 lần/ngày và kiểm tra thời gian kết nối — 19/11/2026

## 1. Tính năng: chọn lịch Reset của "Phiên làm việc"

Hộp thoại "Thời hạn phiên WiFi" (Chiến dịch → ⋮ → Thời hạn phiên). Khi tích **Phiên làm việc**, hộp thoại hiện 2 nút:

| Nút | Hành vi |
|---|---|
| **2 lần/ngày** (mặc định, như hiện nay) | Reset 13:30 (giãn từng máy, khoảng 13:32–13:52) và 00:59 |
| **1 lần/ngày** | Chỉ Reset 00:59. Phiên đăng nhập trong ngày kéo dài tới 00:59 đêm đó |

Thay đổi trong code:
- `campaign-session-policy.ts`: thêm trường `workResetMode` (`twice` | `nightly`; không lưu trường này nghĩa là `twice`). `workSessionDeadline` ở chế độ `nightly` chỉ dùng mốc 00:59.
- `campaign-reset-policy.ts`: ở chế độ `nightly`, mã reset (epoch) không đổi lúc 13:30. Trang portal mở từ sáng vẫn bấm Kết nối được buổi chiều.
- `api/campaigns/[id]/session-policy`: PUT nhận và kiểm tra `workResetMode`; lần lưu sau giữ nguyên lựa chọn nếu không gửi lại; GET trả về lựa chọn hiện tại.
- `CampaignSessionPolicyDialog.tsx`: 2 nút chọn; phần mô tả và thông báo hiện đúng giờ Reset.

Khi chuyển một chiến dịch đang chạy sang **1 lần/ngày**, worker phiên gateway tự nới các phiên đang có hạn 13:30 lên 00:59, không bắt đăng nhập lại. Khi chuyển ngược về **2 lần/ngày**, phiên đang chạy giữ hạn hiện tại (không bao giờ bị rút ngắn); lần đăng nhập sau mới theo lịch 13:30.

Test: `tests/campaign-session-api.test.ts`, `tests/hotspot-gateway.test.ts`, `tests/hotspot-gateway-sessions.test.ts`. Toàn bộ 1909 test pass. Image `wifimarketing:reset-mode-20261119` **đã build, chưa deploy**.

**Về ảnh chụp ô "Phiên làm việc" chưa tích:** DB của NXBCTQGST vẫn ghi `workSessionEnabled: true`, và test xác nhận API trả đúng giá trị này. Nếu mở hộp thoại mà ô chưa tích, đừng bấm "Lưu thời hạn": lưu khi ô chưa tích sẽ tắt Phiên làm việc và chuyển sang tính 240 phút.

## 2. Thời gian kết nối chậm (`AP_LONG_MAX_ASSOCIATION_TIME`): DHCP VLAN 20 hay sóng WiFi?

| Kiểm tra | Kết quả |
|---|---|
| Bắt gói DHCP trên `vlan20-guest` (60 s, tcpdump) | Request → ACK trong **0,4 ms** |
| Log DHCP router | `dhcp-guest`: **0** lần "offering lease … without success", 0 conflict/NAK. Toàn bộ 191 lần thất bại thuộc `dhcp-lan` (MAC D0:EA:11… và 04:F4:1C…, tức các switch MikroTik tự xin DHCP thừa; lỗi có từ trước, thuộc mạng LAN nên không xử lý) |
| Pool `pool-guest` | 179/khoảng 2.000 địa chỉ đang dùng |
| Cảnh báo UniFi 18/11 | `AP_LONG_MAX_ASSOCIATION_TIME` 183, `USER_LOW_PHY_RATE` 206, `USER_IP_TIMEOUT` 27, `USER_HIGH_TCP_LATENCY` 26. API UniFi chỉ giữ dữ liệu khoảng 2 ngày, nên không so được với trước 17/11 |

**Kết luận: không phải DHCP.** Thời gian kết nối chậm đến từ phía sóng:
- 5 GHz đồng kênh dày (36 cặp AP cùng tầng trùng kênh);
- AP hành lang phát 23 dBm hút máy từ phòng (lệch công suất), nên máy dò và chọn lại AP nhiều lần.

Cách xử lý vẫn là phương án phân kênh và hạ công suất AP hành lang trong `docs/phan-kenh-ap-2026-11-19.md`.

Ghi nhận thêm: một số máy được cấp **IP khác** khi kết nối lại. Ví dụ `22:C6:61:15:2E:43` đổi từ .43 sang .41 lúc 13:52, sau khi bị kick theo lịch Reset. Hotspot gắn phiên với IP, nên lớp `resumeGatewaySession` tự đăng nhập lại cho đúng MAC còn hạn (19/11: 18 lần), người dùng không thấy popup.
