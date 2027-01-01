# audit-offline-reporting Specification

## Purpose
Hậu kiểm tài liệu bàn giao đã lưu, phân biệt hồ sơ theo nội dung, tổng hợp mức đầy đủ và số đo có nguồn mà không thực thi lại tác vụ nghiên cứu.

## Requirements

### Requirement: Ranh giới đọc ngoại tuyến

Công cụ SHALL chỉ đọc các file JSON có tên cố định trong thư mục được chỉ định, với cards.json bắt buộc. Từ chối file liên kết, file đặc biệt, file quá giới hạn và schema sai. Công cụ không được mở SourceSnapshot, đọc trace, GroundTruthLabel, báo cáo chấm hoặc gọi dịch vụ ngoài.

#### Scenario: Thư mục chứa dữ liệu không thuộc phạm vi
- **WHEN** thư mục có thêm file nhãn, trace và file cấu hình
- **THEN** chúng không được đưa vào báo cáo hoặc dấu vân tay

#### Scenario: File không hợp lệ
- **WHEN** một đầu vào được nhận diện là symlink, JSON hỏng hoặc có trường bị cấm
- **THEN** thoát khác 0 mà không xuất báo cáo hay tiết lộ giá trị lỗi

### Requirement: Toàn vẹn bàn giao

Hệ thống SHALL kiểm tra repo, runId, snapshotId, schema và liên kết của những file hiện có. Sai liên kết hoặc trùng định danh bundle là lỗi. File thiếu hoặc số bundle thiếu phải được thể hiện riêng.

#### Scenario: Trộn định danh
- **WHEN** một file có repo khác dù cùng runId và snapshotId
- **THEN** từ chối công bố

#### Scenario: Thiếu file
- **WHEN** chỉ có cards.json hợp lệ
- **THEN** xuất hồ sơ một phần với các mục còn thiếu và số lượng chưa biết

### Requirement: Phân loại trung thực

Hệ thống SHALL phân biệt trạng thái hồ sơ và chất lượng đầu ra. Tổng hợp số goal chưa trả lời, số mục bỏ qua được ghi nhận, kết quả rỗng và nhãn valid, invalid, unverified, chưa có nhãn. Một trạng thái lỗi đã ghi nhận không được biến mất do có file đầu ra.

#### Scenario: Không có finding nhưng có lỗi
- **WHEN** findings rỗng và có goal chưa trả lời
- **THEN** báo cáo thể hiện mức chưa hoàn tất và Judge không có bản ghi để đánh giá

#### Scenario: Đánh giá còn dở
- **WHEN** có một nhãn unverified và một mục chưa có nhãn
- **THEN** hai mục được đếm riêng và báo cáo chưa đầy đủ

### Requirement: Số đo có nguồn

Báo cáo SHALL tổng hợp token, thời gian và chi phí theo phần có số liệu, kèm số phần được đo. Tệp bổ sung phải khớp định danh và dấu vân tay của bộ artifact. Chỉ tính chi phí có xác nhận đơn giá. Không tự cộng hai nguồn cho cùng một đại lượng.

#### Scenario: Chưa biết đơn giá
- **WHEN** chỉ biết token và chi phí mặc định bằng 0 chưa xác nhận
- **THEN** token được ghi nhận và chi phí chưa biết được biểu diễn bằng null

#### Scenario: Thay đổi đầu vào
- **WHEN** nội dung file thay đổi nhưng runId và tệp số đo vẫn giữ nguyên
- **THEN** từ chối số đo cũ và không ghi đè báo cáo trước

### Requirement: Xuất và lịch sử

CLI SHALL xuất cùng một bản tổng hợp JSON và Markdown, lưu riêng theo nội dung và liệt kê được lịch sử. Chỉ công bố cặp file đầy đủ. Không đưa mã nguồn, nội dung CandidateFinding, bí mật hoặc đường dẫn tuyệt đối vào đầu ra.

#### Scenario: Cùng dữ liệu
- **WHEN** xuất hai lần trên cùng byte đầu vào
- **THEN** trả về cùng mã báo cáo, lịch sử chỉ có một mục, đầu vào không đổi

#### Scenario: Trùng runId
- **WHEN** hai bộ dữ liệu khác nhau nhưng có chung runId
- **THEN** lưu hai phiên bản độc lập và có thể lọc lịch sử theo runId

#### Scenario: Lỗi công bố
- **WHEN** đích có báo cáo bị sửa hoặc thiếu một trong hai file
- **THEN** không ghi đè bản cũ và không coi bản hỏng là một báo cáo hoàn chỉnh

### Requirement: Phân biệt phiên đã lưu

Công cụ SHALL đọc run.json nếu có, hiển thị trạng thái phiên độc lập với trạng thái hồ sơ và kiểm tra định danh, số đếm, số đo có thể đối chiếu. Không xuất cấu hình hoặc lỗi thô.

#### Scenario: Phiên dùng lại kết quả
- **WHEN** bước dùng lại artifact đã ghi số token của phiên trước
- **THEN** báo cáo ghi nhận dùng lại và tính 0 token mới cho bước đó

#### Scenario: Trộn số đo giữa các phiên
- **WHEN** có run.json và tệp thống kê bổ sung thiếu sessionId hoặc có sessionId khác
- **THEN** từ chối xuất báo cáo dù runId và dấu vân tay artifact khớp

#### Scenario: Hồ sơ cũ
- **WHEN** không có run.json và tệp thống kê không gắn phiên hoặc cũng vắng mặt
- **THEN** giữ cách đọc hồ sơ cũ và không suy diễn sessionId
