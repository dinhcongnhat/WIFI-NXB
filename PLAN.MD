> Triển khai theo [PLAN.md](PLAN.md). Yêu cầu mới nhất: backend phải xác nhận hoàn thành quảng cáo trước khi cấp Internet; thay thế đề xuất cấp sớm trong bản thảo dưới đây.

# Nâng cấp luồng kết nối và CMS thiết kế Portal

## 1. Kiến trúc và mục tiêu

- Tích hợp **Puck 0.24.0** làm lõi trình soạn thảo mới, tự triển khai trong hệ thống. Puck dùng giấy phép MIT, hỗ trợ React và cho phép xây thành phần, giao diện thuộc tính riêng. [Tài liệu chính thức](https://puckeditor.com/docs).
- Giữ `TemplateDocumentV2` làm dữ liệu chuẩn; xây bộ chuyển đổi với Puck để giữ bố cục, media, ID, khóa/ẩn và ba phiên bản thiết bị của mẫu hiện hữu.
- Puck chỉ tải trong trang quản trị. Portal tiếp tục dùng renderer của hệ thống.
- Các lựa chọn đã chốt: giữ thứ tự các bước bắt buộc; quảng cáo chỉ chờ một lần; ưu tiên ghép khối mẫu; được cấp Internet trong Video Gate khi các điều kiện còn lại đã đủ.

## 2. Luồng Video Gate và kết nối

- Khi mở Video Gate, backend bắt đầu xác minh phiên, chuẩn bị kết nối controller và đánh giá điều kiện cấp quyền.
- Nếu đủ điều kiện, bắt đầu durable attempt ngay trong lúc đếm ngược. Nếu còn điểm danh, số điện thoại hoặc điều khoản, chỉ chuẩn bị và chờ hoàn tất các bước đó.
- Video Gate, các màn trung gian và mọi nút kết nối dùng chung tiến trình theo phiên đã ký. Chuyển màn, bấm nhiều nút hoặc render lại không tạo thêm lượt cấp quyền.
- Hết thời gian chỉ mở nút **Tiếp tục**. Sau khi tiếp tục, nút kết nối không đếm thêm lần nữa.
- Khi attempt đã sẵn sàng, nút kết nối chuyển qua endpoint trạng thái đã ký để kiểm tra phiên và chuyển hướng. Nếu mạng chưa xác nhận xong, hiển thị trạng thái chờ thật và tiếp tục theo dõi cùng attempt.
- Chặn việc polling của ứng dụng tự chuyển hướng khi backend cấp Internet trong lúc quảng cáo. Hành vi tự đóng cửa sổ captive portal của hệ điều hành vẫn có thể xảy ra.

**Thay đổi giao diện lập trình:**

- Thêm `POST /api/connect/prepare`, trả trạng thái đang chờ điều kiện hoặc attempt hiện có.
- Thêm `backgroundConnectEnabled` cho Video Gate; tiếp tục dùng thời gian chờ và nội dung nút có thể chỉnh trong CMS.
- Tập trung kiểm tra điều kiện phía server, dùng chung cho chuẩn bị, kết nối trực tiếp và worker; kiểm tra lại trước thao tác cấp quyền.
- Ngoại lệ cấp quyền trước khi hết video chỉ áp dụng cho Video Gate đã xuất bản có bật tính năng. Việc này không đánh dấu video đã xem xong.
- Giữ các kiểm tra nguồn DHCP/MAC, campaign, revision, Reset epoch, thời hạn và xác nhận AP hiện có.

## 3. CMS theo hướng sản phẩm doanh nghiệp

**Bố cục làm việc:**

- Thanh trên gọn: tên mẫu và trạng thái lưu; thiết bị và zoom; xem trước và xuất bản.
- Thanh công cụ trái gồm **Khối mẫu, Thành phần, Lớp, Media, Thương hiệu, Luồng**. Chỉ mở một bảng tại một thời điểm.
- Canvas trung tâm có chọn phần tử, đường dẫn lớp cha, thao tác nhanh và hoàn tác.
- Inspector phải chia thành **Nội dung – Thiết kế – Nâng cao**, chỉ hiện thuộc tính phù hợp với đối tượng đang chọn. Puck hỗ trợ nhóm thu gọn và tab thuộc tính. [API nhóm thuộc tính](https://puckeditor.com/docs/integrating-puck/field-grouping).
- Dùng nền trung tính, một màu nhấn, typography và khoảng cách thống nhất; có trạng thái đang lưu, lỗi lưu và xung đột phiên bản rõ ràng.

**Màu sắc, media và bố cục:**

- Quản lý thương hiệu tại một nơi: màu chính, chữ, nền, font và kiểu nút.
- Mỗi trường màu hiển thị một ô màu nhỏ; mở bộ chọn khi bấm. Dãy palette không xuất hiện lặp lại trong inspector.
- Media dùng thumbnail và thao tác chọn/thay/cắt; URL, bộ lọc và video nền đưa vào phần nâng cao.
- Container, khoảng trống, đường kẻ và hình khối chuyển vào nhóm bố cục nâng cao. Mẫu mới ưu tiên section responsive; mẫu tự do cũ tiếp tục chỉnh được.

**Thư viện ban đầu:**

- Khối mẫu có thumbnail: hero, banner, giới thiệu, sản phẩm/sách, lưới ảnh, ưu đãi, CTA, thống kê, FAQ, liên hệ và footer.
- Bổ sung các thành phần nền tảng còn thiếu: rich text, nút liên kết, accordion và danh sách biểu tượng/liên hệ.
- Giữ các thành phần WiFi chuyên biệt; tách rõ nút liên kết với nút cấp Internet.
- Mỗi loại thành phần có cùng một khai báo cho mặc định, thuộc tính, kiểm tra dữ liệu, renderer và đồng bộ thiết bị.

## 4. Tương thích và phát hành

- Giữ autosave, undo/redo, kiểm soát phiên bản, xem trước toàn luồng và lịch sử xuất bản.
- Mở/lưu mẫu cũ không làm đổi giao diện ngoài các chỉnh sửa được thực hiện. Không tự chuyển bố cục tự do sang responsive.
- Video Gate mới mặc định chờ **5 giây** và bật chuẩn bị kết nối. Mẫu đã xuất bản giữ hành vi cũ cho đến khi bật và xuất bản revision mới.
- Triển khai theo thứ tự: bộ chuyển đổi và khung CMS → inspector và thư viện → luồng chuẩn bị → kiểm thử → mở dần bằng cờ tính năng.
- Dùng bản nháp **Mẫu 4** để kiểm tra toàn bộ trải nghiệm trước khi mở rộng.
- Không reset, ngắt kết nối, thu hồi hoặc thay đổi thời hạn của người dùng đang có Internet; không sửa cấu hình router/controller để thực hiện nâng cấp này.

## 5. Kiểm thử và tiêu chí nghiệm thu

- Video 5 giây → Tiếp tục → Kết nối: chỉ một lần chờ quảng cáo; khi sẵn sàng, thao tác cuối không chạy lại chuỗi cấp quyền.
- Các trường hợp có điểm danh, khách mời, điện thoại và điều khoản đều chặn cấp quyền sớm đúng quy định.
- Kiểm tra bấm lặp, nhiều nút, mạng chậm hơn 5 giây, lỗi controller, roaming, Reset và phiên hết hạn.
- Chế độ chỉnh sửa và mô phỏng không gửi yêu cầu cấp Internet thật.
- Mẫu cũ qua bộ chuyển đổi giữ nguyên dữ liệu; kiểm tra thêm/thay khối, kéo thả, sửa thuộc tính, undo/redo, lưu lại và xuất bản.
- Kiểm tra CMS ở màn hình 1280/1440/1920 px; Portal ở mobile/tablet/desktop; thử captive portal trên Android và iPhone.
- Chạy typecheck, kiểm tra màu, unit test, build và E2E liên quan. Đo tỷ lệ kết nối sẵn trước nút cuối, độ trễ chuyển hướng và số yêu cầu trùng; đối chiếu các phiên đang kết nối trước/sau phát hành.
