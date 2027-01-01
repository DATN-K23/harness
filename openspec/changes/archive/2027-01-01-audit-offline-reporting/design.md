## Context

Phase 1 trao đổi file. Một người có thể lưu nhiều bản với cùng runId và snapshotId. Một JSON có cấu trúc đúng vẫn có thể mô tả lần chạy dở. Mức đầy đủ ở đây chỉ nói về bằng chứng đã lưu.

## Goals / Non-Goals

Ưu tiên đối chiếu thống kê ngay trên máy cá nhân, kể cả hồ sơ cũ thiếu số đo. Không bổ sung trạng thái runtime, sửa dữ liệu nguồn, quản lý khóa, tạo tác vụ nền, điều khiển Audit hoặc Judge, hay đánh giá lỗ hổng. Không yêu cầu đổi model, dataset, lịch hoặc ngân sách.

## Decisions

- CLI độc lập trong packages/cli, dùng hợp đồng công khai của @harness/protocol và các hàm thuần. Không thêm phụ thuộc vào core runtime, server, DB hoặc scorer. Các phần hiện có không cần import CLI này.
- CLI nhận thư mục đã lưu. Đọc danh sách cố định cards, graphs, goals, bundles, findings, run và report-metrics nếu có. Chấp nhận hồ sơ một phần. Kiểm tra theo schema v1 và đối chiếu liên kết có thể kiểm tra được. Thông báo lỗi chỉ chứa tên file cố định và loại lỗi.
- Dấu vân tay đầu vào tính bằng SHA-256 từ danh sách tên và digest nội dung theo thứ tự cố định. Mã báo cáo gồm phiên bản định dạng, dấu vân tay và digest tệp số đo. Giữ runId gốc để tra cứu. Tránh dùng runId làm đường dẫn hoặc khóa duy nhất. Không suy ra hai bộ file trùng byte là hai lượt chạy khác nhau.
- Báo cáo phân biệt thiếu dữ liệu, có lỗi, chưa xử lý, không áp dụng và đã ghi nhận. Với findings rỗng, số bản ghi cho Judge là 0. Phân loại này không khẳng định Judge đã chạy. Nếu thiếu thông tin về số goal chưa trả lời, trạng thái đó vẫn chưa xác định.
- Số đo có sẵn trong producer.flags được ưu tiên kiểm chứng. File report-metrics.json chỉ nhận số đo và tiến độ tổng hợp theo stage, gắn định danh và digest, có schema nghiêm ngặt. Tùy chọn --metrics-dir cho phép giữ số đo riêng ngoài thư mục gốc. Từ chối khi có hai nguồn. Tránh đọc log vì chúng có thể chứa nội dung riêng tư. Cộng thời lượng theo stage, không diễn giải thành thời gian thực toàn phiên. Giá chưa biết là null. Tổng có đếm độ phủ.
- JSON và Markdown sinh từ cùng mô hình. Ghi trong thư mục tạm rồi rename, thư mục riêng tư mặc định .local/audit-reports. Lịch sử đọc cặp báo cáo đã lưu và chỉ in cột an toàn. Không dùng file chỉ mục chung có thể mất cập nhật. Báo cáo dở có mã thoát 0 khi xuất thành công. Lỗi nhập hoặc lưu trả 1.
- R1 không có tùy chọn thay đổi kết quả thực nghiệm. R2 không đọc nhãn, source, prompt hay trace ngoài artifact và không xuất nội dung tự do. R3 không trộn contest. Chỉ chạy kiểm thử fixture cục bộ.

- Giữ dấu vân tay của năm artifact độc lập với phiên chạy. Khi có run.json, đối chiếu định danh và các bộ đếm có thể kiểm chứng, ghi sessionId vào báo cáo và yêu cầu cùng sessionId ở tệp số đo bổ sung. Lấy thời lượng từng bước và toàn phiên riêng biệt. Bước dùng lại kết quả không phát sinh token mới. Không sao chép cấu hình, đường dẫn hay thông báo lỗi từ run.json.

## Risks / Trade-offs

- Định danh và hash kiểm tra bản đã lưu, không chứng minh mọi file thực sự cùng lần sinh hoặc đủ căn cứ nghiệm thu. Tên repo, runId, snapshotId là metadata được chia sẻ và phải được người dùng xem trước khi công bố.
- Chỉ đọc trên thư mục tĩnh ở máy tin cậy. Giới hạn kích thước từng file để hạn chế dùng bộ nhớ. Không cam kết ảnh chụp giao dịch khi có tiến trình khác đang ghi nhiều file.
- Định dạng mới tăng phiên bản nếu thay đổi cách diễn giải. Muốn hoàn tác có thể bỏ CLI và script, không cần chuyển đổi dữ liệu cũ. Báo cáo đã xuất vẫn đọc độc lập được.
