# b3-accounting-benchmark Specification

## Purpose
Đối chiếu trạng thái và chi phí từng goal B3, ghi nhận các lượt sửa JSON và đo riêng tỷ lệ hoàn thành với chất lượng câu trả lời trên bộ dữ liệu giả lập cố định.

## Requirements

### Requirement: Phân loại nguyên nhân dừng B3 thống nhất

Hậu kiểm B3 SHALL dùng một bộ mã lý do thống nhất cho JSON, Markdown và CSV, đối chiếu số goal trả lời với `run.json`, và phân loại `answered` chỉ khi phản hồi cuối là JSON hợp lệ theo đúng dạng của lượt đó.

#### Scenario: Nhiều giới hạn cùng chạm
- **WHEN** `run.budget_exhausted` ghi `observedLimits` có từ hai giới hạn khác nhau
- **THEN** goal được phân loại `budget_unknown`, không đoán theo bộ đếm đầu tiên

#### Scenario: Phản hồi văn xuôi hoặc bị cắt
- **WHEN** lượt tìm finding kết thúc với `finishReason = stop` nhưng output không phải JSON có mảng `findings`, hoặc `finishReason = length`
- **THEN** goal lần lượt là `invalid_reply` hoặc `incomplete`, không phải `answered`

#### Scenario: Goal chưa trả lời
- **WHEN** một goal dừng vì ngân sách hoặc lỗi và không có phản hồi hợp lệ
- **THEN** báo cáo ghi `trả lời` thấp hơn tổng số goal và goal đó không được tính hoàn thành

### Requirement: Kế toán token chi tiết, retry và chi phí

Hệ thống SHALL ghi nhận `reasoningTokens`/`cachedTokens` khi provider cung cấp, cộng token của mọi lượt sửa JSON vào goal, ghi chi phí đã phát sinh của lượt bị hủy/lỗi, và chỉ công bố tổng USD khi mọi lượt gọi có đơn giá xác nhận.

#### Scenario: Provider báo token lý luận và cache
- **WHEN** phản hồi có `completion_tokens_details.reasoning_tokens` hoặc `prompt_tokens_details.cached_tokens`
- **THEN** số đó được lưu trong usage, cộng dồn qua các lượt và xuất hiện trong báo cáo kèm số lượt có số liệu

#### Scenario: Chưa có đơn giá hoặc một lượt unpriced
- **WHEN** thiếu cặp giá hoặc có lượt `pricing = unpriced`
- **THEN** báo cáo hiển thị USD `—` và `priced = false`; khi mọi lượt có giá thì cộng đúng chi phí

#### Scenario: Hủy hoặc lỗi sau khi đã dùng token
- **WHEN** lượt gọi kết thúc bằng `run.cancelled` hoặc lỗi provider nhưng `provider.attempted` có usage và cost đã ghi
- **THEN** token và chi phí của lượt đó vẫn được tính; lượt usage bằng 0 hợp lệ không bị coi là thiếu số liệu

#### Scenario: Sửa JSON
- **WHEN** lượt tìm đầu tiên trả sai định dạng và lượt sửa trả JSON hợp lệ
- **THEN** cả hai lượt được cộng token, `retries` và `json_repairs` bằng 1, goal chỉ `answered` khi lượt cuối hợp lệ

### Requirement: B3 sửa phản hồi sai định dạng có giới hạn

B3 SHALL gửi lại tối đa `maxSearchRepairs` lượt khi phản hồi tìm kiếm sai định dạng, mặc định 1 lượt, và không thử lại khi `maxSearchRepairs = 0`.

#### Scenario: Model trả văn xuôi lần đầu
- **WHEN** lượt tìm đầu không phải JSON hợp lệ và còn lượt sửa
- **THEN** B3 gọi lại với prompt gốc kèm chỉ dẫn sửa, ghi `retries` trong diagnostics và cờ `searchRepairAttempts` trong `findings.json`

### Requirement: Benchmark giả lập 10 tác vụ cố định

Benchmark SHALL chạy bộ dữ liệu tổng hợp cố định 10 tác vụ đọc hiểu code với độ dài đầu vào ngắn/vừa/dài, cùng prompt cho mọi model, lưu cấu hình và Git commit, lặp nhiều lần và báo cáo trung bình, trung vị, độ lệch chuẩn; chất lượng câu trả lời SHALL tách khỏi tỷ lệ hoàn thành.

#### Scenario: Cùng đầu vào và nhiều lần đo
- **WHEN** chạy benchmark với nhiều model và số lần lặp lớn hơn 1
- **THEN** mỗi model nhận cùng digest prompt cho từng task, kết quả lưu cấu hình, commit, từng lần đo và thống kê mean/median/stddev

#### Scenario: Trả lời dài bất thường
- **WHEN** model trả câu trả lời vượt giới hạn báo cáo
- **THEN** task vẫn được tính `answered` nhưng không đúng chất lượng, thể hiện tách biệt với `completionRate`

#### Scenario: Ngân sách thiếu, hủy hoặc lỗi
- **WHEN** ngân sách không đủ hoặc model hủy/lỗi ở một task
- **THEN** task đó không được tính hoàn thành hay đúng, chi phí đã ghi của lượt hủy/lỗi vẫn được giữ, và task chưa trả lời không được ghi là hoàn thành
