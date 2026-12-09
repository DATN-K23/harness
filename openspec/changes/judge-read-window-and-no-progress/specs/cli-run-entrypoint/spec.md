# CLI Run Entrypoint Delta

## ADDED Requirements

### Requirement: Cờ cửa sổ read_file và ép trả lời khi không tiến triển
`run --finding` SHALL để `readEndLineWindow` và `noProgressForcesAnswer` tắt mặc định. `--read-end-line-window` và `--no-progress-forces-answer` SHALL bật từng cờ, và giá trị SHALL được ghi vào config của run (R1).

#### Scenario: Mặc định
- **WHEN** người dùng chạy `run --finding f.md --snapshot s`
- **THEN** config run ghi `readEndLineWindow: off` và `noProgressForcesAnswer: off`

#### Scenario: Bật cả hai
- **WHEN** người dùng chạy `run --finding f.md --snapshot s --read-end-line-window --no-progress-forces-answer`
- **THEN** config run ghi hai cờ là `on`
