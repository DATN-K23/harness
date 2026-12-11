# CLI Run Entrypoint Delta

## ADDED Requirements

### Requirement: Cờ ý đồ chỉ từ docs
`run --finding` SHALL để `intentDocsOnly` tắt mặc định, và `--intent-docs-only` SHALL bật nó và ghi vào config của run (R1).

#### Scenario: Bật
- **WHEN** người dùng chạy `run --finding f.md --snapshot s --intent-docs-only`
- **THEN** config run ghi `intentDocsOnly: on`
