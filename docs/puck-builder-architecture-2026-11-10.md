# Kiến trúc Template Builder và Portal — 10/11/2026

Tài liệu kiểm kê source phục vụ tích hợp Puck. Các mô tả dưới đây dựa trên mã nguồn trong workspace; không phải kết luận đã phát hành lên production. Không truy vấn, thay đổi cấu hình router/controller hoặc phiên WiFi hiện hữu khi lập kiểm kê.

## 1. Frontend, backend và hạ tầng

Ứng dụng là một repository Next.js App Router, React 19 và TypeScript; không có một dịch vụ CMS riêng cần thay thế. `package.json` dùng Next 16.4.5 và ghim `@puckeditor/core` 0.24.0. `docker-compose.yml` chạy cùng image ứng dụng thành hai process:

| Process/dịch vụ | Trách nhiệm |
| --- | --- |
| `frontend`, `APP_SERVER_MODE=frontend`, cổng 3000 | Trang quản trị, Portal, tài nguyên Next; `/api/*` được rewrite sang backend. |
| `backend`, `APP_SERVER_MODE=backend`, cổng 3001 | Next Route Handlers, Prisma, Redis, giao tiếp thiết bị và background workers. |
| PostgreSQL 16 | Templates, revisions, campaigns, người dùng, điểm danh, kết nối thiết bị và durable grant attempts. |
| Redis 7 | Bằng chứng xem quảng cáo, khóa/lease, trạng thái vận hành và các dữ liệu tạm. |
| MinIO | Media theo object key, truy cập qua API media của hệ thống. |
| `hotspot-entry` | Cửa vào captive portal trên LAN, chuyển sang Portal công khai. |

`src/middleware.ts` gọi `src/lib/backend-proxy.ts` ở thời điểm request để rewrite API. Đây không phải ranh giới phân quyền; từng API quản trị được bảo vệ riêng. `src/instrumentation.ts` chỉ khởi chạy worker khi process là backend hoặc chế độ một process. Các worker bao gồm điểm danh, quản lý WiFi cuộc họp, monitoring, campaign hotspot/session/roaming/prewarm, exempt devices và durable portal grant.

Các miền chức năng đang hoạt động ngoài Builder gồm campaigns, attendance, media, quản trị tài khoản/MFA, kết nối UniFi/MikroTik, topology và monitoring. Tích hợp editor không thay thế các miền này.

## 2. Đăng nhập và phân quyền

- `src/app/api/auth/login/route.ts`: kiểm tra mật khẩu bcrypt, giới hạn đăng nhập qua Redis, xác minh MFA khi bật; cấp JWT và cookie `HttpOnly` cùng token để client dùng Bearer.
- `src/lib/auth.ts`: JWT HS256, thời hạn 24 giờ; nhận Bearer hoặc cookie `token`.
- `src/components/auth/AuthProvider.tsx`: khôi phục trạng thái đăng nhập, xác minh role qua `/api/auth/me`, cung cấp `canOperate` và `canAdmin` cho giao diện.
- `src/lib/api-access.ts`: `withPermission` đọc lại tài khoản từ database, kiểm tra disabled/MFA generation và nguồn request trước khi gọi handler. Không chỉ tin role trên giao diện hoặc payload JWT.
- `src/lib/permissions.ts`: `VIEWER` có `read`; `OPERATOR` có `read` và `operate`; `ADMIN` có toàn bộ quyền. Các thao tác quản trị thiết bị đặc biệt có thể được nâng mức yêu cầu lên `admin`.

Puck nhận dữ liệu từ các API có sẵn và kế thừa quyền hiện tại; không tạo đăng nhập hoặc hệ thống người dùng riêng. Người chỉ có quyền đọc được xem Portal/mẫu nhưng không mở thao tác sửa/lưu/xuất bản.

## 3. Các route template và vòng đời JSON

Các route giao diện nằm dưới `src/app/admin/templates`: danh sách, tạo mới, `[id]` cài đặt, `[id]/builder`, `[id]/preview`. Route builder tải template theo ID và chuyển layout được hỗ trợ sang bản tài liệu chỉnh sửa. Preview dùng `DocumentRenderer` ở chế độ `simulate` trong `DeviceFrame`.

| API | Quyền | Dữ liệu và hành vi |
| --- | --- | --- |
| `GET /api/templates` | read | Danh sách, lọc `search`/`status`, số campaign, thông tin revision đang xuất bản. |
| `POST /api/templates` | operate | `{name,layoutJson,thumbnail?}`; chuẩn hóa và tạo **draft**. Cũng là API dùng để nhân bản: tạo template mới từ JSON, không sao chép lịch sử/campaign. |
| `GET /api/templates/:id` | read | Draft hiện tại, campaigns và published revision; chuẩn hóa media trên bản dữ liệu trả về. |
| `PUT /api/templates/:id` | operate | Sửa tên, JSON, thumbnail, trạng thái; thay JSON phải có `expectedVersion`. Tương thích cách publish cũ qua `status:'published'` nhưng vẫn đi qua hàm publish có validation. |
| `DELETE /api/templates/:id` | operate | Chặn khi có buổi điểm danh tham chiếu trực tiếp. Các quan hệ khác theo schema Prisma. Builder không gọi API này khi chuyển editor. |
| `POST /api/templates/:id/publish` | operate | `{expectedVersion}`; validate, chụp revision, cập nhật con trỏ published. API vẫn hỗ trợ caller cũ bỏ version bằng cách đọc version hiện tại. Builder gửi version rõ ràng. |
| `GET /api/templates/:id/revisions` | read | Danh sách snapshot theo thời gian giảm dần. |
| `POST /api/templates/:id/restore` | operate | `{revisionId,expectedVersion}`; xác nhận revision thuộc template, đưa JSON trở lại **draft**. Không tự đổi revision đang phục vụ Portal. |

Source API tương ứng ở `src/app/api/templates/route.ts`, `src/app/api/templates/[id]/route.ts` và các thư mục `publish`, `revisions`, `restore` bên dưới `[id]`.

`prisma/schema.prisma` đã có các bảng cần thiết:

- `Template` / `templates`: `layoutJson: Json`, `status`, `draftVersion`, `publishedRevisionId`, thumbnail và timestamps. Liên kết campaigns, attendance sessions và revision history.
- `TemplateRevision` / `template_revisions`: `layoutJson: Json`, `templateId`, `author`, `createdAt`; snapshot được tạo mới khi publish. Relation riêng xác định snapshot đang được template sử dụng.
- `Campaign`: trỏ template và giữ chính sách, lịch hoạt động, SSID/controller scope. Không lưu dữ liệu editor riêng vào chính sách UniFi.
- `PortalGrantAttempt`: trạng thái kết nối bền vững, context/scope key, connection/campaign/WLAN/MAC/AP/epoch, nguồn IP, context mã hóa, accepted/expiry, CAS revision, lease, retry và redirect/error.

`src/lib/template-publishing.ts` là ranh giới lưu/xuất bản. `saveDraft` dùng transaction và `updateMany` với `draftVersion`, tăng version sau ghi; version cũ trả 409. `publishDraft` kiểm tra JSON, claim chính xác version rồi mới tạo revision và cập nhật con trỏ trong cùng transaction. `restoreRevision` dùng lại cơ chế lưu nháp. `src/components/cms/useDraftSave.ts` gửi `expectedVersion`, quản lý trạng thái save/error và cung cấp `flush` trước publish.

Không cần migration database để thêm Puck: JSON chuẩn vẫn là V2. Lịch sử đang có là lịch sử **xuất bản**, không phải snapshot của mọi lần autosave; hoàn tác khi soạn thảo là lịch sử trong editor.

## 4. Renderer và tương thích ngược

`src/lib/template-document.ts` định nghĩa `TemplateDocumentV2` với ba variants `mobile`, `tablet`, `desktop`. Mỗi variant có viewport, background/media, sections, flow controllers và các surface riêng cho Video Gate, attendance và announcement. Section có thể là `flow` responsive hoặc `freeform` theo tọa độ. Node giữ element, layout, media, children, hidden/locked và grid placement.

- `toDocument` chuyển định dạng legacy được nhận biết sang bản chỉnh sửa V2; không ghi database chỉ vì mở trang. Định dạng không hỗ trợ báo lỗi để giữ dữ liệu gốc.
- `DocumentRenderer` là renderer dùng chung cho preview và Portal; `PortalRenderer`/các element render phần hiển thị và nút kết nối chuyên biệt.
- `src/components/renderer/flow-runtime.ts` xác định màn kế tiếp theo thứ tự Video Gate → attendance → announcement → portal. Attendance chỉ xuất hiện khi có bối cảnh cuộc họp hợp lệ và khách chưa đăng ký.
- `FlowGate` giữ UI video/điểm danh; `gateAction` là ranh giới API của gate. Chế độ `edit` và `simulate` xử lý cục bộ, không cấp Internet thật.
- `src/lib/puck/adapter.ts` chuyển V2 sang Puck Data để soạn thảo và ghép các thay đổi trở lại V2. Không dùng Puck JSON làm định dạng xuất bản mới. Raw section/node được giữ để bảo toàn dữ liệu không nằm trong inspector.
- Các thành phần trình bày mới dùng `node.studio`, được kiểm tra bởi `src/lib/puck/studio-types.ts` và hiển thị qua `src/components/renderer/StudioNodeView.tsx`; đây chỉ là metadata trình bày, không chứa script hay quyền truy cập.
- Section freeform tiếp tục dùng editor cũ; gate nâng cao và tính năng hiện hữu có đường truy cập editor cũ. Không tự đổi tọa độ cũ thành responsive rồi ghi đè.

Kiểm tra public draft giới hạn sâu node tối đa 10, tổng 2.000 node và layout hữu hạn/kích thước dương; publish còn kiểm tra media, ID trùng, gate surface đúng chức năng và nút kết nối hiển thị. Adapter cũng chặn sâu hơn 10, slot quá 500 phần tử, số không hữu hạn và ID mới xung đột. Backend vẫn là nơi quyết định cuối cùng với toàn bộ tài liệu.

## 5. Portal, quảng cáo và cấp quyền UniFi

```mermaid
sequenceDiagram
    participant Client as Portal
    participant API as Backend API
    participant DB as PostgreSQL / Redis
    participant Worker as Grant worker
    participant WiFi as UniFi / AP
    Client->>API: GET /api/portal + network context
    API->>DB: Resolve campaign, published revision, reset epoch
    API-->>Client: Layout + signed portalSessionId
    Client->>API: POST /api/video-start (nếu có gate)
    API->>DB: Ghi mốc thời gian một lần
    Client->>API: POST /api/video-complete
    API->>DB: Xác minh thời gian, lưu bằng chứng hoàn thành
    Client->>API: POST /api/connect + signed context
    API->>DB: Kiểm tra gate/attendance/source; deduplicate attempt
    API-->>Client: Pending + status endpoint
    Worker->>DB: Claim attempt, kiểm tra lại context/gate/lease
    Worker->>WiFi: Cấp quyền và xác minh AP
    Worker->>DB: Ready hoặc retry/denied
    Client->>API: GET /api/connect/status
    API-->>Client: Ready redirect hoặc pending
```

`src/app/api/portal/route.ts` và `src/lib/attendance/runtime.ts` resolve campaign/attendance theo thời gian, SSID, site, AP, thiết bị và published revision. Có nhánh tương thích/fallback khi không có revision; khi đã có published snapshot, bản nháp không thay thế snapshot đó. Phiên đã được cấp quyền hoặc thiết bị miễn trừ có nhánh bypass riêng, không bị editor buộc xác thực lại.

`portalSessionId` là HMAC context chứa device, SSID, MAC, AP, site, attendance session, template, revision, campaign và Reset epoch khi có. `resolvePortalAccess` xác minh chữ ký rồi resolve lại bối cảnh hiện tại: đổi revision/chính sách/epoch không được tiếp tục dùng quyền từ bối cảnh cũ.

Quảng cáo sử dụng `src/lib/video-ad-route.ts` và `src/lib/video-ad-verification.ts` với `/api/video-start` và `/api/video-complete`. Thời gian chờ lấy từ **gate đã xuất bản**, không tin số giây từ client. Redis lưu mốc start bằng NX để retry/render lại không dời deadline; complete chỉ ghi `video-watched` sau đủ thời gian. Caller cũ không gọi start phải bắt đầu chờ ở lần complete đầu tiên, không được bỏ qua chờ. `src/lib/redis.ts` lưu bằng chứng watched theo phiên và MAC.

`src/app/api/connect/route.ts` kiểm tra signed context, nguồn IP/MAC (`src/lib/network/portal-source.ts`), runtime hiện hành, video-watched và attendance/guest skip trước khi nhận kết nối. Request countdown còn phải khớp một nút được bật trong revision đã xuất bản. Nhánh UniFi durable tạo hoặc dùng lại attempt trong `src/lib/network/portal-grant-attempts.ts`, đánh thức worker ngay; nhánh tương thích đồng bộ vẫn giữ các kiểm tra xác thực.

`src/lib/network/portal-grant-worker.ts` xử lý số attempt giới hạn mỗi tick, claim bằng lease/CAS, xác minh lại video/context và nguồn trước khi gọi `authorizeUnifiPortal` tại `src/lib/network/campaign-hotspot.ts`. Luồng native giữ thời hạn phiên, Reset fencing, MAC lease, xác nhận association/forwarding AP trước và sau cấp quyền. `src/lib/unifi.ts` giữ API/controller session hiện tại; editor không giao tiếp trực tiếp với UniFi.

`GET /api/connect/status` chỉ đọc attempt được ràng buộc với signed context và kiểm tra Reset epoch hiện tại; polling không tạo consent, cấp quyền, chạy DHCP hoặc thay đổi AP. Status JSON phục vụ inline client; request điều hướng có thể nhận redirect sau khi ready. Client chia sẻ pending attempt giữa các nút qua `src/lib/portal-prepared-connect.ts`; trạng thái UI đếm ngược không tự tạo bằng chứng hoàn thành video.

Quy tắc bảo toàn cho nâng cấp: có thể chuẩn bị deadline/UI trong quảng cáo, nhưng **không nhận native grant trước khi backend xác nhận hoàn thành quảng cáo và các bước bắt buộc**. Countdown trình bày riêng không thay thế Video Gate. Không thêm nhánh bypass gate vì component được kéo thả hoặc vì client báo hết giờ.

## 6. Phân tách bundle và cách xác minh

Puck runtime/CSS chỉ được import trong component Builder quản trị và tải bằng dynamic import. Portal dùng renderer V2 của hệ thống và metadata trình bày nhỏ; adapter chỉ `import type` từ Puck. Không import registry editor, config fields hoặc toàn bộ Puck vào `DocumentRenderer`, Portal page hoặc layout chung.

Kiểm tra release cần bao gồm:

1. Unit: round trip JSON, unknown legacy fields/media/ID, sửa một variant, giới hạn cấu trúc, studio presentation, publish/version conflict và các gate.
2. E2E: tạo/kéo thả/sửa, responsive, undo/redo, autosave, duplicate, preview không gọi auth thật; legacy/freeform vẫn mở và chỉnh được.
3. Luồng quảng cáo: gọi complete sớm bị từ chối, request lặp không dời deadline, signed context đổi bị từ chối, backend/worker không cấp trước watched.
4. Production build: kiểm tra các asset tải thực tế khi mở `/portal` không chứa editor; đo trên viewport mobile và kiểm tra media/video không tự tải dư.
5. Phát hành: kiểm tra hash/nội dung mẫu đã xuất bản và thời hạn các grant hiện hữu trước/sau; không reset, deauthorize hoặc sửa controller configuration trong rollout Builder.
