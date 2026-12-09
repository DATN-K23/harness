# Judge Run Lifecycle Delta

## ADDED Requirements

### Requirement: Sửa lỗi tồn đọng của hướng xác minh và report
Khi `directionRepairHint` là `on` và reply của một hướng xác minh không parse được, thông báo sửa SHALL nêu đây là bước kết quả hướng chứ không phải verdict, SHALL đưa dạng JSON của hướng đó, và SHALL nói rõ reply là verdict khi reply có `validity`, `verificationStatus` hoặc `reasonCode`. Khi `intentSourceNamesTarget` là `on`, câu trả lời `intendedBehavior: yes` của một hướng SHALL được ghi thành `unclear` nếu các dòng nó trích không nhắc tên contract hoặc hàm đích nào của claim. Hai cờ SHALL được ghi vào config của run, snapshot cũ đọc ra `off`, và khi tắt hành vi SHALL như trước. Bộ kiểm metadata của report SHALL NOT coi một từ đứng trước `::` (toán tử phạm vi Solidity) là khoá metadata.

#### Scenario: Hướng trả verdict
- **GIVEN** `directionRepairHint: on`
- **WHEN** ở bước forward model trả một verdict JSON
- **THEN** thông báo sửa bắt đầu bằng "Your reply was a verdict." và chứa dạng `{"reachability": …, "explanation": …}`

#### Scenario: Docs không nhắc đích
- **GIVEN** `intentSourceNamesTarget: on`, claim nhắm `ERC7575VaultUpgradeable.fulfillRedeem`
- **WHEN** một hướng trả `intendedBehavior: yes` và trích các dòng không nhắc hai tên đó
- **THEN** kết quả hướng được ghi với `intendedBehavior: unclear`

#### Scenario: Toán tử phạm vi Solidity trong report
- **WHEN** report chứa `` `TitlesCore::createEdition` ``
- **THEN** report không bị từ chối vì metadata
