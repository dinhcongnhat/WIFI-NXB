# KỊCH BẢN KIỂM THỬ THỦ CÔNG TOÀN DIỆN (MANUAL TEST PLAN)

**Hệ thống:** WiFi Marketing & Quản trị Mạng (NXBCTQG)  
**Địa chỉ vận hành:** `https://wifi.nxbctqg.net`  
**Ngày lập:** 2026-12-11  
**Phạm vi:** Toàn bộ 12 phân hệ (Xác thực & MFA, Phân quyền RBAC, Tổng quan, Thư viện Media, Mẫu hiển thị & CMS Builder, Chiến dịch WiFi, Điểm danh họp, Cổng chào Portal, Báo cáo & Người dùng WiFi, Giám sát Zabbix/Syslog, Quản trị UniFi & MikroTik, An ninh & Hardening).

---

## 1. NGUYÊN TẮC AN TOÀN PRODUCTION (BẮT BUỘC TUÂN THỦ 100%)

> **CẢNH BÁO QUAN TRỌNG:** Hệ thống hiện đang chạy trực tiếp (Production) phục vụ người dùng WiFi và các phòng họp thực tế, đồng thời cờ `CAMPAIGN_HOTSPOT_ENABLED=true` đang bật (mọi thao tác kích hoạt chiến dịch trên SSID thật sẽ đồng bộ thẳng xuống UniFi Controller / MikroTik).

### 1.1. Quy tắc vàng "TẠO MỚI → VẬN HÀNH THỬ → XÓA SẠCH"
1. **TUYỆT ĐỐI KHÔNG** sửa, tắt, bật lại, reset, hoặc xóa bất kỳ dữ liệu nào **đang tồn tại sẵn** trên hệ thống (tài khoản thật, chiến dịch thật, mẫu hiển thị thật, file media thật, phiên điểm danh thật, thiết bị miễn xác thực thật, kết nối mạng thật).
2. **CHỈ TẠO MỚI** đối tượng thử nghiệm riêng theo đúng quy ước đặt tên bên dưới, thao tác kiểm thử trên chính đối tượng mới tạo đó, và **XÓA SẠCH** ngay sau khi hoàn thành test case.
3. Mọi kịch bản kiểm thử trên hạ tầng mạng thật (**UniFi**, **MikroTik**, **Cài đặt hệ thống**, **Kết nối mạng**) đều thực hiện ở chế độ **CHỈ ĐỌC (READ-ONLY)** — trừ mục **Thiết bị miễn xác thực** sử dụng địa chỉ MAC giả lập cô lập.

### 1.2. Quy ước đặt tên dữ liệu kiểm thử (bắt buộc để dễ nhận diện và dọn dẹp)
| Loại đối tượng | Quy ước đặt tên | Ví dụ cụ thể |
|---|---|---|
| Tài khoản quản trị test | `test_manual_<vai_tro>` | `test_manual_editor`, `test_manual_operator`, `test_manual_view` |
| Mẫu hiển thị (Template) | `[TEST-MANUAL] ...` | `[TEST-MANUAL] Mau chao thu nghiem 20261211` |
| Chiến dịch (Campaign) | `[TEST-MANUAL] ...` | `[TEST-MANUAL] Chien dich thu nghiem 20261211` |
| Phiên điểm danh họp | `[TEST-MANUAL] ...` | `[TEST-MANUAL] Hop thu nghiem 20261211` |
| File Media upload | `test-manual-...` | `test-manual-banner.png`, `test-manual-xss.svg` |
| Thiết bị miễn xác thực (MAC giả) | Dải MAC cục bộ (Locally Administered) | `02:00:00:aa:bb:cc` |

### 1.3. Vùng CẤM TUYỆT ĐỐI trên hệ thống đang chạy (RED ZONE)
- **KHÔNG** bấm nút **Reset WiFi** (`/api/campaigns/[id]/reset-wifi`) trên bất kỳ chiến dịch nào đang hoạt động (sẽ ngắt kết nối toàn bộ khách đang dùng WiFi).
- **KHÔNG** tạo hoặc bật chiến dịch test ở trạng thái `active = true` / `portalEnabled = true` gắn vào SSID đang phục vụ người dùng thật.
- **KHÔNG** tạo phiên điểm danh test ở trạng thái `ACTIVE` (khung giờ trùng hiện tại) gắn vào SSID phòng họp đang sử dụng.
- **KHÔNG** bấm `Reboot`, `Restart`, `Upgrade`, `Forget`, `Restore`, `Kick/Disconnect`, `Block` khách hàng hoặc sửa cấu hình SSID/VLAN/Firewall/Hotspot/Queue trên UniFi và MikroTik.
- **KHÔNG** chạy lệnh ghi/xóa/script trong mục **API nâng cao** (`/admin/unifi/raw`, `/admin/mikrotik/raw`).
- **KHÔNG** sửa mật khẩu, đổi quyền, vô hiệu hóa, tắt MFA hoặc xóa tài khoản Superadmin/Admin đang vận hành.
- **KHÔNG** cố tình đăng nhập sai quá **40 lần trong 15 phút** từ cùng 1 IP (hệ thống có rate limit theo nguồn IP là 60 lần/15 phút để chống password spray).

---

## 2. CHUẨN BỊ TRƯỚC KHI KIỂM THỬ (PRE-FLIGHT CHECKLIST)

### 2.1. Công cụ và tài nguyên cần chuẩn bị
- Trình duyệt Chrome/Edge bản mới nhất (mở sẵn **1 cửa sổ thường** đăng nhập bằng tài khoản `SUPERADMIN` thật và **1 cửa sổ Ẩn danh (Incognito)** để đăng nhập các tài khoản test).
- Mở sẵn **DevTools (F12)** → tab `Network` và `Console` để kiểm tra mã HTTP, Security Headers và lỗi JS.
- Ứng dụng tạo mã OTP trên điện thoại (Google Authenticator / Microsoft Authenticator / FreeOTP) để test MFA TOTP cho tài khoản test.
- Bộ file mẫu nhỏ chuẩn bị sẵn trên máy tính cá nhân:
  1. `test-manual-banner.png`: Ảnh PNG hợp lệ (< 1 MB, kích thước nhỏ hơn 4000×4000 px).
  2. `test-manual-video.mp4`: Video MP4 hợp lệ ngắn 3–5 giây (< 5 MB).
  3. `test-manual-xss.svg`: File text lưu đuôi `.svg` có nội dung `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><script>alert(1)</script></svg>`.
  4. `test-manual-fake.png`: File văn bản thuần đổi đuôi thành `.png` (magic bytes không hợp lệ).

### 2.2. Ghi nhận mốc hiện trạng Production trước khi test (Pre-flight Snapshot)
*Ghi lại chính xác các con số hiện có trước khi bắt đầu để đối chiếu sau khi dọn dẹp:*

| Hạng mục | Đường dẫn | Số lượng trước khi test | Số lượng sau khi dọn dẹp (phải bằng nhau) |
|---|---|---:|---:|
| Tài khoản quản trị | `/admin/settings/accounts` | | |
| Mẫu hiển thị | `/admin/templates` | | |
| Chiến dịch | `/admin/campaigns` | | |
| Phiên điểm danh họp | `/admin/attendance` | | |
| Thiết bị miễn xác thực | `/admin/unifi/exempt-devices` | | |
| Kết nối mạng | `/admin/settings/connections` | | |

---

## 3. DANH SÁCH KỊCH BẢN KIỂM THỬ CHI TIẾT

> **Ký hiệu mức độ ưu tiên:** `P0` = Bắt buộc/An toàn vận hành & Bảo mật; `P1` = Chức năng nghiệp vụ chính; `P2` = Trải nghiệm/Bổ trợ.

---

### PHẦN 1: XÁC THỰC, PHIÊN LÀM VIỆC, RATE LIMIT & MFA (`MT-AUTH`)

> **Lưu ý an toàn:** Tạo trước tài khoản `test_manual_editor` (mục `MT-RBAC-01`) rồi thực hiện toàn bộ bài test mật khẩu sai, khóa tài khoản, MFA và thu hồi phiên trên `test_manual_editor` tại **cửa sổ Ẩn danh**. Không thử sai mật khẩu trên tài khoản Superadmin thật.

| Mã TC | Ưu tiên | Tên kịch bản | Các bước thực hiện | Kết quả mong đợi | Dọn dẹp | Trạng thái |
|---|---|---|---|---|---|---|
| `MT-AUTH-01` | P0 | Đăng nhập thành công & tải phiên | 1. Mở cửa sổ Ẩn danh, truy cập `https://wifi.nxbctqg.net/admin`.<br>2. Nhập tài khoản `test_manual_editor` + mật khẩu đúng.<br>3. Bấm **Đăng nhập**.<br>4. Tải lại trang (F5). | - Đăng nhập thành công, chuyển vào giao diện quản trị.<br>- Cookie phiên (`token`) có cờ `HttpOnly`, `Secure`, `SameSite`.<br>- F5 vẫn giữ trạng thái đăng nhập (gọi `/api/auth/me` trả `200`). | Giữ phiên cho các bước sau. | [ ] |
| `MT-AUTH-02` | P0 | Đăng xuất & thu hồi token (Denylist) | 1. Mở DevTools → Network, ghi lại giá trị cookie/token hiện tại của `test_manual_editor`.<br>2. Bấm **Đăng xuất**.<br>3. Thử dùng lại cookie/token cũ gọi `GET /api/auth/me` (hoặc bấm Back trình duyệt + F5). | - Chuyển về màn hình đăng nhập.<br>- Token cũ bị đưa vào Redis denylist (`auth:revoked:v1:*`), gọi lại `/api/auth/me` trả `401 Unauthorized`. | Không cần. | [ ] |
| `MT-AUTH-03` | P0 | Khóa đăng nhập lũy tiến khi sai 5 lần (Progressive Lockout) | 1. Tại cửa sổ Ẩn danh, nhập tài khoản `test_manual_editor` và mật khẩu **SAI** liên tiếp **5 lần**.<br>2. Quan sát thông báo ở lần thứ 1–4 và lần thứ 5.<br>3. Ở lần thứ 6 (trong vòng 3 phút), nhập mật khẩu **ĐÚNG**.<br>4. Đợi hết 3 phút, đăng nhập lại bằng mật khẩu **ĐÚNG**. | - Lần 1–4: Báo sai thông tin đăng nhập (không tiết lộ tài khoản tồn tại hay không).<br>- Lần 5: Hệ thống khóa cặp `(tài khoản, nguồn)` trong **3 phút** (lần khóa tiếp theo nhân đôi: 6, 12, 24, 48, tối đa 60 phút).<br>- Lần 6 (đang bị khóa): Bị từ chối dù nhập đúng mật khẩu, hiển thị thời gian khóa còn lại.<br>- Sau 3 phút: Đăng nhập đúng thành công và bộ đếm sai được xóa về 0. | Đã tự xóa bộ đếm sau khi đăng nhập đúng. | [ ] |
| `MT-AUTH-04` | P0 | Bật Xác thực hai bước (MFA TOTP) trên tài khoản test | 1. Đăng nhập `test_manual_editor` → vào menu **Quản trị → Xác thực hai bước** (`/admin/security`).<br>2. Bấm bắt đầu thiết lập MFA.<br>3. Quét mã QR hiển thị (issuer `NXBST WiFi`) bằng ứng dụng Authenticator.<br>4. Nhập sai mã 6 số để kiểm tra báo lỗi.<br>5. Nhập đúng mã 6 số hiện tại và xác nhận kích hoạt. | - Hiển thị QR code + secret Base32.<br>- Nhập sai mã → báo lỗi, chưa kích hoạt.<br>- Nhập đúng mã → bật MFA thành công và trả về đúng **8 mã khôi phục (Recovery Codes)** 32 ký tự hex. | Lưu tạm 8 mã khôi phục để test `MT-AUTH-06`. | [ ] |
| `MT-AUTH-05` | P0 | Đăng nhập với MFA TOTP & chống dùng lại mã OTP (Replay) | 1. Đăng xuất `test_manual_editor`, đăng nhập lại bằng username + mật khẩu.<br>2. Xác nhận màn hình yêu cầu nhập mã xác thực 2 bước.<br>3. Nhập mã TOTP 6 số hợp lệ.<br>4. Ngay trong cùng khung 30 giây đó, đăng xuất và thử đăng nhập lại bằng **chính mã 6 số vừa dùng**. | - Lần 1: Đăng nhập thành công.<br>- Lần 2 (dùng lại mã cũ): Bị từ chối (cơ chế `lastCounter` + `pg_advisory_xact_lock` chặn replay). | Đợi sang chu kỳ 30 giây kế tiếp nếu cần đăng nhập lại. | [ ] |
| `MT-AUTH-06` | P0 | Đăng nhập bằng Recovery Code (dùng 1 lần) | 1. Đăng xuất `test_manual_editor`, đăng nhập lại bằng username + mật khẩu.<br>2. Ở bước MFA, nhập **1 trong 8 mã khôi phục** đã lưu ở `MT-AUTH-04`.<br>3. Đăng xuất và thử dùng lại **chính mã khôi phục đó** lần thứ 2. | - Lần 1: Đăng nhập thành công, số mã khôi phục còn lại giảm đi 1 (còn 7).<br>- Lần 2: Bị từ chối vì mã khôi phục chỉ dùng 1 lần. | Chuyển sang `MT-AUTH-07`. | [ ] |
| `MT-AUTH-07` | P0 | Tắt MFA trên tài khoản test | 1. Vào `/admin/security` của `test_manual_editor`.<br>2. Thực hiện tắt MFA theo yêu cầu xác thực.<br>3. Đăng xuất và đăng nhập lại. | - Tắt MFA thành công, trạng thái hiển thị chưa bật MFA.<br>- Đăng nhập lại chỉ cần mật khẩu, không hỏi mã OTP.<br>- Xóa mục tài khoản test trong ứng dụng Authenticator trên điện thoại. | Xóa OTP khỏi app điện thoại. | [ ] |
| `MT-AUTH-08` | P0 | Tự động thu hồi phiên khi đổi mật khẩu / đổi quyền / khóa tài khoản (`tokenVersion`) | 1. Cửa sổ Ẩn danh đang đăng nhập `test_manual_editor`.<br>2. Ở cửa sổ chính (`SUPERADMIN`), vào `/admin/settings/accounts`, sửa tài khoản `test_manual_editor` (đổi mật khẩu hoặc đổi quyền hoặc tích **Vô hiệu hóa**).<br>3. Quay lại cửa sổ Ẩn danh, tải lại trang hoặc bấm sang tab khác. | - Phiên cũ của `test_manual_editor` bị vô hiệu hóa ngay lập tức (`tokenVersion` tăng lên), tự văng ra màn hình đăng nhập.<br>- Nếu bị tích **Vô hiệu hóa**, đăng nhập lại bị từ chối. | Mở khóa lại nếu còn dùng cho Phần 2, hoặc xóa ở cuối Phần 2. | [ ] |

---

### PHẦN 2: QUẢN LÝ TÀI KHOẢN & PHÂN QUYỀN RBAC (`MT-RBAC`)

> **Lưu ý an toàn:** Chỉ tạo, sửa, kiểm thử và xóa trên 3 tài khoản test mới (`test_manual_editor`, `test_manual_operator`, `test_manual_view`). Không chạm vào bất kỳ tài khoản thật nào.

| Mã TC | Ưu tiên | Tên kịch bản | Các bước thực hiện | Kết quả mong đợi | Dọn dẹp | Trạng thái |
|---|---|---|---|---|---|---|
| `MT-RBAC-01` | P0 | Tạo mới tài khoản test cho từng vai trò | 1. Bằng tài khoản `SUPERADMIN`, vào **Quản trị → Tài khoản quản trị** (`/admin/settings/accounts`).<br>2. Tạo mới 3 tài khoản:<br>- `test_manual_editor` (vai trò `EDITOR` — mặc định: `dashboard:view`, `attendance:edit`, `templates:edit`, `campaigns:edit`, `media:edit`, `reports:view`).<br>- `test_manual_operator` (vai trò `OPERATOR` — mặc định: `dashboard:view`, `monitor:edit`, `unifi:edit`, `mikrotik:edit`).<br>- `test_manual_view` (vai trò `EDITOR` nhưng chỉnh tay chỉ cấp `templates:view`, `campaigns:view`, bỏ `dashboard`). | - Tạo thành công cả 3 tài khoản.<br>- Thử tạo trùng username `test_manual_editor` → báo lỗi `409` ("Tên đăng nhập đã tồn tại").<br>- Preset quyền tự gợi ý đúng theo vai trò và cho phép Superadmin tick tùy chỉnh từng tính năng. | Giữ cho `MT-RBAC-02` → `MT-RBAC-06`, xóa ở `MT-RBAC-07`. | [ ] |
| `MT-RBAC-02` | P0 | Kiểm tra phạm vi quyền của vai trò `EDITOR` | 1. Đăng nhập `test_manual_editor` ở cửa sổ Ẩn danh.<br>2. Kiểm tra menu sidebar hiển thị.<br>3. Truy cập trực tiếp URL các trang không có quyền: `/admin/monitor`, `/admin/unifi`, `/admin/mikrotik`, `/admin/settings`, `/admin/settings/accounts`, `/admin/settings/connections`, `/admin/users`.<br>4. Thử gọi API không có quyền qua DevTools Console: `fetch('/api/admin/accounts')` và `fetch('/api/unifi/overview')`. | - Sidebar chỉ hiện các mục được cấp quyền + **Xác thực hai bước** (`/admin/security`).<br>- Mở URL ngoài quyền → hiển thị thông báo từ chối truy cập ("Tài khoản của bạn chưa được cấp quyền truy cập trang này").<br>- Các API ngoài quyền trả về `403 Forbidden`. | Không cần. | [ ] |
| `MT-RBAC-03` | P0 | Kiểm tra phạm vi quyền của vai trò `OPERATOR` | 1. Đăng nhập `test_manual_operator` ở cửa sổ Ẩn danh.<br>2. Kiểm tra sidebar và truy cập `/admin/monitor`, `/admin/unifi`, `/admin/mikrotik`.<br>3. Thử truy cập `/admin/campaigns`, `/admin/templates`, `/admin/attendance`, `/admin/unifi/settings`, `/admin/unifi/raw`, `/admin/mikrotik/inventory`, `/admin/mikrotik/raw`, `/admin/settings/accounts`. | - Truy cập được `Tổng quan`, `Giám sát hệ thống`, các trang vận hành `UniFi` & `MikroTik`.<br>- Bị chặn ở các trang `Chiến dịch`, `Mẫu hiển thị`, `Điểm danh`, và các trang chỉ dành cho Superadmin (`Cấu hình UniFi`, `API nâng cao`, `Thiết bị MikroTik`, `Cài đặt hệ thống`, `Tài khoản quản trị`). | Không cần. | [ ] |
| `MT-RBAC-04` | P0 | Kiểm tra chế độ chỉ xem (`view`) và tự chuyển trang đầu tiên khi không có `dashboard` | 1. Đăng nhập `test_manual_view` (chỉ có `templates:view`, `campaigns:view`, không có `dashboard`).<br>2. Quan sát URL sau khi đăng nhập vào `/admin`.<br>3. Mở `/admin/templates` và `/admin/campaigns`.<br>4. Thử gọi `POST /api/templates` qua DevTools Console. | - Tự động điều hướng sang trang đầu tiên có quyền (`/admin/templates`) thay vì báo lỗi.<br>- Hiển thị thanh thông báo: *"Chế độ chỉ xem. Tài khoản của bạn không có quyền thay đổi dữ liệu."*.<br>- Nút tạo/sửa/xóa bị ẩn hoặc vô hiệu hóa; gọi trực tiếp API ghi trả `403 Forbidden`. | Không cần. | [ ] |
| `MT-RBAC-05` | P0 | Chặn leo thang đặc quyền hành động nguy hiểm (`requiresAdminAction`) | 1. Đăng nhập `test_manual_operator` (có `unifi:edit`, `mikrotik:edit`).<br>2. Kiểm tra qua DevTools xem API có chặn các yêu cầu mang hành động admin-only (`reboot`, `restart`, `upgrade`, `reset-wifi`, `backup`, `script`...) hay không *(Lưu ý: dùng payload test tới endpoint có kiểm tra quyền hoặc xác nhận UI ẩn hoàn toàn các hành động nguy hiểm này; **KHÔNG** gửi yêu cầu reboot thật bằng Superadmin!)*. | - Tài khoản không phải `SUPERADMIN` bị chặn (`403`) với mọi hành động mức `admin` (bao gồm `/api/campaigns/[id]/reset-wifi`, `/api/settings`, `/api/network/connections` ghi, `/api/admin/accounts`). | Không cần. | [ ] |
| `MT-RBAC-06` | P0 | Bảo vệ chống tự xóa / vô hiệu hóa tài khoản hiện tại hoặc Superadmin cuối cùng | 1. Bằng tài khoản `SUPERADMIN`, vào `/admin/settings/accounts`.<br>2. Quan sát các nút thao tác trên chính dòng tài khoản đang đăng nhập. | - Hệ thống không cho phép tự xóa hoặc tự vô hiệu hóa chính mình, và không cho xóa/hạ quyền Superadmin đang hoạt động cuối cùng. | Không thực hiện sửa tài khoản thật. | [ ] |
| `MT-RBAC-07` | P0 | Xóa sạch toàn bộ tài khoản test | 1. Bằng `SUPERADMIN`, vào `/admin/settings/accounts`.<br>2. Xóa lần lượt `test_manual_editor`, `test_manual_operator`, `test_manual_view`.<br>3. Kiểm tra lại tổng số tài khoản và thử đăng nhập lại bằng 1 tài khoản vừa xóa. | - Cả 3 tài khoản test biến mất khỏi danh sách.<br>- Đăng nhập lại thất bại; mọi phiên cũ (nếu còn mở) bị chặn ở request kế tiếp.<br>- Số lượng tài khoản khớp đúng mốc Pre-flight Snapshot. | **ĐÃ DỌN SẠCH** | [ ] |

---

### PHẦN 3: TỔNG QUAN & GIAO DIỆN ĐIỀU HÀNH (`MT-DASH`)

| Mã TC | Ưu tiên | Tên kịch bản | Các bước thực hiện | Kết quả mong đợi | Dọn dẹp | Trạng thái |
|---|---|---|---|---|---|---|
| `MT-DASH-01` | P1 | Tải dữ liệu trang Tổng quan (`/admin`) | 1. Đăng nhập `SUPERADMIN`, mở `/admin`.<br>2. Kiểm tra các thẻ thống kê (KPI), biểu đồ truy cập, danh sách chiến dịch/hoạt động gần đây.<br>3. Kiểm tra DevTools Console & Network. | - Dữ liệu `/api/dashboard` trả `200`, hiển thị đầy đủ không có `NaN`/`undefined`.<br>- Không có lỗi đỏ Console hoặc request `500`. | Read-only. | [ ] |
| `MT-DASH-02` | P2 | Giao diện Responsive trên Mobile & Tablet | 1. Mở DevTools → Toggle Device Toolbar (chọn iPhone 14 `390×844` và iPad `820×1180`).<br>2. Mở/đóng menu sidebar hamburger, điều hướng qua vài trang chính (`/admin`, `/admin/campaigns`, `/admin/monitor`). | - Không tràn ngang (`horizontal scroll`).<br>- Nút mở sidebar hoạt động mượt, chọn menu tự đóng sidebar trên mobile.<br>- Bảng dữ liệu có thể cuộn ngang gọn gàng trong khung. | Read-only. | [ ] |

---

### PHẦN 4: THƯ VIỆN MEDIA & KIỂM SOÁT UPLOAD (`MT-MEDIA`)

> **Lưu ý an toàn:** Chỉ upload các file mới có tiền tố `test-manual-...` và xóa đúng các file vừa upload. Không xóa hay sửa file media có sẵn của hệ thống.

| Mã TC | Ưu tiên | Tên kịch bản | Các bước thực hiện | Kết quả mong đợi | Dọn dẹp | Trạng thái |
|---|---|---|---|---|---|---|
| `MT-MEDIA-01` | P1 | Upload ảnh hợp lệ (`test-manual-banner.png`) | 1. Vào **Điều hành → Thư viện** (`/admin/media`).<br>2. Tải lên file `test-manual-banner.png`.<br>3. Chờ hoàn tất, bấm xem chi tiết/mở link ảnh `/api/media/...`. | - Upload thành công, hiển thị ảnh thu nhỏ đúng.<br>- Ảnh được backend chuẩn hóa/re-encode (PNG/WebP), tải được qua `/api/media/...` với `200 OK`. | Giữ để test gắn vào Mẫu ở Phần 5, sau đó xóa ở `MT-MEDIA-05`. | [ ] |
| `MT-MEDIA-02` | P1 | Upload video MP4 hợp lệ (`test-manual-video.mp4`) | 1. Tại `/admin/media`, tải lên file `test-manual-video.mp4` (< 5 MB).<br>2. Kiểm tra tiến trình upload (multipart/trực tiếp) và phát thử video. | - Upload thành công, phát được video trong trình duyệt (hỗ trợ Range request / streaming). | Xóa ở `MT-MEDIA-05`. | [ ] |
| `MT-MEDIA-03` | P0 | Chặn file SVG độc hại chứa `<script>` (XSS Upload) | 1. Tại `/admin/media`, thử tải lên file `test-manual-xss.svg` (chứa thẻ `<script>alert(1)</script>`). | - Hệ thống **từ chối** upload (mã `400`, thông báo lỗi định dạng/nội dung không được hỗ trợ).<br>- File không xuất hiện trong thư viện và không lưu trên MinIO. | Không có file phát sinh. | [ ] |
| `MT-MEDIA-04` | P0 | Chặn file giả mạo định dạng (`test-manual-fake.png`) | 1. Tại `/admin/media`, thử tải lên file `test-manual-fake.png` (nội dung text thuần đổi đuôi `.png`). | - Hệ thống kiểm tra magic bytes & decode bằng `sharp`, **từ chối** upload và báo lỗi rõ ràng. | Không có file phát sinh. | [ ] |
| `MT-MEDIA-05` | P1 | Tìm kiếm, lọc & xóa sạch file Media test | 1. Dùng ô tìm kiếm/bộ lọc trên `/admin/media` tìm `test-manual`.<br>2. Sau khi hoàn tất Phần 5 (đã xóa Mẫu test), xóa `test-manual-banner.png` và `test-manual-video.mp4`.<br>3. Tải lại trang và mở lại link `/api/media/...` cũ của file vừa xóa. | - Tìm kiếm lọc chính xác.<br>- Xóa thành công, không còn hiển thị trong thư viện; mở lại URL cũ trả `404`.<br>- Tất cả file media thật trước đó vẫn còn nguyên vẹn. | **ĐÃ DỌN SẠCH** | [ ] |

---

### PHẦN 5: MẪU HIỂN THỊ & CMS BUILDER (`MT-TPL`)

> **Lưu ý an toàn:** Chỉ tạo mới mẫu `[TEST-MANUAL] Mau chao thu nghiem 20261211`. Không chỉnh sửa, xuất bản lại hay xóa bất kỳ mẫu thật nào đang dùng.

| Mã TC | Ưu tiên | Tên kịch bản | Các bước thực hiện | Kết quả mong đợi | Dọn dẹp | Trạng thái |
|---|---|---|---|---|---|---|
| `MT-TPL-01` | P1 | Tạo mới Mẫu hiển thị từ Preset | 1. Vào **Điều hành → Mẫu hiển thị** (`/admin/templates`).<br>2. Bấm **Tạo mới** (`/admin/templates/new`).<br>3. Nhập tên `[TEST-MANUAL] Mau chao thu nghiem 20261211`, chọn 1 mẫu gợi ý (preset) bất kỳ và lưu. | - Tạo thành công, xuất hiện trong danh sách với trạng thái nháp (`DRAFT`).<br>- Ghi lại `ID` của mẫu test trên URL (`/admin/templates/<TEST_TPL_ID>`). | Giữ cho `MT-TPL-02` → `MT-TPL-06`. | [ ] |
| `MT-TPL-02` | P1 | Thiết kế giao diện trong CMS Builder | 1. Mở `/admin/templates/<TEST_TPL_ID>/builder`.<br>2. Sửa tiêu đề, mô tả, chữ nút kết nối (VD: `"Kết nối thử nghiệm"`), chọn ảnh nền là `test-manual-banner.png` từ thư viện Media.<br>3. Chuyển đổi khung nhìn Mobile / Tablet / Desktop trong Builder.<br>4. Bấm **Lưu nháp**. | - Giao diện Builder fullscreen hiển thị đầy đủ, kéo/chọn block không lỗi JS.<br>- Chỉnh sửa hiển thị tức thì trên canvas.<br>- Lưu nháp thành công, F5 giữ nguyên toàn bộ thay đổi. | Giữ cho bước sau. | [ ] |
| `MT-TPL-03` | P1 | Xuất bản (Publish) & Xem trước (`/preview`) | 1. Trong mẫu test, bấm **Xuất bản (Publish)** (`/api/templates/[id]/publish`).<br>2. Mở trang xem trước `/admin/templates/<TEST_TPL_ID>/preview`.<br>3. Kiểm tra hiển thị trên các kích thước màn hình (Mobile 390px, Tablet 820px, Desktop 1440px). | - Trạng thái mẫu chuyển sang `PUBLISHED`.<br>- Trang `/preview` hiển thị đúng nội dung, ảnh nền, nút kết nối mới sửa, không bị lỗi ảnh vỡ hay tràn chữ. | Giữ cho bước sau. | [ ] |
| `MT-TPL-04` | P1 | Lịch sử phiên bản (Revisions) & Khôi phục (Restore) | 1. Sửa tiêu đề mẫu test thành `"Tiêu đề phiên bản 2"` → Lưu & Xuất bản lần 2.<br>2. Mở danh sách **Phiên bản (Revisions)** (`/api/templates/[id]/revisions`).<br>3. Chọn phiên bản 1 và bấm **Khôi phục (Restore)** (`/api/templates/[id]/restore`). | - Danh sách hiển thị đủ lịch sử các bản đã xuất bản kèm thời gian.<br>- Khôi phục xong, nội dung quay về đúng tiêu đề của phiên bản 1. | Giữ cho Phần 6, 7, 8 rồi xóa ở `MT-TPL-05`. | [ ] |
| `MT-TPL-05` | P0 | Xóa sạch Mẫu hiển thị test (thực hiện sau khi xóa Chiến dịch & Phiên họp test) | 1. Đảm bảo đã xóa Chiến dịch test (Phần 6) và Phiên họp test (Phần 7) đang trỏ tới `<TEST_TPL_ID>`.<br>2. Vào `/admin/templates`, xóa `[TEST-MANUAL] Mau chao thu nghiem 20261211`.<br>3. F5 kiểm tra lại danh sách. | - Xóa thành công.<br>- Số lượng mẫu hiển thị khớp đúng mốc Pre-flight Snapshot. | **ĐÃ DỌN SẠCH** | [ ] |

---

### PHẦN 6: CHIẾN DỊCH WIFI MARKETING (`MT-CAMP`)

> **CẢNH BÁO AN TOÀN ĐẶC BIỆT:** Vì `CAMPAIGN_HOTSPOT_ENABLED=true`, khi tạo/sửa chiến dịch có `active=true` hoặc `portalEnabled=true` hệ thống sẽ kích hoạt `campaignSaveSync()` xuống UniFi!  
> **BẮT BUỘC:** Khi tạo chiến dịch test trên hệ thống đang chạy, luôn đặt **`active = Tắt (false)`**, **`portalEnabled = Tắt (false)`**, và **khung thời gian ở tương lai xa** (ví dụ từ `2030-01-01` đến `2030-01-02`). **TUYỆT ĐỐI KHÔNG** bấm nút **Reset WiFi** trên bất kỳ chiến dịch nào!

| Mã TC | Ưu tiên | Tên kịch bản | Các bước thực hiện | Kết quả mong đợi | Dọn dẹp | Trạng thái |
|---|---|---|---|---|---|---|
| `MT-CAMP-01` | P0 | Kiểm tra validate Redirect URL độc hại (chống Open Redirect / XSS) | 1. Vào **Điều hành → Chiến dịch → Tạo mới** (`/admin/campaigns/new`).<br>2. Nhập tên `[TEST-MANUAL] Chien dich thu nghiem 20261211`, chọn Mẫu hiển thị test `<TEST_TPL_ID>`, chọn thời gian `2030-01-01` → `2030-01-02`, đặt **Tắt (`active=false`)** và **Tắt Portal (`portalEnabled=false`)**.<br>3. Thử nhập lần lượt các URL đích không hợp lệ: `javascript:alert(1)`, `data:text/html,test`, `https://user:pass@evil.example` và bấm Lưu. | - Hệ thống từ chối lưu với mã `400` ("Redirect URL không hợp lệ").<br>- Chỉ chấp nhận `http://` hoặc `https://` hợp lệ không chứa userinfo (`user:pass@`). | Chưa tạo bản ghi. | [ ] |
| `MT-CAMP-02` | P1 | Tạo mới Chiến dịch test ở chế độ an toàn (Tắt + tương lai xa) | 1. Tiếp tục form trên, nhập Redirect URL hợp lệ `https://nxbctqg.org.vn` (hoặc `https://stbook.vn`).<br>2. Kiểm tra chắc chắn **Trạng thái = Tắt**, **Portal = Tắt**, thời gian `2030-01-01` → `2030-01-02`.<br>3. Bấm **Tạo chiến dịch**. | - Lưu thành công (`201 Created`), xuất hiện trong danh sách `/admin/campaigns`.<br>- Kiểm tra nhanh WiFi thực tế: không ảnh hưởng tới bất kỳ chiến dịch hay SSID đang chạy nào. | Giữ cho `MT-CAMP-03` & `MT-CAMP-04`. | [ ] |
| `MT-CAMP-03` | P1 | Xem chi tiết, chỉnh sửa & kiểm tra chính sách điều hướng (`redirectPolicy`) | 1. Mở chi tiết chiến dịch test `/admin/campaigns/<TEST_CAMP_ID>`.<br>2. Sửa tên hoặc cập nhật Redirect URL / cấu hình danh sách đích điều hướng (giữ nguyên `active=false`, `portalEnabled=false`).<br>3. Bấm **Lưu thay đổi** và F5 kiểm tra lại.<br>4. Kiểm tra ô tìm kiếm trên `/admin/campaigns` với từ khóa `TEST-MANUAL`. | - Cập nhật thành công, F5 hiển thị đúng dữ liệu mới.<br>- Tìm kiếm lọc ra đúng chiến dịch test.<br>- Không ảnh hưởng các chiến dịch thật đang chạy. | Giữ nếu cần tham chiếu ở Phần 7, sau đó xóa ở `MT-CAMP-04`. | [ ] |
| `MT-CAMP-04` | P0 | Xóa sạch Chiến dịch test | 1. Tại `/admin/campaigns`, bấm xóa đúng `[TEST-MANUAL] Chien dich thu nghiem 20261211`.<br>2. F5 và kiểm tra danh sách chiến dịch. | - Xóa thành công.<br>- Các chiến dịch thật đang chạy giữ nguyên trạng thái và số lượng khớp mốc Pre-flight Snapshot. | **ĐÃ DỌN SẠCH** | [ ] |

---

### PHẦN 7: ĐIỂM DANH HỌP (`MT-ATT`)

> **CẢNH BÁO AN TOÀN:** Không tạo phiên họp test trùng khung giờ hiện tại (`ACTIVE`) trên SSID/AP đang có cuộc họp thật. Luôn tạo phiên test với khung thời gian ở **tương lai xa** (ví dụ `2030-06-01 08:00` → `2030-06-01 17:00`, trạng thái `SCHEDULED`), không làm gián đoạn WiFi phòng họp đang sử dụng.

| Mã TC | Ưu tiên | Tên kịch bản | Các bước thực hiện | Kết quả mong đợi | Dọn dẹp | Trạng thái |
|---|---|---|---|---|---|---|
| `MT-ATT-01` | P1 | Tạo mới phiên điểm danh họp (trạng thái `SCHEDULED` tương lai) | 1. Vào **Điều hành → Điểm danh họp → Tạo phiên mới** (`/admin/attendance/new`).<br>2. Nhập tên `[TEST-MANUAL] Hop thu nghiem 20261211`, địa điểm `"Phòng thử nghiệm"`, chọn Mẫu hiển thị `<TEST_TPL_ID>`.<br>3. Đặt thời gian bắt đầu `2030-06-01 08:00`, kết thúc `2030-06-01 17:00`.<br>4. Cấu hình các trường form điểm danh (Họ tên, Đơn vị, Mã nhân viên/Chức vụ), ngưỡng cảnh báo vắng mặt (VD: 15 phút) và bấm **Tạo phiên**. | - Tạo thành công, xuất hiện trên `/admin/attendance` với trạng thái `SCHEDULED` (Chờ diễn ra).<br>- Không tác động đến các phiên họp thật đang chạy hoặc lịch sử điểm danh cũ. | Giữ cho `MT-ATT-02` → `MT-ATT-04`. | [ ] |
| `MT-ATT-02` | P1 | Xem chi tiết phiên, kiểm tra kênh realtime (SSE) & chỉnh sửa phiên | 1. Mở trang chi tiết `/admin/attendance/<TEST_ATT_ID>`.<br>2. Mở DevTools → Network, kiểm tra kết nối `/api/attendance/sessions/<TEST_ATT_ID>/stream` (hoặc polling trạng thái).<br>3. Vào `/admin/attendance/<TEST_ATT_ID>/edit`, sửa mô tả hộp thoại điểm danh và lưu lại. | - Trang chi tiết hiển thị đủ thông tin phiên, bộ đếm (`Tổng đăng ký: 0`, `Có mặt: 0`, `Vắng tạm thời: 0`, `Cảnh báo vắng: 0`).<br>- Kênh stream kết nối bình thường không báo lỗi `500`.<br>- Lưu chỉnh sửa thành công. | Giữ cho `MT-ATT-03`. | [ ] |
| `MT-ATT-03` | P1 | Xuất danh sách điểm danh Excel | 1. Tại `/admin/attendance/<TEST_ATT_ID>`, bấm nút **Xuất Excel** (`/api/attendance/sessions/<TEST_ATT_ID>/export`).<br>2. Mở file `.xlsx` tải về bằng Excel/LibreOffice. | - Tải về file `.xlsx` hợp lệ (`200 OK`), mở không lỗi định dạng.<br>- Tiêu đề tiếng Việt hiển thị chuẩn font, đúng tên phiên `[TEST-MANUAL] Hop thu nghiem 20261211` và đúng các cột theo form schema. | Xóa file `.xlsx` tạm trên máy cá nhân sau khi kiểm tra. | [ ] |
| `MT-ATT-04` | P0 | Xóa sạch phiên điểm danh họp test | 1. Quay lại `/admin/attendance`, xóa đúng phiên `[TEST-MANUAL] Hop thu nghiem 20261211`.<br>2. F5 đối chiếu lại danh sách. | - Xóa thành công.<br>- Tổng số phiên họp khớp đúng mốc Pre-flight Snapshot; dữ liệu họp thật nguyên vẹn. | **ĐÃ DỌN SẠCH** | [ ] |

---

### PHẦN 8: CỔNG CHÀO WIFI PORTAL KHÁCH (`MT-PORTAL`)

> **Lưu ý an toàn:** Kiểm thử giao diện Portal bằng tham số `?templateId=<TEST_TPL_ID>` (trước khi xóa mẫu test ở `MT-TPL-05`) hoặc kiểm thử từ chối bảo mật không ghi DB. Không gửi yêu cầu cấp quyền thật cho MAC của người dùng đang online.

| Mã TC | Ưu tiên | Tên kịch bản | Các bước thực hiện | Kết quả mong đợi | Dọn dẹp | Trạng thái |
|---|---|---|---|---|---|---|
| `MT-PORTAL-01` | P1 | Hiển thị trang Portal theo Mẫu test trên Mobile & Desktop | 1. Mở cửa sổ Ẩn danh, truy cập `https://wifi.nxbctqg.net/portal?templateId=<TEST_TPL_ID>` (và thử tương tự với `/wifi?templateId=<TEST_TPL_ID>`).<br>2. Bật DevTools giả lập iPhone (`390×844`) và Desktop (`1440×900`).<br>3. Kiểm tra tải ảnh nền, font chữ, nút kết nối và bộ đếm ngược (nếu mẫu có cấu hình). | - Trang tải nhanh, hiển thị đúng giao diện của `<TEST_TPL_ID>`.<br>- Không có lỗi Console, không có tài nguyên ảnh/font trả `404` hoặc bị CSP chặn. | Read-only. | [ ] |
| `MT-PORTAL-02` | P0 | Chặn giả mạo nguồn kết nối Gateway SSID (Anti-Spoofing) | 1. Từ trình duyệt bên ngoài mạng Hotspot (hoặc curl từ máy không qua gateway), gọi:<br>`GET https://wifi.nxbctqg.net/api/portal?ssid=<TEN_SSID_GATEWAY>&mac=02:00:00:aa:bb:cc` (dùng 1 SSID Hotspot thật của hệ thống nhưng với MAC giả `02:00:00:aa:bb:cc`). | - Hệ thống không tin tưởng tham số URL khi không có nguồn xác thực đóng dấu (sealed gateway / UniFi live verify).<br>- Trả về `403 Forbidden` ("Không xác minh được nguồn kết nối WiFi..."), tuyệt đối không tự cấp quyền hay lộ danh sách cuộc họp. | Read-only. | [ ] |
| `MT-PORTAL-03` | P1 | Kiểm tra API Captive Portal RFC 8908 (`/api/captive`) | 1. Gọi `GET https://wifi.nxbctqg.net/api/captive` (trên trình duyệt hoặc curl). | - Trả về JSON hợp lệ theo chuẩn CAPPORT (`captive`, `user-portal-url`, ...), `Content-Type: application/captive+json` hoặc `application/json`, `Cache-Control: no-store`. | Read-only. | [ ] |

---

### PHẦN 9: BÁO CÁO & NGƯỜI DÙNG WIFI (`MT-REPORT`)

| Mã TC | Ưu tiên | Tên kịch bản | Các bước thực hiện | Kết quả mong đợi | Dọn dẹp | Trạng thái |
|---|---|---|---|---|---|---|
| `MT-REPORT-01` | P1 | Xem & lọc Báo cáo truy cập (`/admin/reports`) | 1. Vào **Điều hành → Báo cáo** (`/admin/reports`).<br>2. Thử thay đổi bộ lọc khoảng thời gian (Hôm nay, 7 ngày, 30 ngày) và bộ lọc chiến dịch/SSID.<br>3. Kiểm tra biểu đồ và bảng số liệu. | - `/api/reports` trả `200`, biểu đồ vẽ lại mượt mà theo bộ lọc, không lỗi JS Console.<br>- Số liệu nhất quán với trang Tổng quan. | Read-only. | [ ] |
| `MT-REPORT-02` | P1 | Xuất file Báo cáo (`/api/reports/export`) | 1. Trên `/admin/reports`, bấm nút **Xuất báo cáo**.<br>2. Mở file tải về để kiểm tra nội dung. | - Tải file thành công (`200 OK`), dữ liệu khớp với bộ lọc đang chọn, không lỗi font tiếng Việt và không chứa công thức Excel độc hại (CSV/Excel injection). | Xóa file tạm trên máy cá nhân. | [ ] |
| `MT-REPORT-03` | P1 | Xem & tìm kiếm danh sách Người dùng WiFi (`/admin/users`) | 1. Bằng `SUPERADMIN`, truy cập `/admin/users`.<br>2. Thử tìm kiếm theo MAC/IP/tên thiết bị và chuyển trang (phân trang). | - Hiển thị danh sách đầy đủ, tìm kiếm và phân trang hoạt động chính xác, không làm chậm trang. | Read-only. | [ ] |

---

### PHẦN 10: GIÁM SÁT HỆ THỐNG ZABBIX & SYSLOG (`MT-MON`)

| Mã TC | Ưu tiên | Tên kịch bản | Các bước thực hiện | Kết quả mong đợi | Dọn dẹp | Trạng thái |
|---|---|---|---|---|---|---|
| `MT-MON-01` | P1 | Kiểm tra trạng thái sức khỏe giám sát (`/admin/monitor`) | 1. Vào **Điều hành → Giám sát hệ thống** (`/admin/monitor`).<br>2. Kiểm tra tình trạng kết nối Zabbix Server, Syslog-ng, Postgres, Redis (`/api/monitor/health` và `/api/monitor/overview`). | - Hiển thị trạng thái khỏe mạnh (`healthy`/`ok`), không báo mất kết nối collector.<br>- Danh sách thiết bị/target đang giám sát tải đầy đủ. | Read-only. | [ ] |
| `MT-MON-02` | P1 | Kiểm tra biểu đồ Metric, Sự kiện & Nhật ký Syslog | 1. Chuyển đổi các khung thời gian (1h, 6h, 24h, 7d) để kiểm tra biểu đồ CPU/RAM/Traffic (`/api/monitor/metrics`).<br>2. Mở tab **Sự kiện/Cảnh báo** (`/api/monitor/events` & histogram) và **Nhật ký (Logs)** (`/api/monitor/logs`).<br>3. Thử lọc log theo mức độ/thiết bị/từ khóa. | - Biểu đồ hiển thị đầy đủ điểm dữ liệu mới nhất.<br>- Nhật ký Syslog hiển thị log thiết bị mạng có dấu thời gian đúng múi giờ Việt Nam (`UTC+7`).<br>- Bộ lọc hoạt động nhanh, không timeout. | Read-only (không xóa/ack cảnh báo vận hành thật nếu không có yêu cầu). | [ ] |

---

### PHẦN 11: QUẢN TRỊ MẠNG UNIFI, MIKROTIK & CÀI ĐẶT (`MT-NET`)

> **CẢNH BÁO AN TOÀN:** Toàn bộ các màn hình UniFi, MikroTik, Cài đặt hệ thống đều kiểm thử ở chế độ **CHỈ ĐỌC (READ-ONLY)**. Duy nhất mục `MT-NET-03` (Thiết bị miễn xác thực) được phép test Thêm → Xóa trên **1 MAC giả lập `02:00:00:aa:bb:cc`**.

| Mã TC | Ưu tiên | Tên kịch bản | Các bước thực hiện | Kết quả mong đợi | Dọn dẹp | Trạng thái |
|---|---|---|---|---|---|---|
| `MT-NET-01` | P1 | Kiểm tra đồng bộ dữ liệu UniFi (Read-only) | 1. Lần lượt mở các trang dưới nhóm **UniFi**:<br>- Tổng quan (`/admin/unifi`)<br>- Sơ đồ mạng (`/admin/unifi/topology`)<br>- Thiết bị (`/admin/unifi/devices`) — bấm xem chi tiết 1 AP<br>- Thiết bị khách (`/admin/unifi/clients`) — thử lọc/tìm kiếm<br>- SSID / WiFi (`/admin/unifi/ssids`)<br>- Mạng (`/admin/unifi/networks`)<br>- Tường lửa (`/admin/unifi/firewall`)<br>- Quản lý thiết bị (`/admin/unifi/manage`) — **CHỈ XEM, KHÔNG BẤM REBOOT/UPGRADE**<br>- Cấu hình UniFi (`/admin/unifi/settings`) — **CHỈ XEM, KHÔNG LƯU** | - Tất cả màn hình tải thành công (`200 OK`), hiển thị đúng AP, SSID, danh sách khách đang online và sơ đồ mạng.<br>- Sơ đồ mạng hiển thị kết nối & lưu lượng (traffic particles) mượt, không treo trình duyệt. | Read-only. | [ ] |
| `MT-NET-02` | P1 | Kiểm tra đồng bộ dữ liệu MikroTik (Read-only) | 1. Lần lượt mở các trang dưới nhóm **MikroTik**:<br>- Tổng quan (`/admin/mikrotik`)<br>- Sơ đồ mạng (`/admin/mikrotik/topology`)<br>- Thiết bị MikroTik (`/admin/mikrotik/inventory`)<br>- Cổng kết nối (`/admin/mikrotik/interfaces`)<br>- IP & DHCP (`/admin/mikrotik/ip`)<br>- Tường lửa (`/admin/mikrotik/firewall`)<br>- Hotspot (`/admin/mikrotik/hotspot`)<br>- Quản lý băng thông (`/admin/mikrotik/queues`)<br>- Quản lý router (`/admin/mikrotik/manage`) — **CHỈ XEM, KHÔNG BẤM REBOOT/SCRIPT** | - Dữ liệu router MikroTik (CPU, RAM, cổng SFP/Ether, DHCP leases, Hotspot active, Queues, Firewall rules) hiển thị chính xác.<br>- Không có lỗi timeout hoặc lỗi SSH/API trong Console. | Read-only. | [ ] |
| `MT-NET-03` | P1 | Thêm → Kiểm tra → Xóa Thiết bị miễn xác thực bằng MAC giả | 1. Vào **UniFi → Thiết bị miễn xác thực** (`/admin/unifi/exempt-devices`).<br>2. Bấm thêm mới thiết bị với:<br>- MAC: `02:00:00:aa:bb:cc`<br>- Ghi chú/Tên: `[TEST-MANUAL] Thiet bi thu nghiem`<br>3. F5 kiểm tra thiết bị xuất hiện đúng trong danh sách.<br>4. Thử nhập lại MAC sai định dạng (VD: `ZZ:ZZ:ZZ:11:22:33`) để kiểm tra validate.<br>5. Bấm **Xóa** đúng dòng `02:00:00:aa:bb:cc` và F5 kiểm tra lại. | - Thêm thành công MAC hợp lệ `02:00:00:aa:bb:cc`.<br>- Từ chối MAC sai định dạng (`400`).<br>- Xóa thành công `02:00:00:aa:bb:cc`; số lượng thiết bị miễn xác thực thật khớp đúng mốc Pre-flight Snapshot. | **ĐÃ DỌN SẠCH** | [ ] |
| `MT-NET-04` | P2 | Kiểm tra API nâng cao chế độ chỉ đọc (`/admin/unifi/raw`, `/admin/mikrotik/raw`) | 1. Vào `/admin/unifi/raw`, chạy 1 lệnh `GET` chỉ đọc (VD: `stat/health` hoặc `stat/sysinfo`).<br>2. Vào `/admin/mikrotik/raw`, chạy 1 lệnh chỉ đọc (VD: `/system/resource/print` hoặc `/system/identity/print`).<br>*(Tuyệt đối không chạy lệnh thay đổi cấu hình.)* | - Trả về JSON kết quả hợp lệ, không làm lộ mật khẩu kết nối trong phản hồi. | Read-only. | [ ] |
| `MT-NET-05` | P1 | Kiểm tra Kết nối mạng (`/admin/settings/connections`) & Cài đặt hệ thống (`/admin/settings`) | 1. Vào `/admin/settings/connections`, bấm nút **Kiểm tra kết nối (Test)** trên kết nối UniFi và MikroTik hiện có (**KHÔNG sửa/xóa**).<br>2. Vào `/admin/settings`, kiểm tra các trường mật khẩu/secret đã được che (masked), bấm nút kiểm tra kết nối nếu có (**KHÔNG bấm Lưu đè**). | - Test kết nối UniFi & MikroTik báo **Thành công**.<br>- Mật khẩu/API token trong form cài đặt không hiển thị dạng văn bản thuần (plaintext). | Read-only. | [ ] |

---

### PHẦN 12: KIỂM THỬ AN NINH & HARDENING (ĐỐI CHIẾU TIÊU CHUẨN A05) (`MT-SEC`)

| Mã TC | Ưu tiên | Tên kịch bản | Các bước thực hiện | Kết quả mong đợi | Dọn dẹp | Trạng thái |
|---|---|---|---|---|---|---|
| `MT-SEC-01` | P0 | Kiểm tra HTTP Security Headers trên `/admin` và `/portal` | 1. Mở DevTools → Network (hoặc chạy `curl -I https://wifi.nxbctqg.net/admin` và `curl -I https://wifi.nxbctqg.net/portal`).<br>2. Kiểm tra danh sách Response Headers. | Phải có đủ các header:<br>- `Strict-Transport-Security: max-age=31536000; includeSubDomains; preload`<br>- `X-Frame-Options: DENY`<br>- `X-Content-Type-Options: nosniff`<br>- `Referrer-Policy: strict-origin-when-cross-origin`<br>- `Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=()`<br>- `Content-Security-Policy` chứa `frame-ancestors 'none'; object-src 'none'` (`/admin` có `form-action 'self'`; `/portal` cho phép form redirect).<br>- **KHÔNG có** header `X-Powered-By`. | Read-only. | [ ] |
| `MT-SEC-02` | P0 | Kiểm tra chặn truy cập API quản trị khi chưa đăng nhập | 1. Từ cửa sổ Ẩn danh (chưa đăng nhập) hoặc `curl`, gọi lần lượt:<br>- `GET /api/dashboard`<br>- `GET /api/campaigns`<br>- `GET /api/templates`<br>- `GET /api/reports`<br>- `GET /api/admin/accounts`<br>- `GET /api/settings`<br>- `GET /api/unifi/overview`<br>- `GET /api/mikrotik/overview`<br>- `GET /api/monitor/overview` | - Toàn bộ đều trả về **`401 Unauthorized`**, không rò rỉ dữ liệu hay stack trace. | Read-only. | [ ] |
| `MT-SEC-03` | P0 | Kiểm tra chặn lỗ hổng SSRF qua `/_next/image` | 1. Thử truy cập URL:<br>`https://wifi.nxbctqg.net/_next/image?url=https://example.com/test.png&w=256&q=75`<br>và `https://wifi.nxbctqg.net/_next/image?url=http://127.0.0.1:3001/api/dashboard&w=256&q=75`. | - Bị từ chối (`400 Bad Request` — `remotePatterns: []` trong `next.config.js`), không tải URL ngoài hoặc nội bộ. | Read-only. | [ ] |
| `MT-SEC-04` | P0 | Kiểm tra không rò rỉ file nhạy cảm qua Web | 1. Thử truy cập:<br>- `https://wifi.nxbctqg.net/.env`<br>- `https://wifi.nxbctqg.net/.git/config`<br>- `https://wifi.nxbctqg.net/package.json`<br>- `https://wifi.nxbctqg.net/docker-compose.yml` | - Tất cả đều trả về `404 Not Found` (hoặc `403` từ WAF SafeLine), không tải được bất kỳ file cấu hình nào. | Read-only. | [ ] |
| `MT-SEC-05` | P0 | Kiểm tra SafeLine WAF hoạt động trước ứng dụng | 1. Thử gửi 1 chuỗi thăm dò SQLi/XSS nhẹ vô hại vào tham số URL không ảnh hưởng dữ liệu:<br>`https://wifi.nxbctqg.net/portal?test=<script>alert(1)</script>` hoặc `?id=1'%20OR%201=1--` *(chỉ thực hiện 1–2 lần, tránh kích hoạt chặn IP dài hạn của WAF lên chính máy tester!)*. | - SafeLine WAF chặn request với trang cảnh báo/mã `403` (hoặc ứng dụng xử lý an toàn không phản chiếu XSS), đồng thời ghi nhận log sự kiện trên giao diện quản trị SafeLine. | Nếu IP bị WAF tạm chặn ngắn, chờ hết thời gian chặn hoặc bỏ chặn trên SafeLine MGT. | [ ] |
| `MT-SEC-06` | P1 | Kiểm tra ghi nhận Nhật ký kiểm toán (Audit Log) | 1. Sau khi hoàn tất các bài test tạo/sửa/xóa tài khoản test, MFA test, kiểm tra dữ liệu bảng `AuditLog` (hoặc mục nhật ký tương ứng). | - Mọi thao tác quan trọng (`account.create`, `account.update`, `account.delete`, `auth.mfa.enable`, `auth.mfa.disable`) đều có bản ghi kèm `actorName`, `status`, thời gian chính xác. | Read-only. | [ ] |

---

## 4. CHECKLIST DỌN DẸP BẮT BUỘC SAU KHI KIỂM THỬ (POST-TEST CLEANUP)

> **Lưu ý thứ tự xóa:** Xóa theo đúng thứ tự dưới đây để tránh ràng buộc khóa ngoại (Foreign Key):  
> **Phiên điểm danh test → Chiến dịch test → Mẫu hiển thị test → File Media test → Thiết bị miễn xác thực test → Tài khoản quản trị test.**

| STT | Hạng mục cần xóa | Đường dẫn kiểm tra | Xác nhận đã xóa sạch | Đối chiếu bằng mốc Pre-flight Snapshot |
|---:|---|---|:---:|:---:|
| 1 | Phiên điểm danh `[TEST-MANUAL] Hop thu nghiem 20261211` | `/admin/attendance` | [ ] | [ ] |
| 2 | Chiến dịch `[TEST-MANUAL] Chien dich thu nghiem 20261211` | `/admin/campaigns` | [ ] | [ ] |
| 3 | Mẫu hiển thị `[TEST-MANUAL] Mau chao thu nghiem 20261211` | `/admin/templates` | [ ] | [ ] |
| 4 | File Media `test-manual-banner.png`, `test-manual-video.mp4` | `/admin/media` | [ ] | [ ] |
| 5 | Thiết bị miễn xác thực MAC `02:00:00:aa:bb:cc` | `/admin/unifi/exempt-devices` | [ ] | [ ] |
| 6 | Các tài khoản `test_manual_editor`, `test_manual_operator`, `test_manual_view` | `/admin/settings/accounts` | [ ] | [ ] |
| 7 | Mã OTP tài khoản test trên ứng dụng Authenticator & file xuất tạm trên máy cá nhân | Điện thoại / Máy tính tester | [ ] | — |
| 8 | Xác nhận toàn bộ dịch vụ thật vẫn bình thường (Trang chủ Portal, WiFi khách, UniFi, MikroTik, Giám sát) | `/admin`, `/admin/monitor`, thử kết nối WiFi thực tế bằng điện thoại | [ ] | — |

---

## 5. BẢNG TỔNG HỢP KẾT QUẢ KIỂM THỬ

**Người thực hiện kiểm thử:** ____________________________  
**Thời gian bắt đầu:** ____:____ ngày ___/___/2026 — **Kết thúc:** ____:____ ngày ___/___/2026  

| Phân hệ | Tổng số TC | Pass | Fail | Blocked / N/A | Ghi chú |
|---|---:|---:|---:|---:|---|
| 1. Xác thực, Phiên, Rate Limit & MFA (`MT-AUTH`) | 8 | | | | |
| 2. Quản lý tài khoản & RBAC (`MT-RBAC`) | 7 | | | | |
| 3. Tổng quan & Responsive (`MT-DASH`) | 2 | | | | |
| 4. Thư viện Media & Upload (`MT-MEDIA`) | 5 | | | | |
| 5. Mẫu hiển thị & CMS Builder (`MT-TPL`) | 5 | | | | |
| 6. Chiến dịch WiFi Marketing (`MT-CAMP`) | 4 | | | | |
| 7. Điểm danh họp (`MT-ATT`) | 4 | | | | |
| 8. Cổng chào Portal (`MT-PORTAL`) | 3 | | | | |
| 9. Báo cáo & Người dùng WiFi (`MT-REPORT`) | 3 | | | | |
| 10. Giám sát Zabbix & Syslog (`MT-MON`) | 2 | | | | |
| 11. UniFi, MikroTik & Kết nối (`MT-NET`) | 5 | | | | |
| 12. An ninh & Hardening (`MT-SEC`) | 6 | | | | |
| **TỔNG CỘNG** | **54** | | | | |

### Danh sách lỗi phát hiện (nếu có)
| STT | Mã TC | Mức độ (P0/P1/P2) | Mô tả lỗi & Bước tái hiện | Ảnh chụp / Log đính kèm | Trạng thái khắc phục |
|---:|---|---|---|---|---|
| 1 | | | | | |
| 2 | | | | | |
| 3 | | | | | |

**Xác nhận đã dọn sạch 100% dữ liệu kiểm thử và không ảnh hưởng hệ thống đang chạy:**  
- [ ] Đã đối chiếu toàn bộ số liệu bằng đúng Pre-flight Snapshot.  
- **Chữ ký người kiểm thử:** ______________________  **Người phê duyệt:** ______________________

