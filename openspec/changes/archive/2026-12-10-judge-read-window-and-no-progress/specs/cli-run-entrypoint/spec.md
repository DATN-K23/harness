# CLI Run Entrypoint Delta

## ADDED Requirements

### Requirement: Cờ ép trả lời khi không tiến triển
`run --finding` SHALL để `noProgressForcesAnswer` tắt mặc định. `--no-progress-forces-answer` SHALL bật cờ, và giá trị SHALL được ghi vào config của run (R1).

#### Scenario: Mặc định
- **WHEN** người dùng chạy `run --finding f.md --snapshot s`
- **THEN** config run ghi `noProgressForcesAnswer: off`

#### Scenario: Bật
- **WHEN** người dùng chạy `run --finding f.md --snapshot s --no-progress-forces-answer`
- **THEN** config run ghi cờ là `on`
