# Secure Source Tools Delta

## ADDED Requirements

### Requirement: Nhận tài liệu công khai khi ingest snapshot
Khi ingest với `includeDocs`, snapshot SHALL giữ thêm tệp `.md` ở gốc repo và dưới `docs/`, ngoài các include root. Tệp hay thư mục có đoạn đường dẫn chứa `finding`, `report`, `judg`, `adjudic`, `ground`, `label` hoặc `score`, và tệp `cases.json`, SHALL NOT được nhận (R2). Các luật deny sẵn có SHALL vẫn chạy trước. Tài liệu đã nhận SHALL được liệt kê, theo thứ tự, trong `manifest.docs`. Manifest có `docs` không thuộc `files` SHALL bị từ chối. Không có `includeDocs` thì ingest SHALL giữ hành vi cũ, và manifest không có `docs`.

#### Scenario: Tài liệu công khai được giữ, tệp nhãn bị loại
- **GIVEN** repo có `src/A.sol`, `README.md`, `KNOWN_ISSUES.md`, `docs/a.md`, `docs/findings/x.md`, `report.md`, `findings.md`, `finding/valid/cases.json`, `test/findings.md`
- **WHEN** ingest với include root `src` và `includeDocs`
- **THEN** snapshot chỉ có `src/A.sol`, `README.md`, `KNOWN_ISSUES.md`, `docs/a.md`, và `manifest.docs` liệt kê ba tài liệu

#### Scenario: Không bật includeDocs
- **WHEN** ingest cùng repo với include root `src`
- **THEN** snapshot chỉ có `src/A.sol` và manifest không có `docs`
