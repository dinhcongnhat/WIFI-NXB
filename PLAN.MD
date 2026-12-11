# Kế Hoạch Khắc Phục Bảo Mật Hệ Thống (Security Remediation Plan) — WiFiMarketing

> [!IMPORTANT]
> **Mục tiêu:** Đưa hệ thống **WiFiMarketing** đạt chuẩn an toàn trước khi đưa vào vận hành chính thức (**Go-Live**), xử lý dứt điểm **107 lỗ hổng** (`8 High`, `41 Medium`, `58 Low`), **3 Primitives**, **3 cảnh báo thư viện OSV**, và **21 hạng mục xác minh hạ tầng**.
>
> **Báo cáo nguồn:** [BaoCao_Security_Audit_WiFiMarketing.html](file:///home/nxb/wifimarketing/.tmp/security-audit-2026-12-11/BaoCao_Security_Audit_WiFiMarketing.html) · [BaoCao_Security_Audit_WiFiMarketing.xlsx](file:///home/nxb/wifimarketing/.tmp/security-audit-2026-12-11/BaoCao_Security_Audit_WiFiMarketing.xlsx) · [FINAL-REPORT.md](file:///home/nxb/security-audit-skill/wifimarketing/run-1/FINAL-REPORT.md)

---

## Lộ Trình Thực Thi & Cổng Go-Live

```mermaid
flowchart LR
  P0["Phase 0: Khẩn cấp Secrets & Hạ tầng<br/>(Ngày 1)"] --> P1["Phase 1: Vá 8 Lỗi HIGH & Lõi Auth/RBAC<br/>(Ngày 1–2)"]
  P1 --> P2["Phase 2: Vá Luồng Portal, UniFi, MikroTik & SSH<br/>(Ngày 3–5)"]
  P2 --> GATE{"Cổng duyệt Go-Live<br/>(0 High, 0 Critical,<br/>Pass Regression Tests)"}
  GATE --> P3["Phase 3: Vá Medium/Low, Monitoring, OSV & Hardening<br/>(Sau Go-Live / Sprint kế)"]
```

**Nguyên tắc tối ưu công sức:** Các lỗ hổng được gom theo **nguyên nhân gốc (root cause)** thay vì sửa rời rạc từng dòng — ví dụ sửa 1 điểm tại [api-access.ts](file:///home/nxb/wifimarketing/src/lib/api-access.ts) và thêm `tokenVersion` cho Admin sẽ đóng cùng lúc **7 lỗ hổng HIGH/MEDIUM**.

---

## Phase 0 — Khẩn Cấp: Secrets, Mật Khẩu Mặc Định & Biên Proxy (Bắt buộc làm đầu tiên)

> [!CAUTION]
> Các lỗi ở Phase 0 liên quan trực tiếp đến **lộ khóa bí mật production** và **tài khoản quản trị mặc định**. Cần xử lý và **rotate toàn bộ secret thực tế** trước khi mở dịch vụ ra mạng sản xuất.

| Mã lỗi | Mức độ | Tệp ảnh hưởng | Nguyên nhân & Cách sửa cụ thể |
| :--- | :---: | :--- | :--- |
| `F-6571cf57ee` | **HIGH** | [.env.bak-before-vlan11](file:///home/nxb/wifimarketing/.env.bak-before-vlan11#L14), [.gitignore](file:///home/nxb/wifimarketing/.gitignore#L16-L23) | 1. Xóa file `.env.bak-before-vlan11` khỏi working tree và xóa khỏi lịch sử Git (`git filter-repo` nếu repo có nhiều người truy cập).<br>2. Sửa `.gitignore` dùng `.env*` và chỉ allowlist `!.env.example`.<br>3. **Rotate toàn bộ secret** đã từng xuất hiện trong file này (`JWT_SECRET`, `NETWORK_CREDENTIALS_KEY`, `POSTGRES_PASSWORD`, `MINIO_*`, `UNIFI_*`, `CAPPORT_PROXY_TOKEN`, Zabbix token). |
| `F-eb47b8c21d` | **HIGH** | [seed.ts](file:///home/nxb/wifimarketing/prisma/seed.ts#L7) | Bỏ hardcode `'admin123'`. Bắt buộc đọc mật khẩu khởi tạo từ biến môi trường (tối thiểu 12 ký tự, băm `bcrypt` cost 12), từ chối chạy với giá trị mặc định khi `NODE_ENV === 'production'`, và không tạo `admin` nếu đã có bất kỳ `SUPERADMIN` nào. Đồng thời kiểm tra & đổi mật khẩu tài khoản `admin` trên DB production ngay. |
| `F-99d1f21680` | **MEDIUM** | [minio.ts](file:///home/nxb/wifimarketing/src/lib/minio.ts#L22) | Xóa fallback `'minioadmin'` / `'minioadmin'`; throw lỗi fail-closed khi thiếu `MINIO_ACCESS_KEY` hoặc `MINIO_SECRET_KEY`. |
| `F-35113ccfe8`, `F-293e94e45a` | **LOW** | [docker-compose.yml](file:///home/nxb/wifimarketing/docker-compose.yml#L97-L103) | Xóa default fallback password cho PostgreSQL/MinIO (`${VAR:?required}`); bật `requirepass` cho Redis và không expose Redis không mật khẩu ra host loopback nếu không cần thiết. |
| `F-8cb6807a89`, `F-2a3c7fc463` | **MEDIUM / LOW** | [Caddyfile.wifi-domain](file:///home/nxb/wifimarketing/deploy/Caddyfile.wifi-domain#L80-L81) | Sửa thứ tự matcher trên `:8446` để `@notWaf` luôn được đánh giá trước `/api/captive` (hoặc dùng `route { ... }`), đồng thời yêu cầu secret header giữa WAF và Caddy thay vì chỉ tin cậy theo IP loopback. |
| `F-01ded7e457` | **MEDIUM** | [middleware.ts](file:///home/nxb/wifimarketing/src/middleware.ts#L5) | Không tin cậy `X-Forwarded-Host` chưa kiểm chứng để sinh redirect `308` có thể bị cache; đối chiếu host theo allowlist domain cấu hình (`APP_PUBLIC_ORIGIN`). |
| `F-b8ff81d51f` | **MEDIUM** | [next.config.js](file:///home/nxb/wifimarketing/next.config.js#L5) | Loại bỏ wildcard `images.remotePatterns` (`**`) để chặn SSRF & DoS qua `/_next/image`; chỉ cho phép đúng hostname MinIO/nội bộ hoặc tắt Image Optimization remote nếu không dùng. |
| `F-bd6b5f8d7b` | **LOW** | [portal-fleet-incident-2026-11-09-verification.json](file:///home/nxb/wifimarketing/outputs/portal-fleet-incident-2026-11-09-verification.json#L101) | Gỡ hoặc ẩn danh toàn bộ dữ liệu MAC/IP/inventory thực tế khỏi thư mục `outputs/` đang được track trong Git. |

---

## Phase 1 — Vá Toàn Bộ 6 Lỗi HIGH Còn Lại & Lõi Xác Thực / Phân Quyền (Auth + RBAC + Media)

### Nhóm 1A — Đóng lỗ hổng leo thang quyền Superadmin qua sai lệch `Content-Type`
*Giải quyết cùng lúc **3 lỗ hổng**: `F-ab0fc1d6fb` (**HIGH**), `F-8b693453bb` (**HIGH**), `F-405d350a2d` (**MEDIUM**).*
- **[api-access.ts](file:///home/nxb/wifimarketing/src/lib/api-access.ts#L47):**
  - Với mọi request có body (POST/PUT/PATCH/DELETE) đi qua `withPermission`, **từ chối (`415 Unsupported Media Type`)** nếu route đọc JSON nhưng `Content-Type` không phải `application/json` (trừ danh sách route upload `multipart/form-data` tường minh).
  - Không bao giờ bỏ qua `requiresAdminAction` chỉ vì `Content-Type` không khớp regex.
- **[announcements/route.ts](file:///home/nxb/wifimarketing/src/app/api/announcements/route.ts#L78):** Kiểm tra tường minh `identity.role === 'SUPERADMIN'` ngay trước nhánh `action === 'reset-wifi'` (ném `AccessError(403)` nếu không đạt).
- **[mikrotik/system/route.ts](file:///home/nxb/wifimarketing/src/app/api/mikrotik/system/route.ts#L63):** Kiểm tra tường minh `identity.role === 'SUPERADMIN'` ngay trong handler trước khi cho phép `reboot` / thao tác hệ thống.

### Nhóm 1B — Cơ chế thu hồi phiên Admin tập trung & kiểm soát vòng đời SSE
*Giải quyết cùng lúc **5 lỗ hổng**: `F-3161ebe03d` (**HIGH**), `F-4084fad9e6` (**MEDIUM**), `F-da52722e76` (**MEDIUM**), `F-65aec57403` (**MEDIUM**), `F-3003b9a0a0` (**MEDIUM**).*
- **Schema & JWT (`prisma/schema.prisma`, `src/lib/auth.ts`, `src/lib/api-access.ts`):**
  - Thêm cột `tokenVersion Int @default(1)` (hoặc `sessionRevokedBefore DateTime?`) trên bảng `AdminUser` và nhúng `tv` + `jti` vào JWT payload.
  - Khi **đổi mật khẩu**, **reset mật khẩu** ([accounts/route.ts](file:///home/nxb/wifimarketing/src/app/api/admin/accounts/route.ts#L22)), **vô hiệu hóa tài khoản**, **đổi quyền/role**, hoặc **đổi MFA**: tăng `tokenVersion` ngay lập tức.
  - Khi **đăng xuất** ([logout/route.ts](file:///home/nxb/wifimarketing/src/app/api/auth/logout/route.ts#L5)): lưu `jti` vào Redis denylist tới hết hạn `exp` (TTL = `exp - now`) và kiểm tra trong `getIdentity()` + bổ sung kiểm tra Origin/CSRF (`F-b8e1f36e1a`).
- **Luồng SSE điểm danh ([stream/route.ts](file:///home/nxb/wifimarketing/src/app/api/attendance/sessions/[id]/stream/route.ts#L20-L29)):**
  - Tái xác thực `getIdentity()` + `hasPermission()` + kiểm tra `exp`/`tokenVersion` định kỳ (mỗi 30s hoặc trước mỗi lần push) và đóng stream ngay nếu bị thu hồi.
  - Giới hạn thời gian sống tối đa của 1 kết nối SSE (ví dụ 15–30 phút) để client tự reconnect qua `withPermission`.
  - Dùng **shared Redis subscriber multiplexer** (1 kết nối Redis pub/sub dùng chung theo `sessionId`) + giới hạn số kết nối SSE đồng thời tối đa cho mỗi admin (`F-3003b9a0a0`).
- **Tăng cường chống brute-force & enumeration đăng nhập:** Sửa race condition lockout sang thao tác nguyên tử Redis `INCR`/`EXPIRE` (`F-f2f8b3ab73`), luôn chạy dummy `bcrypt.compare` khi user không tồn tại (`F-2fd7def6f8`), và không dùng chung bucket `'unsealed'` toàn cục gây DoS đăng nhập (`F-7e20a7125a`).

### Nhóm 1C — Chặn vượt kiểm tra Portal & Điểm danh khi thiếu `unifiSite`
*Giải quyết **3 lỗ hổng**: `F-c1aba02a01` (**HIGH**), `F-40192630e0` (**LOW**), `F-9bb80094f9` (**LOW**).*
- **[portal/route.ts](file:///home/nxb/wifimarketing/src/app/api/portal/route.ts#L41-L63):**
  - **Không bao giờ** bỏ qua source binding, xác minh AP/VLAN hoặc cấp signed attendance session khi thiếu `unifiSite`. Nếu thiếu `unifiSite` trên chiến dịch UniFi thì fail-closed (hoặc chỉ cho phép đường dẫn MikroTik đã xác thực hợp lệ).
  - Đảo thứ tự kiểm tra: luôn chạy kiểm tra `campaign-mismatch`, `ambiguity`, `AP-scope exclusion` **trước** khi gọi auto-authorization hoặc resume session (`F-40192630e0`).
  - Không cho phép `GET /api/portal?templateId=...` trả về bản nháp (`draft`) chưa xuất bản cho người dùng chưa đăng nhập (`F-9bb80094f9`, `F-770f449ed0`).

### Nhóm 1D — Khóa cứng SSH tới AP & Chống khuếch đại từ request chưa xác thực
*Giải quyết **6 lỗ hổng**: `F-1012ab4245` (**HIGH**), `F-2dea625176` (**MEDIUM**), `F-240c3ef156` (**MEDIUM**), `F-b45d1d24bf` (**MEDIUM**), `F-fcc4380813` (**MEDIUM**), `F-89ffae84cb` (**MEDIUM**), `F-9b9b8cf364` (**MEDIUM**).*
- **[ap-ssh.ts](file:///home/nxb/wifimarketing/src/lib/network/ap-ssh.ts#L72) & [unifi-portal-association.ts](file:///home/nxb/wifimarketing/src/lib/network/unifi-portal-association.ts#L58):**
  - Bật bắt buộc `requirePinned: true` mặc định cho mọi cuộc gọi SSH tới AP từ luồng runtime/portal; tách riêng luồng admin chủ động pin host key khi onboard AP mới. Không bao giờ gửi credential quản trị AP trước khi khớp host key đã ghim.
  - Truyền đầy đủ `stationMac` trên direct AP association path để không bỏ qua kiểm tra `hostapd_cli` (`F-3c6b3b40c5`).
- **[unifi-callback-context.ts](file:///home/nxb/wifimarketing/src/lib/network/unifi-callback-context.ts#L18) & [/guest/s/[site]/route.ts](file:///home/nxb/wifimarketing/src/app/guest/s/[site]/route.ts#L7-L16):**
  - Bổ sung rate limiting chặt theo IP nguồn và MAC + cache/singleflight kết quả `resolveCallbackSsid` (TTL ngắn) để request chưa xác thực không thể trigger SSH bão vào AP.
  - Yêu cầu kiểm tra nguồn hợp lệ (source binding / sealed IP thuộc subnet guest) trước khi truy vấn controller/AP, tránh biến endpoint thành oracle dò client/SSID.
- **[ap-work-scheduler.ts](file:///home/nxb/wifimarketing/src/lib/network/ap-work-scheduler.ts#L24):** Thêm ưu tiên hàng đợi ghi (**write-pending barrier**) sao cho lệnh thu hồi quyền (`revoke`/`kick`) luôn được ưu tiên trước các lệnh đọc từ portal.

### Nhóm 1E — Chặn SSRF & đọc tệp cục bộ trong FFprobe/FFmpeg Video Normalization
*Giải quyết `F-10ef9807f5` (**HIGH**, cần kiểm chứng nhanh trên môi trường chạy thực tế) và `F-fd54dbe6ac` (**LOW**), `F-e189dcc852` (**LOW**).*
- **[media-normalization.ts](file:///home/nxb/wifimarketing/src/lib/media-normalization.ts#L23):**
  - Cố định cờ an toàn cho cả `ffprobe` và `ffmpeg`: `-protocol_whitelist file,pipe` (chỉ đọc tệp cục bộ đã lưu tạm, tuyệt đối không cho `http,https,tcp,crypto,concat,hls`), `-f <demuxer>` dựa trên magic bytes (từ chối HLS/M3U8/playlist/concat).
  - Kiểm tra `path.resolve` nằm chặt trong thư mục scratch tạm trước khi truyền đối số và luôn chèn `--` trước đường dẫn input.
- **[media-validation.ts](file:///home/nxb/wifimarketing/src/lib/media-validation.ts#L17) & [upload/route.ts](file:///home/nxb/wifimarketing/src/app/api/upload/route.ts#L114):**
  - Decode UTF-8/UTF-16 BOM và loại bỏ khoảng trắng đầu file khi quét SVG (hoặc chặn hẳn SVG upload nếu không thực sự cần).
  - Đếm byte thực tế khi đọc stream upload (chặn bypass `Content-Length` bằng chunked transfer encoding) để tránh tràn RAM.

---

## Phase 2 — Vá Nhóm Lỗi MEDIUM Cốt Lõi: Phân Quyền Chức Năng, Vòng Đời Phiên WiFi & Điểm Danh (Trước Go-Live)

### Nhóm 2A — Bịt các lỗ hổng phân quyền chéo giữa các module Admin (RBAC)
- **[templates/[id]/route.ts](file:///home/nxb/wifimarketing/src/app/api/templates/[id]/route.ts#L109) (`F-1c4cb18128`):** Chặn xóa template nếu đang được tham chiếu bởi bất kỳ Campaign nào (tránh xóa dây chuyền Campaign và Access Logs).
- **[unifi/ssids/route.ts](file:///home/nxb/wifimarketing/src/app/api/unifi/ssids/route.ts#L95) (`F-175960cbe1`, `F-cce3f8cb81`):** Yêu cầu quyền `campaigns:edit` khi tạo/gắn Campaign captive portal, và bảo vệ nhất quán SSID portal/gateway trên cả nhánh `update`/`delete`.
- **[resource-api.ts](file:///home/nxb/wifimarketing/src/lib/network/resource-api.ts#L45) (`F-5a8099def0`):** Yêu cầu `SUPERADMIN` trên `GET` cho tài nguyên nhạy cảm `/file` của MikroTik.
- **[client-context.ts](file:///home/nxb/wifimarketing/src/lib/network/client-context.ts#L66) (`F-773d39dc48`):** Bổ sung kiểm tra quyền feature Attendance và MikroTik trước khi trả dữ liệu ngữ cảnh thiết bị.
- **[permissions.ts](file:///home/nxb/wifimarketing/src/lib/permissions.ts#L62) (`F-2d9d7705d0`):** Tách quyền `media:delete` riêng khỏi quyền upload/chỉnh sửa template/campaign.
- **[rollback-admin-feature-rbac.sql](file:///deploy/rbac/rollback-admin-feature-rbac.sql) (`F-66feb84803`):** Sửa script rollback không nâng quyền `EDITOR` thành `OPERATOR` toàn cục và không đặt default cột role là `ADMIN`.
- **[unifi/firewall/page.tsx](file:///home/nxb/wifimarketing/src/app/admin/unifi/firewall/page.tsx#L108) (`F-5eaba0fe96`):** Truyền tường minh `action` (`drop`/`reject`/`accept`) khi tạo firewall rule UniFi, không để fail-open mặc định.

### Nhóm 2B — Khóa chặt vòng đời phiên WiFi, Reset WiFi & Điểm danh phòng họp
- **[portal-source.ts](file:///home/nxb/wifimarketing/src/lib/network/portal-source.ts#L31) (`F-435fe15a09`):** Đổi mặc định `PORTAL_SOURCE_BINDING_ENABLED` sang **fail-closed (`true`)** khi biến môi trường chưa đặt ở production.
- **[login/route.ts](file:///home/nxb/wifimarketing/src/app/api/login/route.ts#L91) (`F-5f8f6bc864`):** Gỡ hoặc yêu cầu token ký hợp lệ + xác thực nguồn trên đường dẫn legacy portal để chặn ghi đè `WifiUser` và làm bẩn log chiến dịch.
- **[hotspot-gateway-sessions.ts](file:///home/nxb/wifimarketing/src/lib/network/hotspot-gateway-sessions.ts#L60-L185) (`F-33e5914469`, `F-898e0141fa`, `F-37bb504951`, `F-f83ad40964`):**
  - Ghi nhận và kiểm tra bền vững `campaignResetKey`/`resetEpoch` trên phiên MikroTik gateway.
  - Trong `runGatewaySessionTick`: thu hồi phiên ngay khi campaign bị tắt, xóa hoặc rút ngắn thời lượng (không tự gia hạn).
  - Trong `resumeGatewaySession`: kiểm tra đầy đủ điều kiện đăng ký họp, guest admission và room WiFi; không cho `exempt-device` vượt qua bắt buộc điểm danh phòng họp hoặc lệnh Admin Reset WiFi.
- **[portal-recovery.ts](file:///home/nxb/wifimarketing/src/lib/network/portal-recovery.ts#L18) & [portal-grant-worker.ts](file:///home/nxb/wifimarketing/src/lib/network/portal-grant-worker.ts#L59) (`F-841a667ac2`, `F-cfac79ae82`, `F-a0e47fc235`):**
  - Tái kiểm tra policy, `attendance_gate`, thời hạn và DHCP source binding trước khi cấp quyền lại; thêm giới hạn số lần retry cho `DHCP_* 403`.
- **Điểm danh & Roaming phòng họp (`F-8952fbf06e`, `F-81f646ccdb`, `F-8339141fbf`, `F-0ddc88d133`, `F-9430d39a73`, `F-59005b735f`, `F-9b69a82cb1`, `F-6aa634d269`):**
  - Rà soát thống nhất 1 hàm trung tâm `revokeMeetingDeviceAccess(mac)` thực hiện đầy đủ: xóa UniFi native grant (mọi grant đang hoạt động), xóa `guest_authorized_mac` ipset trên **tất cả AP mục tiêu** (không chỉ hằng số `MEETING_ROOM_APS`), dọn khi kết thúc từng cuộc họp liền kề, và bắt buộc kiểm tra `targetApMacs` + trạng thái đăng ký trong cả `campaign-session-prewarm.ts` lẫn `campaign-session-roaming.ts`.
- **[campaign-hotspot-policy.ts](file:///home/nxb/wifimarketing/src/lib/network/campaign-hotspot-policy.ts#L100) (`F-7a487c27f8`):** Khi kết thúc campaign đã adopt một guest WLAN có sẵn, bảo toàn trạng thái guest isolation gốc thay vì tắt isolation.

### Nhóm 2C — Chặn XSS, SSE Injection, DNS Rebinding & Đệ quy vô hạn
- **[login.html](file:///home/nxb/wifimarketing/login.html#L16) (`F-e86f8b256e`):** Escape/serialize an toàn biến MikroTik Hotspot trước khi đưa vào inline `<script>` (hoặc đọc từ `data-*` attribute bằng DOM API, không nội suy trực tiếp trong JS).
- **[useAttendanceStream.ts](file:///home/nxb/wifimarketing/src/components/attendance/useAttendanceStream.ts#L22) (`F-84584c204a`):** Parse JSON cấu trúc của event SSE thay vì dùng `.includes()` chuỗi con (tránh việc khách WiFi nhập tên chứa chuỗi lỗi làm khóa màn hình admin).
- **[portal-walled-garden-destination-sync.ts](file:///home/nxb/wifimarketing/src/lib/network/portal-walled-garden-destination-sync.ts#L21) (`F-a1a91ee121`):** Ghim IP đã resolve sau khi kiểm tra dải IP cấm (private/loopback/link-local) và fail-closed khi tái kiểm tra lỗi để chặn DNS rebinding.
- **[unifi.ts](file:///home/nxb/wifimarketing/src/lib/unifi.ts#L493) (`F-53ff91b0fc`, `F-4c363005b3`, Primitive `F-8dea80c8fb`):** Giới hạn tối đa 1 lần retry sau HTTP 401 (chặn đệ quy vô hạn), đưa hash password + `tlsVerify` vào session cache key, và không auto-relogin trong `logout(true)`.
- **[template-publishing.ts](file:///home/nxb/wifimarketing/src/lib/template-publishing.ts#L15) (`F-c388efc1df`):** Thêm giới hạn độ sâu đệ quy (`maxDepth = 16`) và tập `WeakSet` chống vòng lặp trong `normalizeStoredMedia`.

### Nhóm 2D — Chống treo hệ thống Monitoring & Rò rỉ log
- **[syslog-ng.conf](file:///home/nxb/wifimarketing/monitoring/syslog-ng.conf#L6-L14) & [secrets.ts](file:///home/nxb/wifimarketing/src/lib/network/secrets.ts#L20) (`F-251c5ac66c`, `F-77a580c1c2`, `F-91ac4c1540`):** Bổ sung danh sách khóa cần che (`x_iapp_key`, token, password), thay regex ẩn credential sang biểu thức tuyến tính không ReDoS, thêm giới hạn kết nối TCP và giới hạn kích thước trong [logrotate.conf](file:///home/nxb/wifimarketing/monitoring/logrotate.conf#L4) (`F-4861e48ab3`).
- **[logs.ts](file:///home/nxb/wifimarketing/src/lib/monitor/logs.ts#L11-L33) & [syslog.ts](file:///home/nxb/wifimarketing/src/lib/monitor/syslog.ts#L33-L37) (`F-41573f0da9`, `F-9b4ace719c`, `F-61c69d0ffb`, `F-b87ce0e661`, `F-0d0fa9a045`):**
  - Bắt lỗi và đẩy poison-pill log sang dead-letter/skip kèm tăng checkpoint (không để 1 dòng log hỏng làm treo vĩnh viễn hàng đợi).
  - Cắt ngắn chuỗi log **trước** khi chạy `redactLog()` và thay regex sang tuyến tính; kiểm tra/chuẩn hóa timestamp, severity, lọc control bytes, và thêm hạn mức theo sender.

---

## Phase 3 — Vá Các Lỗi LOW, 3 Primitives & 3 Cảnh Báo Thư Viện OSV (Hardening)

1. **Cập nhật thư viện OSV (`package.json` / `package-lock.json`):**
   - Kiểm tra đường phụ thuộc của `unzipper@0.10.14` (`GHSA-2756-j7rr-9464` **HIGH** — thường kéo theo từ `exceljs`) -> override/nâng cấp lên `>=0.12.4` hoặc kiểm tra không dùng đường dẫn extract archive không tin cậy.
   - Nâng cấp `glob` (`GHSA-c6wh-w8c3-cv3g` **MODERATE**) và `ws` lên `>=8.23.0` (`GHSA-37g9-w4hg-h9qr` **HIGH**, dev dependency) qua `npm audit` / `overrides`.
2. **Xử lý 3 Primitives:**
   - `F-1379214c15` ([admin-mfa.ts](file:///home/nxb/wifimarketing/src/lib/admin-mfa.ts#L20)): Thêm AES-GCM AAD (`admin:mfa:<userId>`) và tách khóa dẫn xuất (HKDF) riêng cho MFA TOTP thay vì dùng chung ngữ cảnh với credential thiết bị mạng.
   - `F-154ca97439` ([media-worker.ts](file:///home/nxb/wifimarketing/src/lib/media-worker.ts#L17)): Giới hạn `maxAttempts` (ví dụ 3) cho job media để tránh job crash làm tắc queue vĩnh viễn.
   - `F-8dea80c8fb` ([unifi.ts](file:///home/nxb/wifimarketing/src/lib/unifi.ts#L633)): Xử lý cùng Nhóm 2C ở trên.
3. **Hardening các endpoint API & Network Utilities còn lại (nhóm LOW):**
   - **SSRF & Credentials thiết bị mạng ([connections.ts](file:///home/nxb/wifimarketing/src/lib/network/connections.ts#L7-L86), [transport.ts](file:///home/nxb/wifimarketing/src/lib/network/transport.ts#L5)):** Chặn loopback/link-local/metadata IP trong `normalizeBaseUrl` (`F-0fc8c5f561`), xóa credential cũ khi đổi `baseUrl` sang origin khác (`F-bcc3380798`), bật TLS verify mặc định khi import (`F-4676ef1473`), giới hạn kích thước response + chặn redirect chéo scheme trong `deviceFetch` (`F-4ff8bd8ed2`).
   - **Giới hạn phân trang, phạm vi ngày & rate limit (`F-d062e75f19`, `F-0498ddee59`, `F-6f3f6c44d1`, `F-85be6cbc33`, `F-9367d9f741`, `F-6b06847123`, `F-efb4507f5e`, `F-dea5e6bc61`, `F-3f580bdb97`):**
     - Kẹp `limit` tối đa (vd `<= 200`), kẹp khoảng `from/to` (vd `<= 90` ngày) trên `/api/reports`, `/api/users`, `/api/unifi/info`, và monitor API.
     - Đổi `GET /api/monitor/overview?refresh=true` sang `POST` yêu cầu quyền `operate`; dùng `Object.hasOwn()` trong `timeRange()`; giới hạn body JSON trên video-ad endpoints.
   - **An toàn dữ liệu & UI (`F-183fb264e2`, `F-5aa4dbdfc7`, `F-5bc62b9947`, `F-0b9a1037e1`, `F-0e4195dca5`, `F-e8328bac20`, `F-2e59a95691`, `F-6f73810ba3`, `F-61d40c5ea5`):**
     - Chuyển `phone` và `portalSessionId` từ URL query string sang `POST` body ([PortalRenderer.tsx](file:///home/nxb/wifimarketing/src/components/renderer/PortalRenderer.tsx#L1203)).
     - Chặn `__proto__`/`constructor`/`prototype` trong [device-sync.ts](file:///home/nxb/wifimarketing/src/lib/cms/device-sync.ts#L70); dùng allowlist field trong `POST /api/unifi/settings`; chuẩn hóa MAC bằng 1 helper duy nhất trong `ownedGuestPulseBlocking`; từ chối URL chứa `username:password@` trong [redirect-url.ts](file:///home/nxb/wifimarketing/src/lib/redirect-url.ts#L32); tạo file key với mode `0600` ngay khi mở ([network-key.mjs](file:///home/nxb/wifimarketing/scripts/network-key.mjs#L13)).

---

## Checklist Xác Minh & Kiểm Thử Sau Khi Sửa (Verification Plan)

1. **Automated Tests & Build:**
   - Viết unit/integration test hồi quy cho từng nhóm trọng yếu:
     - `api-access.ts`: gửi `Content-Type: application/octet-stream` + JSON `reset-wifi` / `reboot` bởi role `EDITOR` -> phải trả về `415` hoặc `403`.
     - `auth` + `SSE`: đổi mật khẩu / logout / khóa tài khoản -> JWT cũ gọi API trả `401` và SSE stream tự ngắt.
     - `portal/route.ts`: gọi `GET /api/portal` thiếu `unifiSite` -> không cấp signed session, không lộ trạng thái MAC.
     - `media-normalization.ts`: truyền đường dẫn giả mạo hoặc tệp playlist M3U8 -> bị từ chối bởi protocol whitelist & demuxer pinning.
     - `ap-ssh.ts`: kết nối AP chưa pin host key trên luồng portal -> fail-closed.
   - Chạy toàn bộ test hiện có (`npm test` / `vitest`), typecheck (`npx tsc --noEmit`), và production build (`npm run build`).
2. **Xác minh 21 hạng mục hạ tầng (Sheet `Can_Xac_Nhan_Hien_Truong` trong file Excel):**
   - Kiểm tra trên server thực tế: đã rotate toàn bộ secret trong `.env.bak-before-vlan11`, tài khoản `admin` đã đổi mật khẩu + bật MFA, WAF/Caddy giới hạn kích thước request body nhỏ hơn `1024mb`, Redis & syslog chỉ bind nội bộ.
3. **Tái kiểm toán (Re-audit):**
   - Chạy `diff-review` của `security-audit` skill trên toàn bộ nhánh sửa lỗi đối chiếu với `baseline.json` hiện tại để xác nhận không phát sinh lỗ hổng mới.
   - Cập nhật cột **Trạng thái xử lý** trong [BaoCao_Security_Audit_WiFiMarketing.xlsx](file:///home/nxb/wifimarketing/.tmp/security-audit-2026-12-11/BaoCao_Security_Audit_WiFiMarketing.xlsx) (sheet `Tong_Quan` sẽ tự tính % hoàn tất).

---

### Đề xuất bước tiếp theo
Bạn có thể duyệt **Plan** này và chọn mức triển khai ngay:
- **Gói 1 (Khuyến nghị trước):** Thực hiện ngay **Phase 0 + Phase 1** (đóng toàn bộ **8 lỗ hổng HIGH** + các lỗ hổng MEDIUM chung nguyên nhân gốc + viết test hồi quy).
- **Gói 2 (Trọn gói trước Go-Live):** Thực hiện lần lượt **Phase 0 -> Phase 1 -> Phase 2** (đóng toàn bộ **HIGH + MEDIUM** cốt lõi).
- **Gói 3 (Triệt để):** Thực hiện đầy đủ **Phase 0 -> Phase 3** (bao gồm cả **LOW**, **Primitives** và **OSV**).
s