# CLI Run Entrypoint Delta

## ADDED Requirements

### Requirement: Cờ --poc cho run --finding
Lệnh `run --finding` SHALL nhận cờ `--poc`, mặc định tắt. Khi tắt, hành vi SHALL giống hệt hiện nay. Khi bật, CLI SHALL dùng bộ chống gian lận của PoC báo cáo và host verifier cho contest. CLI SHALL ghi `enablePocExecution`, backend, digest của khung test, bản ghi đè Forge, bộ luật và toolchain cùng các giới hạn thời gian và output vào config, telemetry và snapshot bất biến của run. `--poc` SHALL vẫn bị từ chối với `cli:judge` cho tới khi server hỗ trợ.

#### Scenario: Bật và tắt cho config khác nhau
- **GIVEN** cùng finding và snapshot
- **WHEN** chạy một lần có `--poc` và một lần không
- **THEN** hai run có config digest khác nhau và run không có `--poc` không gọi verifier

#### Scenario: Chạy offline với --mock
- **WHEN** người dùng chạy `run --finding f.md --snapshot s --poc --mock`
- **THEN** CLI dùng provider kịch bản và store trong bộ nhớ, không cần provider hay DB. PoC vẫn chạy bằng Forge thật nếu máy có toolchain đã ghim
