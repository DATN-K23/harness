# Judge Run Lifecycle Delta

## ADDED Requirements

### Requirement: Tách claim ổn định
Ingestion SHALL lấy root cause của báo cáo Code4rena từ đoạn văn đầu tiên dưới tiêu đề khi báo cáo không có heading hay dòng `Key:` cho root cause, giữ nguyên văn và bỏ qua dòng "Submitted by" cùng các dòng chỉ chứa link. Khi vẫn phải nhờ model, bước tách claim SHALL dùng giới hạn output của run (tối đa 8.192 token), SHALL thử lại tới `claimExtractionAttempts` lượt khi câu trả lời không phải JSON, bị cắt, hoặc không có trường nào qua kiểm tra nguyên văn, và SHALL ghi câu trả lời đã lọc secret vào `stage.finished`. Kiểm tra nguyên văn SHALL bỏ qua escape và định dạng markdown, nhưng đoạn trích vẫn SHALL có thật trong báo cáo. `claimExtractionAttempts` SHALL được ghi vào config của run; snapshot cũ đọc ra 1.

#### Scenario: Báo cáo Code4rena không có heading root cause
- **GIVEN** báo cáo wenwin M03, có tiêu đề, dòng "Submitted by", rồi đến một đoạn mô tả nguyên nhân
- **WHEN** ingestion dựng claim
- **THEN** root cause là đúng đoạn văn đó, và không có lượt gọi model nào để tách claim

#### Scenario: Câu trả lời đầu bị cắt
- **GIVEN** `claimExtractionAttempts` là 2 và lượt tách đầu tiên trả về `finish_reason: length`
- **WHEN** bước tách claim chạy
- **THEN** có đúng một lượt thử lại, cả hai câu trả lời được ghi vào event, và run tiếp tục nếu lượt hai dùng được

#### Scenario: Đoạn trích có escape markdown
- **GIVEN** báo cáo chứa `sashik\_eth` và model chép lại thành `sashik_eth`
- **WHEN** kiểm tra nguyên văn
- **THEN** đoạn trích được chấp nhận; một đoạn không có trong báo cáo vẫn bị loại
