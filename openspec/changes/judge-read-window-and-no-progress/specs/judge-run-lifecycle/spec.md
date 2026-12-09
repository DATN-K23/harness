# Judge Run Lifecycle Delta

## ADDED Requirements

### Requirement: Cửa sổ read_file theo endLine và ép trả lời khi không tiến triển
Khi `readEndLineWindow` là `on`, lời gọi `read_file` có `endLine` nguyên ≥ 1 mà không có `startLine` SHALL đọc `toolOutputMaxLines` dòng kết thúc ở `endLine`, và mô tả `read_file` SHALL nói rõ điều đó. Khi `noProgressForcesAnswer` là `on`, lần dừng `no_progress` đầu tiên của run SHALL NOT kết thúc run; harness SHALL chạy một bước không có tool để hướng đang chờ hoặc pha verdict trả lời bằng bằng chứng đã có, rồi đếm lại streak. Lần `no_progress` tiếp theo SHALL kết thúc run như cũ. Hai cờ SHALL được ghi vào config của run (snapshot cũ đọc ra `off`). Khi cờ tắt, definitions, tham số gọi tool và cách dừng SHALL giữ như trước.

#### Scenario: Chỉ có endLine
- **GIVEN** `readEndLineWindow: on`, `toolOutputMaxLines: 50`
- **WHEN** model gọi `read_file {path, endLine: 975}`
- **THEN** tool đọc dòng 926–975

#### Scenario: Lặp lời gọi y hệt
- **GIVEN** `noProgressForcesAnswer: on`
- **WHEN** model gọi cùng một `read_file` 3 lần liền
- **THEN** bước kế tiếp không có tool, và run đi tiếp tới kết quả thay vì kết thúc `no_progress`

#### Scenario: Cờ tắt
- **GIVEN** cả hai cờ `off`
- **WHEN** model gọi cùng một `read_file` 3 lần liền
- **THEN** run kết thúc `budget_exhausted / no_progress` như trước
