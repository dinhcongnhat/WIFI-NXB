# Chỉnh sửa và lưu mẫu WiFi

## Thao tác trong CMS

1. Chọn màn hình và thiết bị. Chọn **Chỉnh riêng thiết bị** nếu chỉ muốn sửa trên màn hình đang xem. **Đồng bộ nội dung** cập nhật nội dung tương ứng trên các thiết bị khác. Kiểm tra cả ba thiết bị trước khi xuất bản.
2. Chọn **Hình ảnh** hoặc **Video** để thêm tệp. Để thay tệp, chọn khối đã có rồi dùng **Tải tệp lên** hoặc **Chọn từ thư viện** ở bảng thuộc tính. Chờ xử lý xong. Hủy hộp chọn sẽ giữ nguyên bố cục.
3. Kéo để di chuyển, nhấp đúp để sửa chữ. Dùng **Lưu nháp** hoặc Ctrl+S trên Windows, ⌘S trên macOS. Chờ **Đã lưu**. **Xuất bản** là bước đưa bản nháp đã kiểm tra lên trang khách.
4. Nếu gặp lỗi lưu, giữ tab đang mở, tải bản nháp dự phòng rồi chọn **Thử lưu lại**. Khi có cảnh báo xung đột, lưu bản dự phòng trước khi mở bản trên máy chủ. Bản lưu cục bộ chỉ có trên cùng trình duyệt và có thể mất nếu xóa dữ liệu trang.

## Phân biệt lỗi khi vận hành

| Dấu hiệu | Kiểm tra |
| --- | --- |
| Tệp đã có trong thư viện nhưng mẫu chưa lưu | Kiểm tra POST hoặc PUT của `/api/templates` và mã phản hồi. Nếu HTTP 400 rỗng, đối chiếu thời điểm với nhật ký Coraza và quy tắc 200005. |
| HTTP 409 khi lưu | Một phiên khác đã cập nhật mẫu. Đối chiếu phiên bản trước khi nhập lại thay đổi. |
| HTTP 401 hoặc 403 | Kiểm tra phiên, MFA và quyền sửa mẫu. Kiểm tra nhật ký tường lửa nếu phản hồi không có JSON. |
| HTTP 413 hoặc 415 | Kiểm tra dung lượng và định dạng thực của tệp. Ảnh tối đa 50 MiB, video tối đa 1 GiB. Bản thiết kế JSON qua cổng Internet vẫn có giới hạn 1 MiB. |
| Tệp lớn tải đủ nhưng chờ xử lý lâu | Kiểm tra dịch vụ `media-worker`, dung lượng ổ đĩa cho `/work`, kho S3 và trạng thái công việc. Khi mạng gián đoạn sau lúc gửi xong, kiểm tra thư viện trước khi tải lại. |

## Kiểm tra sau khi triển khai

Ứng dụng và `media-worker` cần dùng cùng cơ sở dữ liệu và kho S3. Kiểm tra các bảng `media_upload_sessions`, `media_upload_parts` và `media_processing_jobs` đã có từ migration `20261112080000_media_pipeline`. Không chạy lệnh đặt lại dữ liệu để khắc phục lỗi tải lên.

```sh
docker compose ps backend frontend media-worker
docker compose logs --tail=50 media-worker
python3 tests/cms-waf-smoke.py "$(docker inspect wifi-marketing-domain-proxy --format '{{.Config.Image}}')"
```

Bài kiểm tra tạo một proxy tạm trên loopback và gửi JSON giả lập. Chỉ POST và PUT JSON vào đường dẫn tạo hoặc sửa mẫu nhận giới hạn 20.000 tham số. Các yêu cầu khác giữ giới hạn 1.000. Không tắt WAF khi kiểm tra.

Trên môi trường thử nghiệm, tạo một mẫu nháp có ảnh, thêm video lớn hơn 50 MiB, mở lại và tua video. Mở cùng mẫu trong hai tab để kiểm tra cảnh báo khi lưu phiên bản cũ. Không xuất bản mẫu thử trên hệ thống thật.
