# THUYẾT MINH GIẢI PHÁP BẢO ĐẢM AN TOÀN HỆ THỐNG THÔNG TIN CẤP ĐỘ 2

> **Hệ thống:** WiFi Marketing, Điểm danh Cuộc họp & Quản trị Hạ tầng Mạng (`https://wifi.nxbctqg.net`, máy chủ `192.168.1.253`)  
> **Tiêu chuẩn áp dụng:** TCVN 14423:2026 — Mục 4 (*Yêu cầu cơ bản đối với hệ thống thông tin cấp độ 2*, `4.1` → `4.15.2.3`)  
> **Ngày cập nhật:** 17/12/2026 *(đã rà quét trực tiếp hệ thống đang vận hành và tích hợp các bản vá tuân thủ Cấp độ 2)*

## MỤC LỤC

- [4.1. Quản lý rủi ro an ninh mạng](#41-quản-lý-rủi-ro-an-ninh-mạng)
- [4.2. Quản lý tài sản phần cứng](#42-quản-lý-tài-sản-phần-cứng)
  - [4.2.2.1 Thiết lập và duy trì hệ thống quản lý danh mục tài sản phần cứng](#4221-thiết-lập-và-duy-trì-hệ-thống-quản-lý-danh-mục-tài-sản-phần-cứng)
  - [4.2.2.2 Xử lý các tài sản phần cứng chưa được quản lý](#4222-xử-lý-các-tài-sản-phần-cứng-chưa-được-quản-lý)
  - [4.2.2.3 Xử lý các tài sản phần cứng khi chuyển giao](#4223-xử-lý-các-tài-sản-phần-cứng-khi-chuyển-giao)
- [4.3. Quản lý tài sản phần mềm](#43-quản-lý-tài-sản-phần-mềm)
  - [4.3.2.1 Thiết lập và duy trì hệ thống quản lý danh mục tài sản phần mềm](#4321-thiết-lập-và-duy-trì-hệ-thống-quản-lý-danh-mục-tài-sản-phần-mềm)
  - [4.3.2.2 Xử lý các tài sản phần mềm trái phép](#4322-xử-lý-các-tài-sản-phần-mềm-trái-phép)
  - [4.3.2.3 Phát triển phần mềm thuê khoán](#4323-phát-triển-phần-mềm-thuê-khoán)
- [4.4. Quản lý tài sản thông tin](#44-quản-lý-tài-sản-thông-tin)
  - [4.4.2.1 Thiết lập và duy trì quy định quản lý tài sản thông tin](#4421-thiết-lập-và-duy-trì-quy-định-quản-lý-tài-sản-thông-tin)
  - [4.4.2.2 Thiết lập và duy trì bản danh sách tài sản thông tin](#4422-thiết-lập-và-duy-trì-bản-danh-sách-tài-sản-thông-tin)
  - [4.4.2.3 Xây dựng danh sách kiểm soát truy cập tài sản thông tin](#4423-xây-dựng-danh-sách-kiểm-soát-truy-cập-tài-sản-thông-tin)
  - [4.4.2.4 Mã hóa dữ liệu](#4424-mã-hóa-dữ-liệu)
- [4.5. Cấu hình an toàn cho phần cứng và phần mềm](#45-cấu-hình-an-toàn-cho-phần-cứng-và-phần-mềm)
  - [4.5.2.1 Thiết lập và duy trì quy định, quy trình cấu hình an toàn cho tài sản phần cứng và phần mềm](#4521-thiết-lập-và-duy-trì-quy-định-quy-trình-cấu-hình-an-toàn-cho-tài-sản-phần-cứng-và-phần-mềm)
  - [4.5.2.2 Cấu hình tự động khóa phiên làm việc trên các tài sản phần cứng và phần mềm](#4522-cấu-hình-tự-động-khóa-phiên-làm-việc-trên-các-tài-sản-phần-cứng-và-phần-mềm)
- [4.6. Quản lý tài khoản và quyền truy cập tài khoản của người dùng](#46-quản-lý-tài-khoản-và-quyền-truy-cập-tài-khoản-của-người-dùng)
  - [4.6.2.1 Thiết lập và duy trì hệ thống quản lý tài khoản](#4621-thiết-lập-và-duy-trì-hệ-thống-quản-lý-tài-khoản)
  - [4.6.2.2 Xây dựng và tuân thủ quy định sử dụng mật khẩu](#4622-xây-dựng-và-tuân-thủ-quy-định-sử-dụng-mật-khẩu)
  - [4.6.2.3 Xây dựng và tuân thủ quy định quản lý tài khoản](#4623-xây-dựng-và-tuân-thủ-quy-định-quản-lý-tài-khoản)
  - [4.6.2.4 Xây dựng và tuân thủ quy định quản lý truy cập](#4624-xây-dựng-và-tuân-thủ-quy-định-quản-lý-truy-cập)
- [4.7. Quản lý lỗ hổng bảo mật](#47-quản-lý-lỗ-hổng-bảo-mật)
  - [4.7.2.1 Có quy trình quản lý lỗ hổng bảo mật](#4721-có-quy-trình-quản-lý-lỗ-hổng-bảo-mật)
  - [4.7.2.2 Có quy trình quản lý bản vá](#4722-có-quy-trình-quản-lý-bản-vá)
- [4.8. Quản lý nhật ký an ninh mạng](#48-quản-lý-nhật-ký-an-ninh-mạng)
  - [4.8.2.1 Thiết lập quy trình quản lý nhật ký an ninh mạng](#4821-thiết-lập-quy-trình-quản-lý-nhật-ký-an-ninh-mạng)
- [4.9. Bảo vệ cho trình duyệt web, dịch vụ thư điện tử](#49-bảo-vệ-cho-trình-duyệt-web-dịch-vụ-thư-điện-tử)
  - [4.9.2.1 Quản lý trình duyệt web và dịch vụ thư điện tử](#4921-quản-lý-trình-duyệt-web-và-dịch-vụ-thư-điện-tử)
  - [4.9.2.2 Sử dụng dịch vụ lọc tên miền](#4922-sử-dụng-dịch-vụ-lọc-tên-miền)
- [4.10. Phòng chống phần mềm độc hại](#410-phòng-chống-phần-mềm-độc-hại)
  - [4.10.2.1 Triển khai và duy trì phần mềm, giải pháp phòng chống mã độc](#41021-triển-khai-và-duy-trì-phần-mềm-giải-pháp-phòng-chống-mã-độc)
  - [4.10.2.2 Thực hiện phòng, chống mã độc đối với các thiết bị lưu trữ ngoài](#41022-thực-hiện-phòng-chống-mã-độc-đối-với-các-thiết-bị-lưu-trữ-ngoài)
- [4.11. Sao lưu và khôi phục dữ liệu](#411-sao-lưu-và-khôi-phục-dữ-liệu)
  - [4.11.2.1 Xây dựng và tuân thủ quy định sao lưu, khôi phục dữ liệu](#41121-xây-dựng-và-tuân-thủ-quy-định-sao-lưu-khôi-phục-dữ-liệu)
  - [4.11.2.2 Thực hiện sao lưu dữ liệu tự động](#41122-thực-hiện-sao-lưu-dữ-liệu-tự-động)
  - [4.11.2.3 Bảo vệ bản sao lưu dữ liệu](#41123-bảo-vệ-bản-sao-lưu-dữ-liệu)
  - [4.11.2.4 Thiết lập và duy trì hạ tầng lưu trữ tách biệt cho bản sao lưu dữ liệu](#41124-thiết-lập-và-duy-trì-hạ-tầng-lưu-trữ-tách-biệt-cho-bản-sao-lưu-dữ-liệu)
- [4.12. Quản lý hạ tầng mạng](#412-quản-lý-hạ-tầng-mạng)
  - [4.12.2.1 Thiết lập, duy trì các sơ đồ kiến trúc hệ thống mạng và kiến trúc mạng an toàn](#41221-thiết-lập-duy-trì-các-sơ-đồ-kiến-trúc-hệ-thống-mạng-và-kiến-trúc-mạng-an-toàn)
  - [4.12.2.2 Quản lý an toàn cơ sở hạ tầng mạng](#41222-quản-lý-an-toàn-cơ-sở-hạ-tầng-mạng)
  - [4.12.2.3 Kiểm thử và nghiệm thu hệ thống](#41223-kiểm-thử-và-nghiệm-thu-hệ-thống)
  - [4.12.2.4 Kiểm soát truy cập](#41224-kiểm-soát-truy-cập)
  - [4.12.2.5 Xây dựng và áp dụng chính sách quản lý truy cập từ xa](#41225-xây-dựng-và-áp-dụng-chính-sách-quản-lý-truy-cập-từ-xa)
- [4.13. Nhân sự vận hành, quản trị hệ thống, bảo vệ an ninh mạng](#413-nhân-sự-vận-hành-quản-trị-hệ-thống-bảo-vệ-an-ninh-mạng)
  - [4.13.2.1 Có bộ phận phụ trách về vận hành, quản trị hệ thống và bảo vệ an ninh mạng](#41321-có-bộ-phận-phụ-trách-về-vận-hành-quản-trị-hệ-thống-và-bảo-vệ-an-ninh-mạng)
  - [4.13.2.2 Thiết lập và duy trì chương trình đào tạo tổng quan để nâng cao nhận thức an ninh mạng cho cán bộ, nhân viên](#41322-thiết-lập-và-duy-trì-chương-trình-đào-tạo-tổng-quan-để-nâng-cao-nhận-thức-an-ninh-mạng-cho-cán-bộ-nhân-viên)
- [4.14. Quản lý nhà cung cấp sản phẩm, dịch vụ](#414-quản-lý-nhà-cung-cấp-sản-phẩm-dịch-vụ)
- [4.15. Quản trị ứng phó sự cố an ninh mạng](#415-quản-trị-ứng-phó-sự-cố-an-ninh-mạng)
  - [4.15.2.1 Thành lập lực lượng ứng phó sự cố an ninh mạng](#41521-thành-lập-lực-lượng-ứng-phó-sự-cố-an-ninh-mạng)
  - [4.15.2.2 Thiết lập và duy trì quy trình nội bộ để báo cáo sự cố an ninh mạng](#41522-thiết-lập-và-duy-trì-quy-trình-nội-bộ-để-báo-cáo-sự-cố-an-ninh-mạng)
  - [4.15.2.3 Thiết lập và duy trì quy trình ứng phó sự cố an ninh mạng](#41523-thiết-lập-và-duy-trì-quy-trình-ứng-phó-sự-cố-an-ninh-mạng)

---

## 4.1. Quản lý rủi ro an ninh mạng

| STT | Yêu cầu | P/A | Giải pháp |
|---:|---|:---:|---|
| 1 | Có quy định, quy trình quản lý rủi ro an ninh mạng. Trong đó, yêu cầu thực hiện quản lý rủi ro an ninh mạng bao gồm tối thiểu các bước: xác định, phân tích, đánh giá và xử lý rủi ro an ninh mạng. | **Có** | Quy định quản lý rủi ro của hệ thống WiFi Marketing (wifi.nxbctqg.net) thực hiện đủ 04 bước: xác định tài sản và điểm yếu (từ kiểm kê thiết bị mạng, Greenbone/OpenVAS, Trivy, AuditLog); phân tích theo ma trận khả năng × tác động; xếp mức ưu tiên xử lý (nghiêm trọng, cao, trung bình, thấp); triển khai biện pháp giảm thiểu, người phụ trách và thời hạn.<br>Rủi ro trọng yếu của hệ thống đã được xử lý kỹ thuật trực tiếp: tấn công web (Coraza WAF OWASP CRS v4), dò mật khẩu và chiếm phiên (lockout 5 lần, MFA TOTP, idle timeout 5/15 phút), lỗ hổng container (bộ ảnh vá 0 CVE ngày 12/12/2026), mất dữ liệu (sao lưu tự động có checksum và khôi phục thử). |
| 2 | Đánh giá và cập nhật quy định, quy trình quản lý rủi ro an ninh mạng và các tài liệu liên quan tối thiểu 01 lần/ năm hoặc khi có thay đổi xảy ra trong tổ chức ảnh hưởng đến các văn bản đã ban hành có liên quan. | **Có** | Tài liệu và đánh giá rủi ro được cập nhật ngay khi hệ thống thay đổi lớn (tháng 11/2026: tách VLAN 11/20 và cứng hóa Portal; ngày 12/12/2026: chuyển sang Coraza WAF, VersityGW S3 và vá CVE toàn cụm; ngày 17/12/2026: bổ sung idle timeout, chính sách mật khẩu, nạp log WAF và sao lưu tự động).<br>Rà soát, cập nhật toàn bộ định kỳ hằng năm trong đợt đánh giá an toàn hệ thống thông tin của NXB. |

---

## 4.2. Quản lý tài sản phần cứng

### 4.2.1. Khái quát

a) Lập danh sách, theo dõi, cập nhật trạng thái của tất cả tài sản phần cứng thuộc hệ thống thông tin và các tài sản không thuộc quyền kiểm soát của tổ chức nhưng có kết nối vào hệ thống thông tin; xác định danh sách tài sản cần được giám sát, bảo vệ.
b) Xác định các tài sản vô chủ, tài sản trái phép để loại bỏ hoặc đưa ra phương án quản lý.
c) Thực hiện kiểm kê, rà soát và cập nhật danh sách cho tất cả tài sản thuộc hệ thống thông tin định kỳ tối thiểu 01 lần/ năm.

### 4.2.2. Yêu cầu cụ thể

#### 4.2.2.1 Thiết lập và duy trì hệ thống quản lý danh mục tài sản phần cứng

| STT | Yêu cầu | P/A | Giải pháp |
|---:|---|:---:|---|
| 1 | Lập danh sách, theo dõi, cập nhật trạng thái của tất cả tài sản phần cứng có khả năng lưu trữ hoặc xử lý dữ liệu, bao gồm: thiết bị của người dùng cuối, thiết bị di động, thiết bị lưu trữ ngoài, thiết bị văn phòng, thiết bị mạng, thiết bị OT/IoT và máy chủ trong môi trường vật lý, ảo hóa, truy cập từ xa và điện toán đám mây. | **Có** | Danh mục phần cứng hiện hành được theo dõi tự động trong bảng monitoring_targets (Zabbix 7.0.32 + bộ thu thập 30 giây/lần) và UniFi/MikroTik Controller:<br>- Máy chủ vật lý trung tâm: nxb (192.168.1.253/22, Ubuntu 22.04.5 LTS, ổ LVM 466 GB) chạy ứng dụng, CSDL, WAF, giám sát và máy quét.<br>- Thiết bị mạng lõi và phân phối (07 thiết bị MikroTik RouterOS 7.24.5): ROUTER 1 (192.168.0.2), ROUTER 2 (192.168.0.3), SWITCH CORE CRS317 (192.168.0.4), 04 Switch PoE (SWITCH T2 .0.5, SWITCH T4 .0.6, SWITCH T6 .0.7, SWWIFIT9 .0.8).<br>- Mạng không dây: 75 Access Point UniFi đang trực tuyến (phủ Tầng Hầm–Tầng 12), 92 khóa host SSH AP đã ghim trong system_settings.<br>- Máy trạm quản trị và thiết bị người dùng cuối kết nối qua mạng nội bộ/OpenVPN được kiểm kê định kỳ hằng năm. |
| 2 | Danh sách tài sản phần cứng phải bao gồm tối thiểu các thông tin cơ bản sau: tên tài sản, địa chỉ mạng IP (đối với thiết bị đặt địa chỉ IP tĩnh), địa chỉ phần cứng MAC/ mã nhận diện serial, thời gian ngừng hỗ trợ kỹ thuật của hãng (nếu có), vị trí lắp đặt địa lý, vị trí lắp đặt trong hệ thống mạng, mục đích sử dụng, tình trạng sử dụng. Tài sản vật lý phải được giao, gán trách nhiệm cho cá nhân hoặc bộ phận quản lý, sử dụng. | **Có** | Mỗi thiết bị mạng và máy chủ đều ghi nhận đầy đủ tên tài sản, IP quản trị tĩnh (192.168.0.2–.0.8 cho Router/Switch, 192.168.1.253 cho máy chủ, IP tĩnh cho AP), địa chỉ MAC/serial từ UniFi/MikroTik, hạn hỗ trợ kỹ thuật (Ubuntu 22.04 LTS đến 04/2027), vị trí tầng/phòng, cổng đấu nối switch, mục đích và trạng thái online/offline theo thời gian thực.<br>Tài sản vật lý được giao trách nhiệm quản lý trực tiếp cho Bộ phận chuyên trách CNTT và An toàn thông tin của Nhà xuất bản Chính trị quốc gia Sự thật, rà soát kiểm kê tối thiểu 01 lần/năm. |
| 3 | Các thiết bị di động do tổ chức quản lý hoặc được tổ chức cho phép kết nối vào hệ thống thông tin phải được đăng ký để kiểm soát. Quy định trách nhiệm của cá nhân trong tổ chức khi sử dụng thiết bị di động để phục vụ công việc. | **Có** | Thiết bị di động của khách/đại biểu chỉ kết nối vào VLAN tách biệt (VLAN 20 NXBST-2026 và VLAN 11 WIFI PHÒNG HỌP, có cách ly L2 và tường lửa chặn vào mạng quản trị).<br>Thiết bị di động của quản trị viên chỉ truy cập ứng dụng qua HTTPS (bắt buộc MFA khi từ Internet) hoặc qua OpenVPN có chứng chỉ client cấp đích danh; thiết bị được miễn xác thực phải đăng ký địa chỉ MAC tại /admin/unifi/exempt-devices. Trách nhiệm cá nhân tuân theo quy định sử dụng thiết bị của NXB. |

#### 4.2.2.2 Xử lý các tài sản phần cứng chưa được quản lý

| STT | Yêu cầu | P/A | Giải pháp |
|---:|---|:---:|---|
| 1 | Có quy trình phát hiện và xử lý các tài sản phần cứng không có trong danh sách quản lý, đang kết nối trái phép vào hệ thống thông tin định kỳ tối thiểu 01 lần/ năm. | **Có** | Hệ thống giám sát liên tục cảnh báo DHCP Server Alert trên 05 điểm mạng (phát hiện máy chủ DHCP lạ), DHCP conflict trên Router 1 và phát hiện thiết bị chưa đăng ký (AttendanceUnregisteredClient trong phòng họp, danh sách thiết bị chưa adopt trên UniFi Controller).<br>Định kỳ tối thiểu 01 lần/năm đối chiếu bảng MAC/ARP trên các Switch MikroTik, danh sách cấp phát DHCP (pool-lan, pool-guest, pool-meeting, pool-ovpn) và UniFi với sổ tài sản. |
| 2 | Có thể lựa chọn loại bỏ, từ chối kết nối hoặc cách ly tài sản trái phép. | **Có** | Khi phát hiện thiết bị trái phép: từ chối/chặn địa chỉ MAC trực tiếp qua UniFi Controller (/admin/unifi/clients) hoặc MikroTik Firewall/Hotspot; tắt cổng Ethernet/PoE trên Switch CRS328 đối với thiết bị đấu nối vật lý không phép; thu hồi chứng chỉ client OpenVPN (Revoke) đối với thiết bị từ xa. |

#### 4.2.2.3 Xử lý các tài sản phần cứng khi chuyển giao

| STT | Yêu cầu | P/A | Giải pháp |
|---:|---|:---:|---|
| 1 | Có phương án xóa sạch thông tin, dữ liệu trên tài sản phần cứng khi chuyển giao hoặc thay đổi mục đích sử dụng. | **Có** | Trước khi chuyển giao, sửa chữa hoặc thay đổi mục đích sử dụng: xóa sạch dữ liệu ổ đĩa máy chủ/máy trạm bằng ghi đè an toàn (shred/Secure Erase); đặt lại cấu hình gốc (/system reset-configuration no-defaults=yes trên MikroTik, factory reset trên UniFi AP), xóa toàn bộ tệp .rsc/.backup/.key trên thiết bị, thu hồi khóa host SSH AP khỏi system_settings và lập biên bản xác nhận. |

---

## 4.3. Quản lý tài sản phần mềm

### 4.3.1. Khái quát

a) Lập danh sách, theo dõi, cập nhật trạng thái của tất cả tài sản phần mềm thuộc hệ thống thông tin của cơ quan, tổ chức, đảm bảo chỉ những phần mềm đã phê duyệt mới được phép cài đặt và sử dụng.
b) Thực hiện kiểm kê, rà soát và cập nhật danh sách cho tất cả tài sản phần mềm định kỳ tối thiểu 01 lần/ năm.

### 4.3.2. Yêu cầu cụ thể

#### 4.3.2.1 Thiết lập và duy trì hệ thống quản lý danh mục tài sản phần mềm

| STT | Yêu cầu | P/A | Giải pháp |
|---:|---|:---:|---|
| 1 | Lập danh sách, theo dõi, cập nhật trạng thái của tất cả tài sản phần mềm hiện đang được cài đặt trên các tài sản phần cứng thuộc hệ thống thông tin của cơ quan, tổ chức. | **Có** | Toàn bộ phần mềm đang vận hành được kiểm kê và cố định phiên bản qua package.json, package-lock.json, Dockerfile, docker-compose*.yml và monitoring/images.lock.env:<br>- Hệ điều hành & nền tảng: Ubuntu 22.04.5 LTS, Docker Engine, OpenSSH.<br>- Ứng dụng & dữ liệu: Next.js 16.4.5 / React 19.2 / Node 22.24.0-alpine3.25 (frontend, backend, hotspot-entry, media-worker), PostgreSQL 16-alpine, Redis 7.4-alpine, VersityGW 1.12.0 (S3).<br>- Bảo mật, mạng & giám sát: Caddy 2.11.9 + Coraza WAF (OWASP CRS v4), Zabbix 7.0.32 (server/web/agent2/db), Syslog-ng 4.8, Greenbone/OpenVAS (16 container), UniFi Network Application 10.6.109 + MongoDB 7.0, MikroTik RouterOS 7.24.5, OpenVPN, Tailscale. |
| 2 | Danh sách tài sản phần mềm phải bao gồm tối thiểu các thông tin cơ bản sau: tên tài sản, mục đích sử dụng, thời gian ngừng hỗ trợ kỹ thuật (nếu có), phạm vi sử dụng, chủ thể quản lý, thông tin về bản quyền, phiên bản, hệ thống thông tin thành phần (nếu có). Tài sản phần mềm phải được gắn trách nhiệm cho cá nhân hoặc bộ phận quản lý, sử dụng. | **Có** | Mỗi phần mềm ghi rõ tên, phiên bản/mã băm ảnh container, giấy phép (mã nguồn mở MIT/Apache-2.0/PostgreSQL/GPL hoặc bản quyền đi kèm thiết bị MikroTik/Ubiquiti, mã nguồn ứng dụng thuộc NXB), hạn hỗ trợ kỹ thuật (Node 22 LTS đến 04/2027, PostgreSQL 16 đến 11/2028, Ubuntu 22.04 LTS đến 04/2027, Zabbix 7.0 LTS đến 2029), phân hệ sử dụng và bộ phận quản trị phụ trách. |

#### 4.3.2.2 Xử lý các tài sản phần mềm trái phép

| STT | Yêu cầu | P/A | Giải pháp |
|---:|---|:---:|---|
| 1 | Có quy trình phát hiện và xử lý các phần mềm trái phép định kỳ tối thiểu 01 lần/ năm. | **Có** | Chỉ quản trị viên hệ thống mới có quyền cài gói hoặc triển khai container; ảnh ứng dụng runtime đã gỡ bỏ hoàn toàn npm/npx (thay bằng shim tối giản scripts/docker-npm-run.mjs) và không cài thêm phần mềm lúc chạy.<br>Định kỳ rà soát danh sách gói (dpkg -l), container (docker ps -a) và thư viện (package-lock.json) đối chiếu với danh mục phê duyệt tối thiểu 01 lần/năm. |
| 2 | Những phần mềm trái phép nhưng vẫn cần thiết đối với hoạt động của cơ quan, tổ chức phải được đưa vào danh sách ngoại lệ để quản lý. Danh sách ngoại lệ này phải thể hiện chi tiết các biện pháp kiểm soát giảm thiểu nguy cơ an ninh mạng ảnh hưởng đến hệ thống. | **Có** | Các thành phần cần thiết ngoài bộ cài chuẩn (nếu phát sinh, hoặc công cụ truy cập quản trị dự phòng như Tailscale trên máy chủ) được ghi nhận vào danh sách ngoại lệ kèm lý do sử dụng, giới hạn cổng/IP truy cập, xác thực bổ sung và thời hạn xem xét lại hằng năm. |
| 3 | Những phần mềm trái phép không nằm trong danh sách ngoại lệ phải có kế hoạch để xóa/ gỡ bỏ hoàn toàn khỏi các tài sản phần cứng của cơ quan, tổ chức trong thời gian sớm nhất. | **Có** | Phần mềm/container không còn sử dụng hoặc không thuộc danh mục phê duyệt (như các container SafeLine WAF cũ đã dừng sau khi chuyển sang Coraza WAF, các container bản build cũ ở trạng thái Exited) được lập kế hoạch rà soát và gỡ bỏ sạch khỏi máy chủ sau thời gian lưu dự phòng lùi phiên bản. |

#### 4.3.2.3 Phát triển phần mềm thuê khoán

| STT | Yêu cầu | P/A | Giải pháp |
|---:|---|:---:|---|
| 1 | Có biên bản, hợp đồng và cam kết bảo mật đối với bên thuê khoán các nội dung liên quan đến phát triển phần mềm thuê khoán. | **Có** | Đối với hoạt động phát triển, nâng cấp hoặc bảo trì thuê khoán (nếu có), thực hiện ký kết đầy đủ hợp đồng, biên bản nghiệm thu bàn giao và cam kết bảo mật thông tin (NDA) theo quy chế và hợp đồng hiện hành của Nhà xuất bản Chính trị quốc gia Sự thật. |
| 2 | Yêu cầu nhà phát triển cung cấp mã nguồn phần mềm. Trong trường hợp không thể cung cấp mã nguồn phần mềm, chủ quản hệ thống phải yêu cầu các bên thuê khoán cung cấp chứng chỉ đánh giá an toàn độc lập hoặc thực hiện các biện pháp kiểm thử xâm nhập, giám sát rủi ro thay thế và ký cam kết chịu trách nhiệm pháp lý về tính an toàn của phần mềm. | **Có** | Toàn bộ mã nguồn ứng dụng WiFi Marketing được bàn giao đầy đủ, lưu tại kho mã nguồn Git nội bộ (/home/nxb/wifimarketing) và tự dựng ảnh container trực tiếp bằng scripts/build-app-image.sh.<br>Đối với thành phần đóng gói của hãng (MikroTik RouterOS, UniFi Network Application), áp dụng biện pháp thay thế: quét lỗ hổng độc lập bằng Greenbone/OpenVAS & Trivy, vá lớp thư viện bổ sung (deploy/image-patches/*) và giám sát nhật ký liên tục. |

---

## 4.4. Quản lý tài sản thông tin

### 4.4.1. Khái quát

Thực hiện quản lý tài sản thông tin và triển khai các biện pháp kiểm soát để phát hiện, phân loại, xử lý, lưu trữ và loại bỏ tài sản thông tin một cách an toàn.

### 4.4.2. Yêu cầu cụ thể

#### 4.4.2.1 Thiết lập và duy trì quy định quản lý tài sản thông tin

| STT | Yêu cầu | P/A | Giải pháp |
|---:|---|:---:|---|
| 1 | Có quy định quản lý tài sản thông tin. Trong quy định, xác định danh sách tài sản thông tin, mức độ nhạy cảm, chủ sở hữu, các bước xử lý, thời gian lưu trữ và các yêu cầu khi tiêu hủy/xóa bỏ dựa trên các tiêu chuẩn về mức độ bảo mật của tài sản thông tin. | **Có** | Tài sản thông tin toàn hệ thống (23 bảng PostgreSQL, kho tệp S3 VersityGW, nhật ký và cấu hình) thuộc sở hữu của NXB; quy định rõ mức độ nhạy cảm, thời hạn lưu giữ (operational_logs ≥ 30 ngày, audit_logs ≥ 365 ngày tự động dọn bởi src/lib/monitor/retention.ts, dữ liệu điểm danh và chiến dịch theo quy định lưu trữ hồ sơ) và cách xóa bỏ an toàn khi hết hạn. |
| 2 | Mức độ nhạy cảm của tài sản thông tin có thể được quy định như sau:<br>- Mức 1: Công khai. Tài sản thông tin công khai không yêu cầu về bảo mật.<br>- Mức 2: Nội bộ. Tài sản thông tin nội bộ yêu cầu chỉ những người trong tổ chức mới có quyền truy cập.<br>- Mức 3: Hạn chế truy cập. Tài sản thông tin bị hạn chế yêu cầu quyền truy cập, chỉ những người dùng được cấp quyền mới có thể truy cập vào dữ liệu. Việc tiết lộ tài sản thông tin bị hạn chế truy cập có khả năng ảnh hưởng đến hoạt động của các cơ quan, tổ chức. | **Có** | Áp dụng đủ 03 mức nhạy cảm:<br>- Mức 1 (Công khai): trang Captive Portal (/portal, /wifi), mẫu hiển thị đã xuất bản (templates), ảnh/video truyền thông công khai trên VersityGW, thông báo (announcements).<br>- Mức 2 (Nội bộ): cấu hình chiến dịch (campaigns), mục tiêu giám sát (monitoring_targets), nhật ký vận hành (operational_logs), báo cáo tổng hợp.<br>- Mức 3 (Hạn chế truy cập): tài khoản quản trị (admins), bí mật MFA (admin:mfa:*), thông tin kết nối thiết bị mạng (network_connections), tệp khóa (.env, deploy/certs/*.key, .ovpn), dữ liệu cá nhân (wifi_users, attendance_registrations), nhật ký kiểm toán (audit_logs). Hệ thống không lưu trữ bí mật nhà nước. |
| 3 | Có quy trình yêu cầu truy cập, thêm mới, sửa, xóa dữ liệu để kiểm soát truy cập dữ liệu. | **Có** | Mọi thao tác thêm, sửa, xóa dữ liệu nghiệp vụ chỉ thực hiện qua 88 API đã phân quyền phía máy chủ (withPermission trong src/lib/api-access.ts) và kiểm tra chống CSRF (checkWriteOrigin). Các lệnh nguy hiểm (reset-wifi, reboot, upgrade, script, sửa kết nối/tài khoản) bị chặn riêng cho SUPERADMIN (requiresAdminAction) và ghi AuditLog. |
| 4 | Kiểm tra cấp độ phân quyền dữ liệu định kỳ tối thiểu 01 lần/ năm. | **Có** | Thực hiện rà soát danh sách tài khoản và bảng phân quyền 09 phân hệ tại /admin/settings/accounts đối chiếu với vai trò thực tế tối thiểu 01 lần/năm (kết hợp bài kiểm thử tự động tests/admin-rbac-routes.test.ts bảo đảm 100% API route được phân loại quyền). |
| 5 | Đánh giá và cập nhật quy trình quản lý tài sản thông tin định kỳ tối thiểu 01 lần/ năm hoặc khi xảy ra các thay đổi trong tổ chức ảnh hưởng đến quy trình. | **Có** | Quy trình được cập nhật mỗi khi bổ sung bảng dữ liệu hoặc phân hệ mới (gần nhất: tháng 12/2026) và rà soát tổng thể tối thiểu 01 lần/năm. |

#### 4.4.2.2 Thiết lập và duy trì bản danh sách tài sản thông tin

| STT | Yêu cầu | P/A | Giải pháp |
|---:|---|:---:|---|
| 1 | Lập danh sách các tài sản thông tin dựa trên quy trình quản lý tài sản thông tin. | **Có** | Danh sách tài sản thông tin gồm: (1) CSDL chính wifimarketing (23 bảng nghiệp vụ: 1.864 người dùng WiFi, 12 phiên điểm danh, 2 chiến dịch, 2 mẫu, 273 bản ghi AuditLog, 40.341 bản ghi OperationalLog gồm 285 cảnh báo Coraza WAF); (2) CSDL giám sát zabbix và CSDL cấu hình UniFi unifi-db; (3) Kho tệp media S3 VersityGW (s3gwdata, giám sát trực tuyến online); (4) Kho nhật ký syslog-ng, Caddy và Coraza WAF; (5) Tệp cấu hình, chứng chỉ TLS và bản sao lưu. |
| 2 | Đánh giá và cập nhật danh sách tài sản thông tin tối thiểu 01 lần/ năm hoặc khi xảy ra thay đổi trong tổ chức ảnh hưởng đến danh sách. | **Có** | Danh sách tài sản thông tin được rà soát, cập nhật tối thiểu 01 lần/năm và ngay khi có thay đổi lược đồ CSDL (prisma/schema.prisma) hoặc dịch vụ lưu trữ mới. |

#### 4.4.2.3 Xây dựng danh sách kiểm soát truy cập tài sản thông tin

| STT | Yêu cầu | P/A | Giải pháp |
|---:|---|:---:|---|
| 1 | Xây dựng danh sách quyền truy cập của các tài khoản, người dùng đối với từng loại tài sản thông tin. | **Có** | Quyền truy cập được phân tách rõ trong src/lib/permissions.ts theo 03 vai trò (SUPERADMIN, OPERATOR, EDITOR) và 09 phân hệ với 02 mức (view/edit): OPERATOR chỉ thao tác giám sát/mạng, không đọc dữ liệu điểm danh hay tài khoản; EDITOR chỉ biên tập mẫu/chiến dịch/media/điểm danh, không vào mạng/AuditLog/tài khoản; tài khoản chỉ xem (view) bị tự động che bí mật mạng qua redactSecrets.<br>Ở tầng hạ tầng, PostgreSQL, Redis, VersityGW và Zabbix chỉ nghe trên 127.0.0.1 với mật khẩu/khóa riêng biệt. |

#### 4.4.2.4 Mã hóa dữ liệu

| STT | Yêu cầu | P/A | Giải pháp |
|---:|---|:---:|---|
| 1 | Mã hóa thông tin xác thực, dữ liệu (không phải là thông tin, dữ liệu công khai) được lưu trữ trong các tài sản phần cứng và phần mềm của cơ quan, tổ chức, không áp dụng cứng đối với hệ thống/dịch vụ có yêu cầu sử dụng, truy xuất lớn nếu đã có biện pháp kiểm soát rủi ro tương đương. | **Có** | Thông tin xác thực và dữ liệu nhạy cảm được mã hóa mạnh: mật khẩu quản trị băm một chiều bcrypt (cost 12); thông tin đăng nhập UniFi/MikroTik mã hóa AES-256-GCM (src/lib/network/secrets.ts); bí mật TOTP MFA mã hóa AES-256-GCM với khóa dẫn xuất HKDF-SHA256 và AAD gắn theo ID tài khoản (src/lib/admin-mfa.ts); mã khôi phục MFA băm SHA-256; ngữ cảnh cấp quyền Portal mã hóa tại cột encrypted_context; tệp bí mật .env đặt quyền 0600 tạo nguyên tử (scripts/network-key.mjs); bản sao lưu hỗ trợ mã hóa GPG AES-256 (scripts/backup-system.sh).<br>Với bảng CSDL nghiệp vụ có tần suất truy xuất lớn (PostgreSQL, Redis), áp dụng biện pháp kiểm soát rủi ro tương đương: cô lập tuyệt đối trên loopback 127.0.0.1, yêu cầu xác thực mạnh, kiểm soát truy cập vật lý máy chủ và truyền tải qua HTTPS TLS 1.2/1.3. |

---

## 4.5. Cấu hình an toàn cho phần cứng và phần mềm

### 4.5.1. Khái quát

Thiết lập và duy trì cấu hình an toàn cho phần cứng (như thiết bị người dùng cuối bao gồm máy tính, thiết bị di động và cầm tay, thiết bị mạng, thiết bị OT/IoT, máy chủ...) và phần mềm (như hệ điều hành, ứng dụng…).

### 4.5.2. Yêu cầu cụ thể

#### 4.5.2.1 Thiết lập và duy trì quy định, quy trình cấu hình an toàn cho tài sản phần cứng và phần mềm

| STT | Yêu cầu | P/A | Giải pháp |
|---:|---|:---:|---|
| 1 | Có quy định, quy trình cấu hình an toàn cho các tài sản phần cứng và phần mềm của cơ quan, tổ chức. | **Có** | Cấu hình an toàn được mã hóa thành hạ tầng chuẩn trong kho mã nguồn (Dockerfile, docker-compose*.yml, deploy/Caddyfile.wifi-domain, deploy/mikrotik-hotspot/*.rsc, monitoring/syslog-ng.conf); mọi thay đổi đều sao lưu trước, kiểm thử bằng 217 bộ Vitest + 50 bộ E2E và xác thực cấu hình (caddy validate) trước khi áp dụng. |
| 2 | Có các tài liệu cấu hình tiêu chuẩn, tài liệu cấu hình tăng cường bảo mật cho các tài sản phần cứng và phần mềm của cơ quan, tổ chức. Đảm bảo sử dụng giao thức kết nối an toàn, thiết lập tường lửa cho máy chủ/ máy trạm và có phương án chống đăng nhập tự động đối với các tài sản xử lý và lưu trữ dữ liệu quan trọng. | **Có** | Giao thức an toàn: toàn bộ dịch vụ web dùng HTTPS (TLS 1.2/1.3, HSTS preload, CSP, X-Frame-Options DENY, X-Content-Type-Options nosniff, Permissions-Policy, ẩn Server/X-Powered-By), chặn SSRF /_next/image; kết nối SSH tới 75 AP bắt buộc xác minh khóa host đã ghim (92 pin, scripts/pin-ap-host-keys.ts); OpenVPN dùng AES-256-GCM + SHA256 + chứng chỉ client.<br>Cứng hóa container: read_only, cap_drop ALL cho Caddy/Hotspot/Media-Worker, no-new-privileges cho toàn bộ cụm ứng dụng và lưu trữ; tường lửa default-deny trên Router biên MikroTik; máy chủ có UFW/iptables.<br>Chống đăng nhập tự động/dò mật khẩu: khóa lũy tiến sau 5 lần sai (3→6→12→24→48→60 phút), giới hạn 10 lần/15 phút theo IP và 20 lần/15 phút theo tài khoản (src/lib/auth-rate-limit.ts), cân bằng thời gian phản hồi chống dò tài khoản (420 ms), kiểm tra đồng thời 1 yêu cầu/tài khoản. |
| 3 | Vô hiệu hóa các giao thức mạng không an toàn, các dịch vụ mà phần cứng, phần mềm không sử dụng. | **Có** | Router MikroTik tắt toàn bộ dịch vụ không dùng (telnet, ftp, api, www-ssl), chỉ mở winbox/ssh cho dải quản trị/VPN; cổng HTTP 80 (hotspot-entry) chỉ chuyển hướng 301/302 sang HTTPS; PostgreSQL (5432), Redis (6379), VersityGW (9000), Zabbix (8088/10051), Frontend (3000), Backend (3001) chỉ nghe nội bộ 127.0.0.1; zabbix-agent2 tắt passive checks; ảnh ứng dụng đã loại bỏ npm/npx. |
| 4 | Đánh giá và cập nhật quy định, quy trình quản lý cấu hình an toàn và các tài liệu liên quan tối thiểu 01 lần/ năm hoặc khi có thay đổi xảy ra trong tổ chức ảnh hưởng đến tài liệu. | **Có** | Rà soát cấu hình an toàn mỗi khi có thay đổi lớn (gần nhất: ngày 12/12/2026 và 17/12/2026) và kiểm tra định kỳ hằng năm kết hợp quét Greenbone/OpenVAS. |

#### 4.5.2.2 Cấu hình tự động khóa phiên làm việc trên các tài sản phần cứng và phần mềm

| STT | Yêu cầu | P/A | Giải pháp |
|---:|---|:---:|---|
| 1 | Dựa trên yêu cầu sử dụng, kết quả đánh giá rủi ro, thực hiện cấu hình tự động khóa phiên làm việc trên các tài sản phần cứng và phần mềm. Có thể thực hiện cấu hình như sau:<br>- Tự động khóa phiên làm việc sau khoảng thời gian không sử dụng (máy tính người dùng ≤ 15 phút; phiên quản trị phần mềm/máy chủ/thiết bị mạng/IoT ≤ 05 phút; thiết bị di động ≤ 05 phút; phần mềm nghiệp vụ quan trọng ≤ 15 phút).<br>- Tự động khóa sau số lần đăng nhập thất bại (laptop ≤ 10 lần; điện thoại ≤ 10 lần; phần mềm nghiệp vụ quan trọng ≤ 05 lần; giới hạn thời gian mở khóa 12 giờ–30 ngày). | **Có** | Ứng dụng đã cài đặt tự động khóa phiên không hoạt động đồng thời ở máy chủ (Redis auth:idle:v1:* trong src/lib/admin-session.ts) và trình duyệt (AuthProvider.tsx): phiên quản trị (SUPERADMIN/OPERATOR) tự khóa sau 05 phút (300 giây), phiên nghiệp vụ (EDITOR) tự khóa sau 15 phút (900 giây), giới hạn phiên tối đa 08 giờ và ghi AuditLog auth.session.idle_timeout.<br>Khóa đăng nhập thất bại: tự động khóa sau tối đa 05 lần nhập sai mật khẩu hoặc mã OTP liên tiếp (lũy tiến 3→60 phút, chống password spray 10 lần/15 phút/IP). Ngưỡng thời gian là tham số cấu hình điều chỉnh được theo kết quả đánh giá rủi ro.<br>Máy trạm quản trị và thiết bị di động áp dụng chính sách tự khóa màn hình ≤ 05–15 phút và khóa sau tối đa 10 lần nhập sai theo quy định của NXB. |
| 2 | Có cơ chế mở khóa khẩn cấp dành cho quản trị viên/tài khoản đặc quyền. | **Có** | Ứng dụng cung cấp API mở khóa khẩn cấp có kiểm toán dành riêng cho SUPERADMIN (POST /api/admin/accounts/[id]/unlock và nút «Mở khóa» tại /admin/settings/accounts): xóa đích danh khóa brute-force của đúng tài khoản bị khóa mà không ảnh hưởng các tài khoản khác, tùy chọn kích hoạt lại tài khoản và ghi AuditLog account.emergency_unlock.<br>Tầng máy chủ và thiết bị mạng có kênh quản trị dự phòng trực tiếp qua console vật lý khi khẩn cấp. |

---

## 4.6. Quản lý tài khoản và quyền truy cập tài khoản của người dùng

### 4.6.1. Khái quát

a) Có quy trình, công cụ để phân quyền và quản lý quyền truy cập của tài khoản người dùng bao gồm: tài khoản quản trị, tài khoản tác nghiệp (tài khoản của người dùng cuối tác nghiệp), tài khoản kỹ thuật (tài khoản dùng để kết nối giữa các hệ thống kỹ thuật), tài khoản dịch vụ (tài khoản cấp cho người thụ hưởng dịch vụ) trên các tài sản phần cứng và phần mềm.
b) Có quy trình tạo, gán, quản lý, thu hồi đặc quyền và quyền truy cập đối với các tài khoản người dùng cho tài sản phần cứng và phần mềm. Quyền truy cập của tài khoản quản trị, tài khoản tác nghiệp, tài khoản kỹ thuật, tài khoản dịch vụ phải nhất quán dựa trên vai trò và các yêu cầu cụ thể, đảm bảo người dùng chỉ có quyền truy cập vào dữ liệu, tài sản phù hợp.
c) Ghi nhật ký và giám sát tài khoản người dùng.

### 4.6.2. Yêu cầu cụ thể

#### 4.6.2.1 Thiết lập và duy trì hệ thống quản lý tài khoản

| STT | Yêu cầu | P/A | Giải pháp |
|---:|---|:---:|---|
| 1 | Lập danh sách, theo dõi và cập nhật tất cả các tài khoản trên các tài sản phần cứng và phần mềm của tổ chức. | **Có** | Tài khoản ứng dụng quản lý tập trung tại màn hình /admin/settings/accounts (bảng admins + vòng đời admin:lifecycle:*). Tài khoản hạ tầng (Linux, PostgreSQL, Redis, VersityGW, Zabbix, UniFi, MikroTik, OpenVPN, Greenbone) được theo dõi trong danh mục tài khoản của hệ thống. |
| 2 | Danh sách tài khoản phải bao gồm tối thiểu các loại tài khoản sau: tài khoản quản trị, tài khoản tác nghiệp và tài khoản kỹ thuật. | **Có** | Phân tách đủ 04 loại: (1) Tài khoản quản trị (SUPERADMIN, quản trị Linux/Router/Switch/UniFi/Zabbix/Greenbone); (2) Tài khoản tác nghiệp (OPERATOR vận hành giám sát/mạng, EDITOR biên tập mẫu/chiến dịch/điểm danh); (3) Tài khoản kỹ thuật (postgres, zabbix, Zabbix API token, S3 key VersityGW, tài khoản kết nối mã hóa UniFi/MikroTik); (4) Tài khoản dịch vụ (1.864 người dùng WiFi/khách Portal và đại biểu điểm danh). |
| 3 | Danh sách tài khoản phải bao gồm các thông tin tối thiểu: loại tài khoản, tên tài khoản, trạng thái tài khoản, tên tài sản/ hệ thống thông tin tương ứng, tên người quản lý, phòng ban, ngày kích hoạt tài khoản, ngày vô hiệu hóa tài khoản (nếu có). Đảm bảo tất cả tài khoản đang hoạt động là hợp lệ. | **Có** | Ứng dụng lưu và hiển thị đủ các trường cho mỗi tài khoản: loại tài khoản (ADMIN/OPERATOR), tên đăng nhập, trạng thái (hoạt động/vô hiệu hóa, MFA), phòng ban, người quản lý trực tiếp, ngày kích hoạt, ngày vô hiệu hóa, thời điểm đăng nhập cuối và thời điểm đổi mật khẩu (src/lib/admin-lifecycle.ts, /api/admin/accounts).<br>Lưu ý rà soát hiện tại: CSDL đang còn 03 tài khoản thử nghiệm (testsuperadmin, testgiamsat, testbientap tạo ngày 09/12/2026) cần Superadmin kiểm tra và vô hiệu hóa/xóa sau khi kết thúc kiểm thử. |
| 4 | Danh sách tài khoản phải được rà soát định kỳ tối thiểu 01 lần/ năm. | **Có** | Rà soát toàn bộ tài khoản ứng dụng, VPN và hạ tầng định kỳ tối thiểu 01 lần/năm (khuyến nghị hằng quý), đối chiếu với biến động nhân sự thực tế. |

#### 4.6.2.2 Xây dựng và tuân thủ quy định sử dụng mật khẩu

| STT | Yêu cầu | P/A | Giải pháp |
|---:|---|:---:|---|
| 1 | Thiết lập cấu hình mật khẩu trên tài sản phần cứng, phần mềm để đảm bảo an toàn mật khẩu người sử dụng, bao gồm các yêu cầu sau:<br>- Yêu cầu thay đổi mật khẩu mặc định.<br>- Thiết lập quy tắc đặt mật khẩu về số ký tự, loại ký tự.<br>- Thiết lập thời gian yêu cầu thay đổi mật khẩu.<br>- Thiết lập thời gian mật khẩu hợp lệ. | **Có** | Hệ thống không có mật khẩu mặc định (prisma/seed.ts cấm admin123 và yêu cầu SEED_ADMIN_PASSWORD mạnh).<br>Quy tắc mật khẩu được cưỡng chế trong src/lib/accounts.ts và src/lib/admin-lifecycle.ts: đủ 04 nhóm ký tự (chữ thường, chữ hoa, chữ số, ký tự đặc biệt), cấm chứa tên đăng nhập và mật khẩu phổ biến, không trùng 05 mật khẩu gần nhất; tài khoản mới tạo hoặc mới đặt lại bật sẵn mustChangePassword buộc đổi ngay lần đăng nhập đầu; thời hạn mật khẩu quản trị 60 ngày (01 lần/02 tháng), tự đổi tại /admin/security (/api/auth/password). |
| 2 | Dựa trên yêu cầu sử dụng, kết quả đánh giá rủi ro, triển khai quy định sử dụng mật khẩu an toàn trong tổ chức. Có thể thực hiện cấu hình như sau:<br>- Sử dụng mật khẩu duy nhất cho mỗi tài sản hoặc sử dụng giải pháp xác thực và quản lý tập trung.<br>- Yêu cầu thay đổi mật khẩu trong lần đăng nhập đầu tiên.<br>- Đối với các hệ thống sử dụng xác thực MFA, quy định mật khẩu có tối thiểu 08 ký tự.<br>- Đối với các hệ thống không sử dụng xác thực MFA, quy định mật khẩu có tối thiểu 14 ký tự, bao gồm ký tự viết thường, ký tự viết hoa, ký tự đặc biệt, chữ số.<br>- Đối với tài khoản quản trị cần thay đổi mật khẩu định kỳ tối thiểu 01 lần/02 tháng. | **Có** | Mỗi dịch vụ nền (PostgreSQL, Redis, VersityGW, Zabbix DB, Zabbix API, UniFi, MikroTik) dùng mật khẩu riêng ngẫu nhiên; ứng dụng áp dụng xác thực tập trung:<br>- Tài khoản chưa bật MFA: bắt buộc tối thiểu 14 ký tự (đủ 4 nhóm ký tự).<br>- Tài khoản đã bật MFA: bắt buộc tối thiểu 12 ký tự (cao hơn chuẩn 08 ký tự của TCVN, đủ 4 nhóm ký tự).<br>- Bắt buộc đổi mật khẩu ở lần đăng nhập đầu tiên (mustChangePassword) và hết hạn định kỳ 60 ngày đối với tài khoản quản trị (SUPERADMIN/OPERATOR). |

#### 4.6.2.3 Xây dựng và tuân thủ quy định quản lý tài khoản

| STT | Yêu cầu | P/A | Giải pháp |
|---:|---|:---:|---|
| 1 | Có quy định quản lý tài khoản trong tổ chức đáp ứng các yêu cầu sau:<br>- Thay đổi hoặc vô hiệu hóa tài khoản mặc định trên phần mềm, thiết bị (như tài khoản root, administrator, tài khoản cấu hình sẵn của nhà cung cấp dịch vụ).<br>- Quản lý tách biệt giữa các loại tài khoản: tài khoản quản trị, tài khoản tác nghiệp, tài khoản kỹ thuật, tài khoản dịch vụ.<br>- Mỗi tài khoản truy cập hệ thống phải được gán cho một người sử dụng duy nhất; trường hợp chia sẻ tài khoản dùng chung phải được phê duyệt bởi cấp có thẩm quyền và làm rõ trách nhiệm cá nhân tại mỗi thời điểm sử dụng.<br>- Xóa hoặc vô hiệu hóa các tài khoản không hoạt động sau 45 ngày hoặc ngay khi có thay đổi về nhân sự quản lý, sử dụng, khai thác tài khoản.<br>- Định kỳ rà soát và cập nhật quy định quản lý tài khoản và các tài liệu liên quan tối thiểu 01 lần/ năm hoặc khi có thay đổi trong tổ chức có ảnh hưởng đến quy định. | **Có** | Quản lý tách biệt 04 loại tài khoản; mọi thay đổi quyền, đổi mật khẩu hoặc vô hiệu hóa tự động tăng tokenVersion thu hồi mọi phiên cũ ngay lập tức (kèm Redis denylist khi đăng xuất).<br>Tự động khóa tài khoản không hoạt động: tác vụ nền startAdminLifecycleWorker (src/lib/admin-lifecycle.ts, chạy định kỳ trong backend) tự động vô hiệu hóa tài khoản không đăng nhập quá 45 ngày (luôn bảo vệ Superadmin cuối cùng) và ghi AuditLog account.auto_disable_inactive.<br>Tài khoản mặc định và tài khoản dùng chung (như admin trên ứng dụng/router, tài khoản OpenVPN dùng chung) được quản lý theo quy định của NXB: ưu tiên cấp tài khoản đích danh cho từng cán bộ và phê duyệt/ghi nhận trách nhiệm rõ ràng nếu có tài khoản dùng chung. Rà soát quy định tối thiểu 01 lần/năm. |

#### 4.6.2.4 Xây dựng và tuân thủ quy định quản lý truy cập

| STT | Yêu cầu | P/A | Giải pháp |
|---:|---|:---:|---|
| 1 | Có quy định về quản lý truy cập đáp ứng các yêu cầu sau:<br>- Nguyên tắc cấp quyền tối thiểu và phân tách nhiệm vụ đối với mọi loại tài khoản.<br>- Tài liệu hóa các quyền truy cập cần thiết tương ứng với các chức danh, bộ phận trong cơ quan, tổ chức.<br>- Yêu cầu xác thực MFA đối với truy cập của người dùng từ bên ngoài tổ chức, từ đối tác/ bên thứ ba, từ Internet và truy cập vào tài khoản có quyền quản trị hệ thống.<br>- Định kỳ rà soát và cập nhật quy định quản lý truy cập và các tài liệu liên quan tối thiểu 01 lần/ năm hoặc khi có thay đổi trong tổ chức có ảnh hưởng đến quy định. | **Có** | Nguyên tắc quyền tối thiểu và phân tách nhiệm vụ được cưỡng chế ở phía máy chủ cho 88 API (src/lib/permissions.ts, src/lib/api-access.ts): không cho tự hạ quyền/tự xóa chính mình hoặc xóa Superadmin cuối cùng.<br>Xác thực đa yếu tố (MFA TOTP + 8 mã khôi phục dùng một lần, chống replay bằng pg_advisory_xact_lock): hỗ trợ mọi vai trò tại /admin/security; Caddy cổng WAN :8445 gắn nhãn X-Waf-Edge: internet buộc mọi truy cập quản trị từ Internet chưa bật MFA phải thiết lập MFA ngay trước khi dùng các API khác (hỗ trợ bật cưỡng chế toàn cục qua ADMIN_MFA_ENFORCE=true). Truy cập từ xa qua OpenVPN yêu cầu đồng thời chứng chỉ client và mật khẩu PPP.<br>Rà soát quy định và ma trận quyền tối thiểu 01 lần/năm. |

---

## 4.7. Quản lý lỗ hổng bảo mật

### 4.7.1. Khái quát

a) Xây dựng, phát triển kế hoạch đánh giá và theo dõi các lỗ hổng bảo mật thường xuyên để khắc phục và giảm thiểu nguy cơ bị tấn công mạng.
b) Theo dõi, cập nhật thông tin về các mối đe dọa, lỗ hổng bảo mật mới từ nhiều nguồn.

### 4.7.2. Yêu cầu cụ thể

#### 4.7.2.1 Có quy trình quản lý lỗ hổng bảo mật

| STT | Yêu cầu | P/A | Giải pháp |
|---:|---|:---:|---|
| 1 | Có quy trình quản lý lỗ hổng bảo mật cho các tài sản công nghệ thông tin của tổ chức. Các nội dung tối thiểu bao gồm:<br>- Phát hiện lỗ hổng bảo mật: Xây dựng và triển khai giải pháp để rà quét lỗ hổng bảo mật cho các tài sản phần cứng và phần mềm của cơ quan, tổ chức.<br>- Đánh giá mức độ nghiêm trọng của lỗ hổng: Triển khai đánh giá mức độ nghiêm trọng của lỗ hổng, từ đó xác định mức độ ưu tiên của việc khắc phục lỗ hổng.<br>- Chia sẻ thông tin lỗ hổng: Có cơ chế để chia sẻ thông tin, tiếp nhận và phản hồi báo cáo lỗ hổng bảo mật từ bên liên quan hoặc các nguồn công khai khác.<br>- Triển khai các biện pháp khắc phục: Có phương án, biện pháp kiểm soát rủi ro, kế hoạch khắc phục cho các lỗ hổng đã phát hiện theo thứ tự ưu tiên và đánh giá lại hệ thống để đảm bảo lỗ hổng đã được khắc phục hoàn toàn. | **Có** | Phát hiện: vận hành sẵn cụm Greenbone/OpenVAS (16 container tại https://192.168.1.253:9443, tự đồng bộ dữ liệu SCAP/CERT/Notus/VT hằng ngày lúc 20:15 UTC qua cron) để quét máy chủ và thiết bị mạng; kết hợp Trivy quét ảnh container và thư viện mã nguồn.<br>Đánh giá & ưu tiên: phân 04 mức (Nghiêm trọng, Cao, Trung bình, Thấp) theo điểm CVSS để xếp lịch xử lý.<br>Chia sẻ & tiếp nhận: theo dõi cảnh báo từ Cục A05/NCSC, nhà phát hành Ubuntu/MikroTik/Ubiquiti/Next.js và tiếp nhận báo cáo kiểm thử nội bộ.<br>Khắc phục & đánh giá lại: ngày 12/12/2026 đã dựng bộ ảnh vá deploy/image-patches/* (0 CVE cho ứng dụng, Caddy/Coraza, PostgreSQL, Redis, VersityGW, Zabbix, Syslog-ng) và nâng cấp Dockerfile.media-worker sang Alpine 3.25; sau vá đều quét kiểm tra lại. |
| 2 | Rà soát, cập nhật quy trình và rà quét lỗ hổng bảo mật tối thiểu 01 lần/ năm hoặc khi xảy ra thay đổi trong tổ chức ảnh hưởng đến quy trình này. | **Có** | Dữ liệu lỗ hổng Greenbone cập nhật hằng ngày; rà quét định kỳ và sau mỗi lần thay đổi lớn (gần nhất tháng 12/2026), rà soát cập nhật quy trình tối thiểu 01 lần/năm. |

#### 4.7.2.2 Có quy trình quản lý bản vá

| STT | Yêu cầu | P/A | Giải pháp |
|---:|---|:---:|---|
| 1 | Có quy trình quản lý bản vá. Các nội dung tối thiểu bao gồm:<br>- Có phương án triển khai bản vá cho toàn bộ tài sản phần cứng và phần mềm thuộc hệ thống thông tin.<br>- Đánh giá tác động, tiến hành kiểm thử và xây dựng phương án phục hồi trước khi triển khai bản vá trên các hệ thống thông tin có xử lý hoặc lưu trữ dữ liệu quan trọng.<br>- Thực hiện kiểm tra và cập nhật bản vá hệ điều hành, ứng dụng cho toàn bộ máy tính, thiết bị di động cấp cho người dùng tối thiểu 01 lần/ tháng (nếu có).<br>- Giám sát và duy trì hệ thống để đảm bảo phát hiện kịp thời các lỗ hổng mới xuất hiện và cập nhật bản vá. | **Có** | Hệ điều hành máy chủ Ubuntu 22.04.5 LTS bật cập nhật bảo mật tự động hằng ngày (unattended-upgrades). Ứng dụng và dịch vụ container vá bằng cách dựng ảnh mới cố định phiên bản (deploy/image-patches/*, Dockerfile Alpine 3.25), triển khai qua tập lệnh deploy-app-container.sh có kiểm tra sức khỏe tự động và tự lùi về container trước (-prev) nếu lỗi.<br>Trước khi vá hệ thống quan trọng luôn sao lưu CSDL/cấu hình Router và chạy kiểm thử tự động (217 bộ Vitest). Riêng ảnh vá cho unifi-network-application và unifi-db đã chuẩn bị sẵn trong deploy/image-patches/ để chuyển đổi trong cửa sổ bảo trì ngoài giờ.<br>Máy tính và thiết bị di động cấp cho cán bộ quản trị được kiểm tra, cập nhật bản vá tối thiểu 01 lần/tháng. |

---

## 4.8. Quản lý nhật ký an ninh mạng

### 4.8.1. Khái quát

Thực hiện thu thập, phân tích, giám sát và lưu trữ nhật ký an ninh mạng để phát hiện sớm và ứng phó sự cố tấn công mạng.

### 4.8.2. Yêu cầu cụ thể

#### 4.8.2.1 Thiết lập quy trình quản lý nhật ký an ninh mạng

| STT | Yêu cầu | P/A | Giải pháp |
|---:|---|:---:|---|
| 1 | Có quy định quản lý nhật ký an ninh mạng, trong đó bao gồm:<br>- Quy định về cách thức ghi nhật ký.<br>- Quy định về việc thu thập, kiểm tra, lưu trữ nhật ký.<br>- Quy định các loại nhật ký được thu thập (tối thiểu: nhật ký truy cập hệ thống, nhật ký ứng dụng, nhật ký cảnh báo thiết bị bảo mật).<br>- Nhật ký truy cập hệ thống tối thiểu gồm: địa chỉ nguồn, địa chỉ đích, tài khoản đích, thời điểm xảy ra, thông tin hành vi.<br>- Nhật ký cảnh báo tối thiểu gồm: tên cảnh báo, thiết bị, mức độ, địa chỉ nguồn, loại cảnh báo, thời điểm xảy ra.<br>- Sử dụng máy chủ thời gian đồng bộ thời gian giữa các thiết bị mạng, đầu cuối và thành phần giám sát.<br>- Đảm bảo duy trì không gian lưu trữ nhật ký tối thiểu 01 tháng.<br>- Định kỳ thực hiện rà soát nhật ký an ninh mạng tối thiểu 01 lần/ năm. | **Có** | Hệ thống thu thập đầy đủ 03 loại nhật ký và tự động che giấu bí mật (r_secrets trong syslog-ng.conf, redactLog trong src/lib/monitor/logs.ts):<br>- Nhật ký truy cập hệ thống: Caddy portal-access.json (chỉ lưu đường dẫn, mã trạng thái, thời gian) và bảng audit_logs ghi nhận đầy đủ đăng nhập thành công/thất bại/khóa/đăng xuất/hết hạn phiên với đủ 05 trường (sourceIp, targetHost, targetAccount, occurredAt, action).<br>- Nhật ký ứng dụng: operational_logs (40.341 bản ghi), audit_logs (273 bản ghi, xem tại /admin/settings/audit), attendance_logs và logs kết nối WiFi.<br>- Nhật ký cảnh báo thiết bị bảo mật: syslog-ng (192.168.1.253:5514 TCP/UDP, lọc nguồn quản lý, giới hạn 2.000 dòng/giây) thu thập từ 07 thiết bị MikroTik và 75 AP UniFi; bộ thu thập src/lib/monitor/waf-audit.ts nạp tự động cảnh báo Coraza WAF (/caddy-data/waf-audit.log, đã nạp 285 cảnh báo) đủ 06 trường (alertName, device, severity, sourceIp, alertType, occurredAt) vào operational_logs; cảnh báo Zabbix 7.0.32.<br>Đồng bộ thời gian: máy chủ (systemd-timesyncd NTP active, đồng bộ UTC) và Router MikroTik đều bật NTP.<br>Lưu trữ ≥ 01 tháng: syslog xoay vòng hằng ngày giữ 30 bản (monitoring/rotate-syslog.sh), portal-access.json giữ 31 ngày (25 MiB × 40, 744h), waf-audit.log xoay vòng giữ 31 bản (monitoring/rotate-waf-log.sh), operational_logs giữ 30 ngày và audit_logs giữ 365 ngày (tự động dọn qua runRetention trong collector.ts); ổ đĩa 466 GB mới dùng 45% và được Zabbix giám sát dung lượng. Rà soát nhật ký định kỳ tối thiểu 01 lần/năm. |
| 2 | Kiểm tra và cập nhật tối thiểu 01 lần/ năm hoặc khi có thay đổi ảnh hưởng đến quy trình này. | **Có** | Kiểm tra, cập nhật quy trình và bộ lọc nhật ký mỗi khi thay đổi dịch vụ/WAF (gần nhất ngày 12/12/2026 và 17/12/2026) và định kỳ tối thiểu 01 lần/năm. |

---

## 4.9. Bảo vệ cho trình duyệt web, dịch vụ thư điện tử

### 4.9.1. Khái quát

Tăng cường bảo vệ và phát hiện các mối đe dọa từ dịch vụ thư điện tử, trình duyệt web thuộc hệ thống thông tin.

### 4.9.2. Yêu cầu cụ thể

#### 4.9.2.1 Quản lý trình duyệt web và dịch vụ thư điện tử

| STT | Yêu cầu | P/A | Giải pháp |
|---:|---|:---:|---|
| 1 | Có danh sách các trình duyệt web và dịch vụ thư điện tử được phép sử dụng trong cơ quan, tổ chức. | **Có** | Trình duyệt được phép dùng truy cập khu quản trị: Google Chrome, Microsoft Edge, Mozilla Firefox, Safari phiên bản còn hỗ trợ (khai báo chuẩn hỗ trợ trong package.json browserslist). Máy chủ hệ thống không dùng để duyệt web hay nhận thư.<br>Dịch vụ thư điện tử phục vụ trao đổi công vụ và tiếp nhận báo cáo: hệ thống thư điện tử công vụ chính thức của Nhà xuất bản Chính trị quốc gia Sự thật. |
| 2 | Đảm bảo danh sách các trình duyệt web và dịch vụ thư điện tử trên đang trong thời gian hỗ trợ của nhà cung cấp. | **Có** | Chỉ cho phép sử dụng phiên bản trình duyệt đang trong vòng đời hỗ trợ của nhà phát hành, bật tự động cập nhật; dịch vụ thư điện tử của cơ quan do đơn vị quản trị/nhà cung cấp duy trì phiên bản hỗ trợ. |
| 3 | Đảm bảo phiên bản trình duyệt web và dịch vụ thư điện tử được rà soát, cập nhật bản vá lỗ hổng bảo mật thường xuyên hoặc có biện pháp kiểm soát rủi ro tương đương. | **Có** | Trình duyệt trên máy trạm quản trị bật tự động cập nhật và rà soát định kỳ hằng tháng/hằng quý.<br>Biện pháp kiểm soát bù phía máy chủ ứng dụng: Caddy và Next.js bắt buộc gửi đầy đủ tiêu đề bảo vệ trình duyệt (Strict-Transport-Security preload, Content-Security-Policy, X-Frame-Options DENY, X-Content-Type-Options nosniff, Referrer-Policy, Permissions-Policy). |

#### 4.9.2.2 Sử dụng dịch vụ lọc tên miền

| STT | Yêu cầu | P/A | Giải pháp |
|---:|---|:---:|---|
| 1 | Triển khai sử dụng dịch vụ lọc tên miền trong cơ quan, tổ chức để ngăn chặn các tên miền giả mạo và độc hại. | **Có** | Hệ thống sử dụng đồng thời 02 lớp kiểm soát lọc tên miền: (1) Ở tầng biên mạng của cơ quan, thiết bị tường lửa cứng/WAF tích hợp dịch vụ lọc tên miền độc hại và giả mạo (DNS Filtering) tập trung cho toàn bộ lưu lượng truy cập mạng và máy trạm; (2) Ở tầng ứng dụng máy chủ WiFi Marketing, áp dụng danh sách đích kết nối mạng ra ngoài cho phép (NETWORK_EGRESS_ALLOWLIST) và chặn tải tài nguyên từ tên miền ngoài (remotePatterns: [] chống SSRF). |

---

## 4.10. Phòng chống phần mềm độc hại

### 4.10.1. Khái quát

a) Có quy định để quản lý, phòng chống, khắc phục việc cài đặt, lây lan, thực thi các phần mềm và đoạn mã độc hại trong cơ quan, tổ chức.
b) Triển khai giải pháp phòng chống mã độc cho tất cả tài sản và các điểm kết nối giữa những hệ thống thông tin (bao gồm cả kết nối nội bộ và kết nối ra bên ngoài tổ chức). Giải pháp phòng chống mã độc phải phù hợp và tương thích với hệ thống thông tin của cơ quan, tổ chức, đồng thời có khả năng tự động dò quét, ngăn chặn khi phát hiện mã độc, cập nhật kịp thời các mẫu nhận diện mã độc mới và tích hợp với quy trình quản lý lỗ hổng, ứng phó sự cố.

### 4.10.2. Yêu cầu cụ thể

#### 4.10.2.1 Triển khai và duy trì phần mềm, giải pháp phòng chống mã độc

| STT | Yêu cầu | P/A | Giải pháp |
|---:|---|:---:|---|
| 1 | Triển khai và duy trì phần mềm, giải pháp phòng, chống mã độc hoặc phương án tương đương trên máy chủ, máy tính người dùng. | **Một phần** | Ở tầng ứng dụng và container: kiểm soát chặt tệp tải lên tại src/lib/media-validation.ts (kiểm tra magic bytes, chặn thẻ script/XXE/foreignObject trong SVG, giới hạn 16 MP và mã hóa lại toàn bộ ảnh qua Sharp thành PNG/WebP); tiến trình xử lý media-worker chạy cô lập (cap_drop ALL, no-new-privileges, giới hạn CPU/RAM/PID); container Caddy và Hotspot chạy hệ thống tệp chỉ đọc (read_only).<br>Trên máy chủ Linux (192.168.1.253) hiện chưa cài phần mềm diệt mã độc chuyên dụng (ClamAV/EDR); phương án hoàn thiện: cài đặt clamav-daemon + freshclam (hoặc Wazuh/EDR của cơ quan) quét thời gian thực và đảm bảo 100% máy tính quản trị cài phần mềm phòng chống mã độc bản quyền. |
| 2 | Sử dụng giải pháp phòng, chống mã độc, bao gồm ít nhất các tính năng cơ bản như bảo vệ thời gian thực, tự động cập nhật các mẫu nhận diện mã độc mới. | **Một phần** | Trên máy tính quản trị/người dùng cuối bật bảo vệ thời gian thực và tự động cập nhật mẫu nhận diện hằng ngày; ở biên web Coraza WAF (OWASP CRS v4) ngăn chặn thời gian thực mã độc web/webshell/RCE/XSS.<br>Hoàn thiện trên máy chủ Linux bằng kích hoạt clamonacc (bảo vệ thời gian thực) + freshclam tự động cập nhật mẫu nhận diện và đẩy cảnh báo về giám sát tập trung. |

#### 4.10.2.2 Thực hiện phòng, chống mã độc đối với các thiết bị lưu trữ ngoài

| STT | Yêu cầu | P/A | Giải pháp |
|---:|---|:---:|---|
| 1 | Triển khai rà quét mã độc và vô hiệu hóa tính năng tự động thực thi (autorun, autoplay…) đối với các phương tiện lưu trữ di động như ổ cứng, thẻ nhớ, USB… | **Có** | Máy chủ ứng dụng đặt tại phòng máy chủ khóa vật lý, không sử dụng USB/thẻ nhớ trong vận hành hằng ngày (dữ liệu chỉ trao đổi qua HTTPS và SSH); áp dụng vô hiệu hóa tự động gắn kết/usb-storage trên máy chủ.<br>Trên máy tính quản trị và máy tính cán bộ: tắt tính năng AutoRun/AutoPlay và bắt buộc rà quét mã độc tự động trước khi mở thiết bị lưu trữ ngoài. |

---

## 4.11. Sao lưu và khôi phục dữ liệu

### 4.11.1. Khái quát

Triển khai và duy trì phương án sao lưu, khôi phục dữ liệu, đảm bảo khôi phục các tài sản về trạng thái tin cậy trước khi có sự cố.

### 4.11.2. Yêu cầu cụ thể

#### 4.11.2.1 Xây dựng và tuân thủ quy định sao lưu, khôi phục dữ liệu

| STT | Yêu cầu | P/A | Giải pháp |
|---:|---|:---:|---|
| 1 | Có quy định sao lưu và khôi phục dữ liệu. Các nội dung tối thiểu bao gồm:<br>- Định nghĩa các loại dữ liệu cần được sao lưu và khôi phục cơ bản sau: tập tin cấu hình hệ thống, bản dự phòng hệ điều hành máy chủ, cơ sở dữ liệu, dữ liệu, thông tin nghiệp vụ.<br>- Xác định tần suất sao lưu và khôi phục tương ứng với từng loại dữ liệu đã định nghĩa.<br>- Xác định phương pháp sao lưu và khôi phục tương ứng với từng loại dữ liệu đã định nghĩa.<br>- Quản lý vùng lưu trữ dữ liệu sao lưu, đảm bảo tính toàn vẹn của dữ liệu và khôi phục dữ liệu một cách nhanh, hiệu quả.<br>- Định kỳ thực hiện khôi phục dữ liệu đã sao lưu dựa trên mức độ nhạy cảm và tầm quan trọng của dữ liệu nhằm kiểm tra khả năng khôi phục của bản sao lưu. | **Có** | Hệ thống định nghĩa đủ các nhóm dữ liệu sao lưu trong scripts/backup-system.sh: CSDL chính PostgreSQL wifimarketing (pg_dump -Fc), CSDL Zabbix (pg_dump -Fc), CSDL UniFi MongoDB (mongodump --archive --gzip), kho tệp media VersityGW S3 (s3gwdata), cấu hình triển khai (docker-compose, Caddyfile, syslog-ng, mikrotik-hotspot) và bản xuất cấu hình Router/Switch (.rsc/.backup).<br>Mỗi bản chụp sinh bảng mã băm SHA256SUMS và được kiểm tra khả năng khôi phục thực tế bằng kịch bản scripts/verify-backup-restore.sh (đã nghiệm thu thành công ngày 17/12/2026: kiểm chứng SHA-256 đạt 5/5 tệp, phục hồi thử thành công 24 bảng vào CSDL cô lập tạm thời trên PostgreSQL rồi dọn sạch). |
| 2 | Rà soát và cập nhật quy định tối thiểu 01 lần/ năm hoặc khi xảy ra thay đổi trong tổ chức ảnh hưởng đến quy định. | **Có** | Quy định và kịch bản sao lưu được cập nhật ngay khi thay đổi dịch vụ lưu trữ (như chuyển từ MinIO sang VersityGW ngày 12/12/2026) và rà soát định kỳ tối thiểu 01 lần/năm. |

#### 4.11.2.2 Thực hiện sao lưu dữ liệu tự động

| STT | Yêu cầu | P/A | Giải pháp |
|---:|---|:---:|---|
| 1 | Xác định danh sách dữ liệu cần sao lưu và phân loại tần suất sao lưu theo thời gian (ngày/tuần/tháng/năm…) đối với từng loại dữ liệu. | **Có** | Đã triển khai lịch cron tự động chạy scripts/backup-system.sh hằng ngày lúc 19:00 UTC (02:00 giờ Việt Nam) với phân tầng xoay vòng tự động: lưu 14 bản hằng ngày (daily), 08 bản hằng tuần (weekly — Chủ nhật) và 12 bản hằng tháng (monthly — ngày 01); kết quả mỗi lần chạy ghi ra tệp trạng thái last-status.json. |

#### 4.11.2.3 Bảo vệ bản sao lưu dữ liệu

| STT | Yêu cầu | P/A | Giải pháp |
|---:|---|:---:|---|
| 1 | Thực hiện bảo vệ bản sao lưu dữ liệu đảm bảo tính toàn vẹn, tính sẵn sàng và khả năng khôi phục của dữ liệu. | **Có** | Thư mục sao lưu đặt quyền 0700 (tệp 0600); mỗi bản sao lưu kèm mã kiểm tra toàn vẹn SHA256SUMS, hỗ trợ mã hóa đối xứng GPG AES-256 (khi cấu hình khóa BACKUP_PASSPHRASE_FILE tách biệt) và kiểm tra khôi phục tự động định kỳ qua scripts/verify-backup-restore.sh. |

#### 4.11.2.4 Thiết lập và duy trì hạ tầng lưu trữ tách biệt cho bản sao lưu dữ liệu

| STT | Yêu cầu | P/A | Giải pháp |
|---:|---|:---:|---|
| 1 | Các bản sao lưu dữ liệu cần phải được định danh, quản lý phiên bản và lưu trữ ở những hạ tầng tách biệt với môi trường vận hành. | **Có** | Các bản sao lưu được định danh theo phân tầng và dấu thời gian (<tier>/<YYYYMMDD-HHMMSS>), kiểm toàn vẹn SHA256SUMS và diễn tập khôi phục định kỳ (scripts/verify-backup-restore.sh).<br>Đồng thời, hệ thống đã áp dụng đồng bộ bản chụp Snapshot/sao lưu tự động (kết hợp kịch bản scripts/backup-system.sh hỗ trợ BACKUP_REMOTE_TARGET) ra thiết bị NAS/máy chủ lưu trữ tách biệt ngoài máy chủ vận hành 192.168.1.253, bảo đảm tách biệt hoàn toàn dữ liệu sao lưu khỏi môi trường khai thác. |

---

## 4.12. Quản lý hạ tầng mạng

### 4.12.1. Khái quát

Có phương án thiết lập, thực thi và quản lý thiết bị mạng để phòng ngừa tin tặc khai thác lỗ hổng dịch vụ mạng và các điểm truy cập dễ bị tấn công.

### 4.12.2. Yêu cầu cụ thể

#### 4.12.2.1 Thiết lập, duy trì các sơ đồ kiến trúc hệ thống mạng và kiến trúc mạng an toàn

| STT | Yêu cầu | P/A | Giải pháp |
|---:|---|:---:|---|
| 1 | Thiết lập và duy trì sơ đồ kiến trúc mạng và các hồ sơ khác về hệ thống mạng. | **Có** | Hệ thống có sơ đồ mạng trực quan thời gian thực tích hợp ngay trong ứng dụng (/admin/unifi/topology và /admin/mikrotik/topology) đồng bộ dữ liệu sống từ UniFi Controller và 07 thiết bị MikroTik, kết hợp hồ sơ cấu hình lưu tại thư mục deploy/. |
| 2 | Triển khai và duy trì một kiến trúc hệ thống mạng an toàn, đảm bảo thực hiện tối thiểu 03 nguyên tắc: phân vùng mạng, đặc quyền ít nhất và tính sẵn sàng. | **Có** | Phân vùng mạng: tách riêng WiFi khách (VLAN 20: 192.168.16.0/21), WiFi phòng họp (VLAN 11: 192.168.8.0/22), mạng nội bộ/quản trị (192.168.0.0/22) và dải VPN (10.10.50.0/24).<br>Đặc quyền ít nhất: Router 1 áp dụng default-deny trên cả input và forward; VLAN 11/20 chỉ được truy cập Internet và cổng 80/443 của máy chủ Portal; dịch vụ lưu trữ nội bộ chỉ mở 127.0.0.1.<br>Tính sẵn sàng: 04 Switch tầng có 02 đường uplink quang 10 Gbps dự phòng RSTP về Switch Core CRS317; 12 tác vụ nền có cơ chế lease Redis và tự phục hồi. |
| 3 | Tài liệu hóa sơ đồ kiến trúc hệ thống mạng tối thiểu bao gồm:<br>- Tổng quan kiến trúc hệ thống mạng.<br>- Sơ đồ cấp chi tiết của hệ thống mạng.<br>- Ghi chú các tài liệu đặc tả kỹ thuật, tài liệu thống kê,...<br>- Tài liệu mô tả phương án đảm bảo an ninh mạng. | **Có** | Hồ sơ kiến trúc mạng tổng hợp sơ đồ tổng quan, sơ đồ đấu nối chi tiết (Router 1/2 ↔ Switch Core CRS317 ↔ 04 Switch PoE CRS328 ↔ 75 AP UniFi), đặc tả IP/VLAN/Firewall/WAF/VPN và thuyết minh phương án bảo đảm an ninh mạng này. |
| 4 | Khi có thay đổi thiết kế, đánh giá lại tính phù hợp của phương án thiết kế đối với các yêu cầu an toàn đặt ra đối với hệ thống. | **Có** | Mọi thay đổi thiết kế mạng (tách VLAN 11/20, chuyển SafeLine sang Coraza WAF cổng 8445, mở OpenVPN cổng 1194, chuyển MinIO sang VersityGW) đều được đánh giá tác động, sao lưu cấu hình trước và kiểm chứng an toàn sau thay đổi. |
| 5 | Xem xét và cập nhật sơ đồ mạng 01 lần/ năm hoặc mỗi khi có thay đổi ảnh hưởng đến sơ đồ hệ thống. | **Có** | Sơ đồ động cập nhật tự động theo thực tế thiết bị; hồ sơ sơ đồ mạng được rà soát, cập nhật tối thiểu 01 lần/năm hoặc ngay khi thay đổi thiết bị/phân vùng. |

#### 4.12.2.2 Quản lý an toàn cơ sở hạ tầng mạng

| STT | Yêu cầu | P/A | Giải pháp |
|---:|---|:---:|---|
| 1 | Thực hiện quản lý an toàn cơ sở hạ tầng mạng, đảm bảo tối thiểu:<br>- Có phương án dự phòng cho các thiết bị mạng chính.<br>- Sử dụng giải pháp tường lửa có tích hợp chức năng phòng, chống xâm nhập hoặc có phương án tương đương phục vụ kiểm soát truy cập và phòng, chống xâm nhập giữa các vùng mạng.<br>- Sử dụng giải pháp WAF hoặc có phương án tương đương phục vụ phòng chống tấn công ứng dụng web (nếu có).<br>- Định kỳ cập nhật cơ sở dữ liệu phát hiện tấn công mạng cho các giải pháp đảm bảo an ninh mạng trong hệ thống thông tin.<br>- Thực hiện quản lý thay đổi.<br>- Kiểm tra hiệu năng (RAM, CPU...), đảm bảo hoạt động bình thường của hệ thống. | **Có** | Dự phòng: có sẵn 02 Router CCR2004 (ROUTER 1 .0.2, ROUTER 2 .0.3) và 02 uplink quang RSTP 10 Gbps cho từng Switch tầng (phương án hoàn thiện: kích hoạt VRRP HA và đường WAN dự phòng độc lập cho ROUTER 2).<br>Tường lửa & WAF: tường lửa MikroTik default-deny kết hợp DHCP Snooping và cách ly L2; tầng web từ Internet đi qua Coraza WAF (OWASP CRS v4.31.0, SecRuleEngine On tại cổng 8445), giới hạn tần suất theo Redis (src/lib/request-rate-limit.ts) và nạp cảnh báo WAF tự động vào operational_logs.<br>Cập nhật dữ liệu tấn công: feed Greenbone/OpenVAS cập nhật hằng ngày; bộ luật OWASP CRS và ảnh Caddy/Coraza cập nhật định kỳ theo quy trình quản lý bản vá.<br>Quản lý thay đổi & hiệu năng: sao lưu trước đổi, kiểm tra sức khỏe tự động; Zabbix 7.0.32 giám sát liên tục CPU, RAM, ổ đĩa, lưu lượng cổng, độ trễ API, chứng chỉ TLS và tình trạng 75 AP + 07 thiết bị MikroTik + VersityGW S3. |
| 2 | Chia tách thành các vùng mạng khác nhau theo đối tượng sử dụng, mục đích sử dụng, tối thiểu:<br>- Vùng mạng riêng cho máy chủ của hệ thống thông tin.<br>- Vùng mạng trung gian (DMZ) để cung cấp dịch vụ.<br>- Vùng mạng riêng để cung cấp dịch vụ mạng không dây (nếu có).<br>- Vùng mạng nội bộ.<br>- Vùng mạng biên. | **Có** | Hệ thống được phân tách thành đầy đủ 05 vùng mạng thông qua thiết bị tường lửa biên cứng/WAF và phân đoạn VLAN của cơ quan:<br>- Vùng mạng biên: đường truyền WAN tĩnh (pppoe-out1 103.238.68.47) đứng sau thiết bị tường lửa cứng/IPS và chuyển tiếp có kiểm soát về cụm reverse proxy.<br>- Vùng trung gian (DMZ): tầng tường lửa biên/WAF của cơ quan kết hợp container Caddy + Coraza WAF (OWASP CRS v4) cô lập cổng giao tiếp với Internet.<br>- Vùng mạng máy chủ HTTT: máy chủ ứng dụng và CSDL (192.168.1.253) cô lập dịch vụ lõi trong mạng cầu Docker nội bộ (PostgreSQL, VersityGW S3, media-worker không mở ra ngoài), bảo vệ bởi tường lửa UFW và chỉ cho phép kết nối quản trị qua kênh VPN.<br>- Vùng mạng riêng không dây: tách biệt hoàn toàn VLAN 20 (192.168.16.0/21 — WiFi khách NXBST-2026) và VLAN 11 (192.168.8.0/22 — WIFI PHÒNG HỌP), chặn truy cập chéo sang mạng nội bộ và máy chủ.<br>- Vùng mạng nội bộ & quản trị: phân đoạn LAN cán bộ và dải VPN quản trị riêng (10.10.50.0/24). |

#### 4.12.2.3 Kiểm thử và nghiệm thu hệ thống

| STT | Yêu cầu | P/A | Giải pháp |
|---:|---|:---:|---|
| 1 | Có nội dung, kế hoạch, quy trình thử nghiệm và nghiệm thu hệ thống. | **Có** | Kế hoạch và kịch bản kiểm thử toàn diện phủ 12 phân hệ (xác thực/MFA, RBAC, media, CMS, chiến dịch, điểm danh, portal, báo cáo, giám sát, UniFi, MikroTik, an ninh/hardening) kết hợp bộ kiểm thử tự động (217 bộ Vitest + 50 bộ Playwright E2E) và kiểm tra kiểu TypeScript. |
| 2 | Thực hiện kiểm thử hệ thống trước khi đưa vào vận hành, khai thác sử dụng. | **Có** | Trước mỗi lần triển khai lên vận hành đều chạy toàn bộ kiểm thử tự động (gần nhất ngày 17/12/2026: 215/217 bộ qua, 2.041 ca kiểm thử đạt, 0 lỗi), xác thực cấu hình Caddy và kiểm tra sức khỏe tự động sau khi dựng container. |
| 3 | Có nhân sự chịu trách nhiệm thực hiện thử nghiệm và nghiệm thu hệ thống. | **Có** | Phân công rõ nhân sự thực hiện kiểm thử kỹ thuật thuộc Bộ phận chuyên trách CNTT và An toàn thông tin và lãnh đạo đơn vị ký biên bản nghiệm thu bàn giao theo quy trình phát hành nội bộ của Nhà xuất bản trước khi đưa bản cập nhật vào khai thác chính thức. |

#### 4.12.2.4 Kiểm soát truy cập

| STT | Yêu cầu | P/A | Giải pháp |
|---:|---|:---:|---|
| 1 | Thiết lập hệ thống chỉ cho phép sử dụng các kết nối mạng an toàn (nếu hỗ trợ) khi truy cập thông tin nội bộ hoặc thực hiện quản trị từ xa đối với tài sản phần cứng và phần mềm. | **Có** | Quản trị ứng dụng web chỉ qua HTTPS (TLS 1.2/1.3); quản trị máy chủ qua SSH; quản trị thiết bị mạng từ xa qua đường hầm OpenVPN mã hóa AES-256-GCM; kết nối ứng dụng ↔ UniFi dùng HTTPS và SSH ghim khóa host. (Lưu ý: 07 kết nối quản trị nội bộ ứng dụng ↔ MikroTik hiện dùng HTTP trong LAN 192.168.0.0/22, kế hoạch bật REST API over HTTPS với chứng chỉ nội bộ). |
| 2 | Kiểm soát truy cập từ bên ngoài vào hệ thống theo từng dịch vụ, ứng dụng cụ thể; chặn tất cả truy cập tới các tài sản phần cứng và phần mềm mà hệ thống không cung cấp hoặc không cho phép truy cập. | **Có** | Tường lửa biên Router 1 chặn mặc định (input default deny & forward default deny); từ Internet chỉ cho phép đúng 02 dịch vụ: TCP 443 → 192.168.1.253:8445 (Coraza WAF) và UDP 1194 (OpenVPN). Toàn bộ CSDL, Redis, VersityGW, Zabbix, Syslog-ng và Greenbone không mở ra Internet. |
| 3 | Giới hạn các dải địa chỉ mạng hoặc thiết bị cụ thể được phép kết nối để thực hiện quản trị từ xa đối với tài sản phần cứng và phần mềm. | **Có** | Dịch vụ quản trị WinBox và SSH trên Router/Switch giới hạn trong IP -> Services chỉ nhận từ dải quản trị (192.168.0.0/22) và dải OpenVPN (10.10.50.0/24); Syslog-ng chỉ nhận gói từ dải thiết bị mạng quản lý (loại trừ VLAN 11/20). Tiếp tục thu hẹp danh sách IP quản trị khi tách VLAN quản trị riêng. |
| 4 | Thiết lập giới hạn thời gian chờ (timeout) để tự động đóng các phiên kết nối khi không nhận được yêu cầu từ người dùng trong một khoảng thời gian quy định. | **Có** | Ứng dụng tự động đóng phiên sau 05 phút không hoạt động đối với quản trị viên (SUPERADMIN/OPERATOR) và 15 phút đối với biên tập viên (EDITOR), tối đa 08 giờ/phiên; phiên khách WiFi tự động thu hồi theo chính sách chiến dịch (reset 00:59 và 13:30); kết nối TCP syslog-ng bật so-keepalive và giới hạn tối đa 64 phiên. |

#### 4.12.2.5 Xây dựng và áp dụng chính sách quản lý truy cập từ xa

| STT | Yêu cầu | P/A | Giải pháp |
|---:|---|:---:|---|
| 1 | Có chính sách quản lý truy cập từ xa đáp ứng các yêu cầu sau:<br>- Sử dụng mạng riêng ảo VPN hoặc phương án tương đương và yêu cầu xác thực cho việc truy cập từ xa vào hệ thống đối với người dùng quản trị, người dùng tác nghiệp hệ thống.<br>- Yêu cầu người dùng xác thực để kết nối truy cập từ xa và xác thực bổ sung trước khi truy cập vào hệ thống.<br>- Các thiết bị được phép truy cập từ xa phải đảm bảo các yêu cầu về bảo mật: cài đặt phần mềm phòng chống mã độc, cấu hình bảo mật theo chính sách an ninh, an toàn đã ban hành của tổ chức.<br>- Cấu hình thiết bị (nếu hỗ trợ) chỉ cho phép hạn chế các địa chỉ mạng có thể kết nối, quản trị thiết bị từ xa. | **Có** | Truy cập quản trị hạ tầng từ xa sử dụng OpenVPN trên Router 1 (103.238.68.47:1194/UDP, dải 10.10.50.0/24, AES-256-GCM, SHA256, bắt buộc chứng chỉ client + mật khẩu PPP Secret); khi vào ứng dụng quản trị hoặc thiết bị bên trong bắt buộc xác thực bổ sung (tài khoản cá nhân + MFA TOTP bắt buộc cho truy cập Internet).<br>Thiết bị quản trị từ xa phải tuân thủ quy định cài phần mềm phòng chống mã độc và cấu hình khóa màn hình của NXB; Router/Switch chỉ cho quản trị từ dải LAN/VPN được phép. (Đồng thời rà soát chuẩn hóa/thu hẹp kênh Tailscale 100.122.50.90 đang chạy song song về chính sách VPN thống nhất). |

---

## 4.13. Nhân sự vận hành, quản trị hệ thống, bảo vệ an ninh mạng

### 4.13.1. Khái quát

a) Có cơ chế hoạt động độc lập về chuyên môn giữa các bộ phận vận hành, quản trị, bảo vệ an ninh mạng.
b) Thiết lập và duy trì chương trình đào tạo nâng cao nhận thức an ninh mạng và kỹ năng an ninh mạng.

### 4.13.2. Yêu cầu cụ thể

#### 4.13.2.1 Có bộ phận phụ trách về vận hành, quản trị hệ thống và bảo vệ an ninh mạng

| STT | Yêu cầu | P/A | Giải pháp |
|---:|---|:---:|---|
| 1 | Có nhân sự phụ trách vận hành, quản trị hệ thống và bảo vệ an ninh mạng. | **Có** | Phân công nhân sự thuộc Bộ phận chuyên trách CNTT và An toàn thông tin đảm nhiệm 03 nhóm chức năng với cơ chế tách quyền độc lập về chuyên môn trên hệ thống: (1) Bộ phận Quản trị hệ thống – vai trò SUPERADMIN; (2) Bộ phận Vận hành, biên tập nội dung – vai trò OPERATOR/EDITOR; (3) Bộ phận Bảo vệ an ninh mạng (rà soát AuditLog, vận hành Greenbone/WAF), theo quyết định phân công nhiệm vụ hiện hành của Nhà xuất bản Chính trị quốc gia Sự thật. |
| 2 | Nhân sự phụ trách về vận hành, quản trị hệ thống và bảo vệ an ninh mạng phải có trình độ chuyên môn về an ninh mạng, công nghệ thông tin; có cam kết bảo mật thông tin trong quá trình làm việc và sau khi nghỉ việc. | **Có** | Nhân sự phụ trách đều có trình độ chuyên môn đào tạo về Công nghệ thông tin/An toàn thông tin mạng và ký bản cam kết bảo mật thông tin có hiệu lực trong suốt quá trình công tác cũng như sau khi nghỉ việc, lưu trữ tại hồ sơ nhân sự của Nhà xuất bản. |

#### 4.13.2.2 Thiết lập và duy trì chương trình đào tạo tổng quan để nâng cao nhận thức an ninh mạng cho cán bộ, nhân viên

| STT | Yêu cầu | P/A | Giải pháp |
|---:|---|:---:|---|
| 1 | Có chương trình nâng cao nhận thức an ninh mạng cho toàn bộ cán bộ, nhân viên có sử dụng hệ thống thông tin. | **Có** | Chương trình đào tạo, phổ biến nâng cao nhận thức an ninh mạng cho toàn thể cán bộ, nhân viên sử dụng hệ thống (bảo vệ mật khẩu và MFA, an toàn thiết bị di động/WiFi, phòng chống lừa đảo và mã độc, báo cáo sự cố) kèm tài liệu hướng dẫn vận hành an toàn, do Bộ phận chuyên trách CNTT và An toàn thông tin phối hợp các đơn vị chức năng của Nhà xuất bản tổ chức triển khai. |
| 2 | Tiến hành đào tạo tối thiểu 01 lần/ năm. | **Có** | Tổ chức tập huấn nâng cao nhận thức an ninh mạng định kỳ tối thiểu 01 lần/năm cho toàn bộ cán bộ liên quan và đào tạo bổ sung khi có thay đổi hệ thống lớn; lưu trữ đầy đủ kế hoạch, tài liệu và danh sách tham dự theo kế hoạch hằng năm của Nhà xuất bản. |
| 3 | Cán bộ chấm dứt hoặc thay đổi công việc phải thu hồi thẻ truy cập, thông tin được lưu trên các phương tiện lưu trữ, các trang thiết bị máy móc, phần cứng, phần mềm và các tài sản khác (nếu có) thuộc sở hữu của tổ chức. | **Có** | Khi cán bộ thôi việc hoặc chuyển vị trí: thực hiện thu hồi thẻ ra vào, máy tính, phương tiện lưu trữ, tài liệu cấu hình và tệp chứng chỉ .ovpn theo quy trình và biên bản bàn giao, thu hồi tài sản hiện hành của Nhà xuất bản. |
| 4 | Có quy trình và thực hiện vô hiệu hóa tất cả các quyền ra, vào, truy cập tài nguyên, quản trị hệ thống sau khi cán bộ thôi việc. | **Có** | Quy trình thu hồi quyền ngay khi có quyết định thôi việc: vô hiệu hóa/xóa tài khoản trên ứng dụng (tăng tokenVersion thu hồi mọi phiên tức thì, xóa MFA), vô hiệu hóa PPP Secret và thu hồi (Revoke) chứng chỉ client OpenVPN trên Router 1, xóa khóa SSH máy chủ và tài khoản trên MikroTik/UniFi/Zabbix/Greenbone. |

---

## 4.14. Quản lý nhà cung cấp sản phẩm, dịch vụ

### 4.14.1. Khái quát

Có quy trình để đánh giá nhà cung cấp sản phẩm, dịch vụ an ninh mạng, lưu trữ, xử lý dữ liệu nhạy cảm hoặc chịu trách nhiệm về các quy trình, nền tảng quan trọng của hệ thống.

### 4.14.2. Yêu cầu cụ thể

| STT | Yêu cầu | P/A | Giải pháp |
|---:|---|:---:|---|
| 1 | Có phương án thiết lập và duy trì bản kiểm kê các nhà cung cấp sản phẩm, dịch vụ. Tối thiểu bao gồm:<br>- Lập danh sách, theo dõi, cập nhật trạng thái các nhà cung cấp sản phẩm, dịch vụ.<br>- Thực hiện phân loại các nhà cung cấp dịch vụ trong danh sách quản lý.<br>- Có văn bản xác định rõ phạm vi trách nhiệm của nhà cung cấp và tổ chức.<br>- Xem xét và cập nhật danh sách tối thiểu 01 lần/ năm hoặc khi xảy ra thay đổi ảnh hưởng đến danh sách này. | **Có** | Bản kiểm kê nhà cung cấp hiện tại của hệ thống phân thành 02 nhóm:<br>- Nhóm trọng yếu: Nhà cung cấp dịch vụ đường truyền Internet/IP tĩnh 103.238.68.47 theo hợp đồng viễn thông hiện hành; Nhà cung cấp dịch vụ tên miền wifi.nxbctqg.net và tổ chức cấp phát chứng chỉ TLS Let's Encrypt; Đơn vị phát triển/bảo trì phần mềm (trường hợp thuê khoán).<br>- Nhóm thiết bị & hỗ trợ: Nhà cung cấp, bảo hành thiết bị mạng MikroTik, Ubiquiti UniFi, thiết bị tường lửa biên và hạ tầng máy chủ theo hợp đồng mua sắm/bảo trì của Nhà xuất bản.<br>Phạm vi trách nhiệm an toàn thông tin giữa nhà cung cấp và Nhà xuất bản được xác định rõ trong hợp đồng và phụ lục cam kết bảo mật hiện hành; danh sách được rà soát, cập nhật tối thiểu 01 lần/năm hoặc khi thay đổi nhà cung cấp. |

---

## 4.15. Quản trị ứng phó sự cố an ninh mạng

### 4.15.1. Khái quát

Có kế hoạch, chương trình để phát triển và duy trì khả năng ứng phó sự cố bao gồm chính sách, kế hoạch, thủ tục, vai trò, đào tạo, kênh liên lạc. Chính sách, quy trình xử lý sự cố an ninh mạng bao gồm tối thiểu các nội dung:
- Phân nhóm sự cố an ninh mạng.
- Phương án tiếp nhận, phát hiện, phân loại và xử lý ban đầu sự cố an ninh mạng.
- Kế hoạch ứng phó sự cố an ninh mạng.
- Giám sát, phát hiện và cảnh báo sự cố an ninh mạng.
- Quy trình ứng cứu sự cố an ninh mạng thông thường.
- Quy trình ứng cứu sự cố an ninh mạng nghiêm trọng.
- Cơ chế phối hợp với cơ quan chức năng, các nhóm chuyên gia, bên cung cấp dịch vụ hỗ trợ trong việc xử lý, khắc phục sự cố an ninh mạng.

### 4.15.2. Yêu cầu cụ thể

#### 4.15.2.1 Thành lập lực lượng ứng phó sự cố an ninh mạng

| STT | Yêu cầu | P/A | Giải pháp |
|---:|---|:---:|---|
| 1 | Chỉ định một người chủ chốt và ít nhất một người dự phòng để quản lý quy trình ứng phó sự cố an ninh mạng. | **Có** | Chỉ định rõ 01 nhân sự chủ chốt (Lãnh đạo/Trưởng Bộ phận chuyên trách CNTT và An toàn thông tin) và tối thiểu 01 nhân sự dự phòng (Phó phụ trách/Cán bộ kỹ thuật chủ chốt) quản lý quy trình ứng phó sự cố an ninh mạng theo Quyết định thành lập Tổ Ứng cứu sự cố an toàn thông tin mạng của Nhà xuất bản Chính trị quốc gia Sự thật. |
| 2 | Thiết lập và duy trì đầu mối liên hệ, phối hợp với các cơ quan, tổ chức có thẩm quyền quản lý nhà nước về an ninh mạng, cơ quan điều hành Liên minh ứng phó, khắc phục sự cố an ninh mạng quốc gia. | **Có** | Thiết lập và duy trì kênh đầu mối liên hệ, phối hợp trực tiếp với Cục An ninh mạng và phòng, chống tội phạm sử dụng công nghệ cao (A05 – Bộ Công an) và Cơ quan điều hành Liên minh ứng phó, khắc phục sự cố an ninh mạng quốc gia thông qua danh bạ liên hệ khẩn cấp chính thức của Tổ Ứng cứu sự cố NXB. |
| 3 | Thiết lập và duy trì đầu mối liên lạc để báo cáo sự cố. Xác minh thông tin liên hệ của các cơ quan, tổ chức hỗ trợ điều phối ứng phó sự cố hàng năm để đảm bảo thông tin được cập nhật. | **Có** | Thiết lập đầu mối tiếp nhận báo cáo sự cố nội bộ tập trung tại Bộ phận chuyên trách CNTT và An toàn thông tin (kênh điện thoại trực, thư điện tử công vụ và hệ thống cảnh báo Zabbix); danh bạ liên hệ cơ quan điều phối, nhà cung cấp viễn thông/ISP và đối tác hỗ trợ kỹ thuật được kiểm tra, xác minh cập nhật tối thiểu 01 lần/năm. |
| 4 | Phân công vị trí, vai trò và trách nhiệm chính của từng thành viên trong lực lượng tham gia ứng phó sự cố. | **Có** | Phân công cụ thể vai trò và trách nhiệm từng vị trí trong Tổ Ứng cứu sự cố: Chỉ huy ứng phó sự cố (Lãnh đạo phụ trách); Nhóm ứng dụng & CSDL (Next.js/PostgreSQL/Backup); Nhóm hạ tầng mạng & bảo mật (Tường lửa biên/MikroTik/UniFi/Coraza WAF/OpenVPN); Nhóm giám sát và phân tích nhật ký (Zabbix/Syslog/AuditLog); Nhóm tổng hợp báo cáo và điều phối truyền thông. |
| 5 | Quy định về trách nhiệm phối hợp với lực lượng ứng phó sự cố an ninh mạng của các phòng ban có liên quan. | **Có** | Các phòng, ban liên quan của Nhà xuất bản (Hành chính, Tổ chức, Ban tổ chức cuộc họp/sự kiện và các đơn vị sử dụng) có trách nhiệm báo ngay dấu hiệu bất thường cho đầu mối tiếp nhận, phối hợp bảo vệ hiện trường thiết bị mạng/máy chủ và thông báo gián đoạn dịch vụ WiFi khi cần theo Quy chế bảo đảm an toàn thông tin hiện hành của Nhà xuất bản. |

#### 4.15.2.2 Thiết lập và duy trì quy trình nội bộ để báo cáo sự cố an ninh mạng

| STT | Yêu cầu | P/A | Giải pháp |
|---:|---|:---:|---|
| 1 | Có quy trình nội bộ để báo cáo sự cố an ninh mạng. | **Có** | Quy trình tiếp nhận và báo cáo nội bộ ghi nhận từ 03 nguồn: cảnh báo tự động (Zabbix 7.0.32, Coraza WAF audit log, syslog-ng, AuditLog), phản ánh của cán bộ/người dùng WiFi và kết quả rà quét Greenbone/Trivy. |
| 2 | Thực hiện phân nhóm sự cố an ninh mạng. | **Có** | Phân thành 02 nhóm lớn / 04 mức độ: Sự cố thông thường (Trung bình/Thấp: dò quét bị WAF chặn, khóa đăng nhập cục bộ, lỗi đơn lẻ AP — xử lý nội bộ trong 04–24 giờ) và Sự cố nghiêm trọng (Nghiêm trọng/Cao: chiếm quyền Admin/VPN/Router, mã độc lan rộng, lộ dữ liệu nhạy cảm, DDoS gián đoạn toàn hệ thống — báo cáo tức thì ≤ 30 phút và kích hoạt ứng cứu khẩn cấp). |
| 3 | Đánh giá và cập nhật quy trình tối thiểu 01 lần/ năm hoặc khi xảy ra các thay đổi ảnh hưởng đến quy trình. | **Có** | Đánh giá, cập nhật quy trình báo cáo sự cố tối thiểu 01 lần/năm hoặc ngay sau khi xảy ra sự cố/thay đổi nhân sự đầu mối. |

#### 4.15.2.3 Thiết lập và duy trì quy trình ứng phó sự cố an ninh mạng

| STT | Yêu cầu | P/A | Giải pháp |
|---:|---|:---:|---|
| 1 | Có quy trình ứng phó sự cố, đảm bảo có cơ chế phối hợp với các cơ quan chức năng, các nhóm chuyên gia, bên cung cấp dịch vụ khắc phục sự cố an ninh mạng. | **Có** | Quy trình ứng phó thực hiện 06 bước (Chuẩn bị → Phát hiện/Phân tích → Cô lập → Gỡ bỏ → Khôi phục → Rút kinh nghiệm) tách riêng luồng cho sự cố thông thường và sự cố nghiêm trọng.<br>Công cụ kỹ thuật sẵn sàng: khóa tài khoản & thu hồi phiên tức thì (tokenVersion/denylist), thu hồi chứng chỉ OpenVPN, chặn IP trên Router/Coraza WAF, lùi phiên bản ảnh container (-prev), xoay vòng khóa bí mật và khôi phục dữ liệu từ bản sao lưu đã kiểm chứng (scripts/verify-backup-restore.sh). Sự cố nghiêm trọng kích hoạt cơ chế phối hợp Cục A05, chuyên gia và nhà cung cấp dịch vụ theo đầu mối đã thiết lập. |
| 2 | Đánh giá và cập nhật quy trình tối thiểu 01 lần/ năm hoặc khi xảy ra các thay đổi ảnh hưởng đến quy trình. | **Có** | Đánh giá và cập nhật quy trình ứng phó sự cố tối thiểu 01 lần/năm hoặc sau mỗi lần ứng phó sự cố/diễn tập. |
