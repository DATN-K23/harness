## Why

Một runId có thể xuất hiện trong hai đợt có bộ dữ liệu khác nhau. Danh sách kết quả rỗng cũng có thể đi kèm lỗi thực thi. Để báo cáo RQ1 về chi phí và khả năng tái kiểm, nhóm cần phân biệt phiên bản dữ liệu, mức đầy đủ và các số đo thật sự có bằng chứng.

## What Changes

- Thêm CLI hậu kiểm độc lập chỉ đọc các tệp kết quả đã lưu. Kiểm tra hợp đồng dữ liệu trước khi công bố.
- Xuất báo cáo JSON và Markdown tiếng Việt cùng một phiên bản. Lưu lịch sử theo dấu vân tay nội dung, giữ nguyên runId của bên tạo dữ liệu.
- Tách trạng thái bàn giao, số mục chưa xử lý, trạng thái nhãn và mức đầy đủ của các số đo. Cho phép tệp thống kê tùy chọn gắn đúng phiên bản.
- Kiểm thử tích hợp bằng bộ dữ liệu tổng hợp. Không gọi model, công cụ phân tích, scorer hoặc Judge. Không tạo, sửa hoặc bổ sung artifact đầu vào.
- Đọc trạng thái và số liệu từ `run.json` nếu có, giữ khả năng đọc hồ sơ cũ và tách số đo giữa những phiên dùng chung runId.

## Capabilities

### New Capabilities

- `audit-offline-reporting` tổng hợp hồ sơ đã lưu thành báo cáo có thể đối chiếu và lưu lịch sử cục bộ.

### Modified Capabilities

Không có.

## Impact

Phạm vi là CLI độc lập, tài liệu và test. Tái sử dụng schema protocol mà không sửa hợp đồng của các module. Không đổi cấu hình thực nghiệm, không xử lý GroundTruthLabel, không tính precision/recall và không đánh giá hiệu quả bảo mật. Việc chạy thực nghiệm, điều phối module, so sánh nhiều nhà cung cấp, demo toàn hệ thống và nghiệm thu nghiên cứu vẫn thuộc phạm vi riêng.
