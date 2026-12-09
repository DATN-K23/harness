# Design: judge-backlog-fixes

## Quyết định

### 1. Thông báo sửa cho hướng xác minh (`directionRepairHint`)
- Chỗ sửa nằm trong nhánh "reply của hướng không parse được" của `judge-step.ts`. Bằng chứng (`verdict.validation_failed`, lượt sửa, `schema_repair_exhausted`) giữ nguyên, chỉ đổi nội dung `system_prompt`.
- Nội dung: câu "Your reply was a verdict." nếu reply có khoá `validity`, `verificationStatus` hoặc `reasonCode`. Sau đó là câu "this step records only the <direction> direction result, not the verdict", danh sách trường không được đưa, và dạng JSON bắt buộc kèm "plus the other fields the direction instructions ask for".
- Không trích kết quả hướng từ một verdict, ví dụ suy `reachability` từ `validity`. Suy như vậy là tự diễn giải câu trả lời của model.

### 2. Docs phải nhắc tên đích (`intentSourceNamesTarget`)
- Áp ngay sau khi parse kết quả hướng và trước `concludeDirection`. Nhờ vậy kết quả ghi vào marker (thứ model và luật intent cùng đọc) đã là `unclear`, và takeover dựng lại đúng trạng thái đó.
- Tên đích lấy từ `targetContracts` (bỏ đường dẫn và đuôi `.sol`) và phần cuối của `targetFunctions` (sau `.` hoặc `:`). So khớp nguyên từ, phân biệt hoa thường, trên các dòng `readCitedSpans` đọc được. Test và mock vốn đã bị loại khỏi `readCitedSpans`.
- Claim không có tên đích thì không kiểm được, nên giữ nguyên câu trả lời. Không trích dòng nào, hoặc trích không đọc được, thì coi như không nhắc tên.
- Giới hạn: docs có nhắc tên đích nhưng bị đọc ngược nghĩa vẫn lọt (titles-M04).

### 3. Kiểm metadata: `:(?!:)`
- Chỉ sửa `prohibitedProseKey`. Đây là bug fix, không có cờ: nó không đổi run nào đã chạy được, chỉ cho chạy các report trước đây bị từ chối nhầm, và chưa run nào có đầu vào này.
- R2 không đổi: `Score: 10`, `"label":` vẫn bị chặn.
- Trên contest-dataset: số report bị chặn giảm từ 50 xuống 43 / 9962 (titles-M02 và 6 report invalid của titles).

### 4. Bỏ `readEndLineWindow`
Snapshot cũ có trường này vẫn parse được, vì Zod bỏ khoá thừa. Không còn code đọc trường này.

### 5. Mặc định
Schema và `JudgeRunner` để tắt, nên digest cũ giữ nguyên. **Quyết định 10/12** (Pon gõ "bật 2 cờ", 09/12 19:40 UTC, sau đợt 10 ca ở 200k: đúng nhãn 6/11, không còn ca hết lượt sửa, cờ intent hạ 2 ca và không hạ nhầm ca nào): CLI bật cả hai mặc định. Tắt bằng `--no-direction-repair-hint` và `--no-intent-source-names-target`, giống cách làm với `trustCheck`.
