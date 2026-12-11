# Judge Run Lifecycle Delta

## ADDED Requirements

### Requirement: Ép trả lời khi không tiến triển
Khi `noProgressForcesAnswer` là `on`, lần dừng `no_progress` đầu tiên của run SHALL NOT kết thúc run; harness SHALL chạy một bước không có tool để hướng đang chờ hoặc pha verdict trả lời bằng bằng chứng đã có, rồi đếm lại streak. Lần `no_progress` tiếp theo SHALL kết thúc run như cũ. Cờ SHALL được ghi vào config của run (snapshot cũ đọc ra `off`). Khi cờ tắt, cách dừng SHALL giữ như trước.

#### Scenario: Lặp lời gọi y hệt
- **GIVEN** `noProgressForcesAnswer: on`
- **WHEN** model gọi cùng một `read_file` 3 lần liền
- **THEN** bước kế tiếp không có tool, và run đi tiếp tới kết quả thay vì kết thúc `no_progress`

#### Scenario: Cờ tắt
- **GIVEN** cờ `off`
- **WHEN** model gọi cùng một `read_file` 3 lần liền
- **THEN** run kết thúc `budget_exhausted / no_progress` như trước
