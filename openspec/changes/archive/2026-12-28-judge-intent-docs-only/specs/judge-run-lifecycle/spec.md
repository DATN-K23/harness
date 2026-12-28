# Judge Run Lifecycle Delta

## ADDED Requirements

### Requirement: Ý đồ chỉ được dẫn từ file docs
Khi `intentDocsOnly` là `on`, câu trả lời `intendedBehavior: yes` của một hướng xác minh SHALL được ghi thành `unclear` trừ khi có ít nhất một đoạn trích đọc được và mọi đoạn trích đọc được đều thuộc file docs (`.md`, `.markdown`, `.txt`, `.rst`, `.adoc`). Cờ SHALL được ghi vào config của run, snapshot cũ đọc ra `off`, và khi tắt hành vi SHALL như trước.

#### Scenario: Trích chính đoạn code bị báo lỗi
- **GIVEN** `intentDocsOnly: on`
- **WHEN** một hướng trả `intendedBehavior: yes` và trích `src/ERC7575VaultUpgradeable.sol:790-812`
- **THEN** kết quả hướng được ghi với `intendedBehavior: unclear`

#### Scenario: Trích README
- **GIVEN** `intentDocsOnly: on`
- **WHEN** một hướng trả `intendedBehavior: yes` và trích `README.md:34-38`
- **THEN** câu trả lời giữ `yes`
