# CLI Run Entrypoint Delta

## ADDED Requirements

### Requirement: Cờ sửa thông báo hướng và kiểm nguồn intent
`run --finding` SHALL bật `directionRepairHint` và `intentSourceNamesTarget` mặc định. `--no-direction-repair-hint` và `--no-intent-source-names-target` SHALL tắt từng cờ, và giá trị SHALL được ghi vào config của run (R1).

#### Scenario: Mặc định
- **WHEN** người dùng chạy `run --finding f.md --snapshot s`
- **THEN** config run ghi `directionRepairHint: on` và `intentSourceNamesTarget: on`

#### Scenario: Tắt cả hai
- **WHEN** người dùng chạy `run --finding f.md --snapshot s --no-direction-repair-hint --no-intent-source-names-target`
- **THEN** config run ghi hai cờ là `off`
