# Judge Run Lifecycle Delta

## ADDED Requirements

### Requirement: Kiểm hành vi có chủ đích và trust unclear trong xác minh hai hướng
Khi cờ `trustUnclearBlocksValid` hoặc `intentCheck` là `on`, hai hướng xác minh SHALL dùng prompt v4. Prompt v4 thêm `intendedBehavior` (`yes`|`no`|`unclear`) và `intendedBehaviorSource` (`file:start-end`), coi contract/tham số do vai trò tin cậy cấu hình sai là `trustedMisuse: yes`, và định nghĩa reachable là đạt được thay đổi trạng thái report mô tả. `intendedBehavior` thiếu hoặc sai giá trị SHALL được đọc là `unclear`. Với `trustCheck=on` và `trustUnclearBlocksValid=on`, hai hướng reachable/reconstructed mà một hướng trust `unclear` SHALL ra consensus `disputed`. Với `intentCheck=on`, consensus đã có (kể cả `agreed-invalid`), cả hai hướng `intendedBehavior: yes`, và harness đọc được dòng trích dẫn của mỗi hướng trong snapshot, verdict SHALL là `invalid / INTENDED_BEHAVIOR` do harness dựng, với bằng chứng là các dòng đã đọc, không cần guard trong mã. Đường dẫn trích dẫn khớp đúng một tệp trong snapshot SHALL được ưu tiên. Trích dẫn trỏ vào test hoặc mock (`test/`, `tests/`, `mocks/`, `Mock*.sol`, `*.t.sol`, `*.test.*`, `*.spec.*`) SHALL NOT được tính là tài liệu. Trích dẫn không resolve được SHALL làm luật bị bỏ qua. `INTENDED_BEHAVIOR` SHALL chỉ do harness đặt và SHALL NOT có trong schema verdict của model. Hai cờ SHALL được ghi vào config của run (snapshot cũ đọc ra `off`).

#### Scenario: Hai hướng trích tài liệu nói hành vi là có chủ đích
- **GIVEN** `intentCheck: on`, forward reachable, backward blocked, hai hướng `intendedBehavior: yes` với `intendedBehaviorSource: src/Vault.sol:1-2`
- **WHEN** harness đọc trạng thái hai hướng
- **THEN** verdict là `invalid / INTENDED_BEHAVIOR`, có bằng chứng `src/Vault.sol:1-2`, và không cần thêm lượt gọi model cho verdict

#### Scenario: Hai hướng cùng blocked và trích tài liệu nói hành vi có chủ đích
- **GIVEN** `intentCheck: on`, consensus `agreed-invalid`, hai hướng `intendedBehavior: yes` trích `README.md:30-31` có trong snapshot, verdict của model không dẫn guard nào
- **WHEN** harness áp luật
- **THEN** verdict là `invalid / INTENDED_BEHAVIOR`, không cần guard trong mã

#### Scenario: Trích dẫn từ test không phải tài liệu
- **GIVEN** `intentCheck: on`, hai hướng `intendedBehavior: yes` chỉ trích `test/StakedTokenLock.t.sol:78-88`
- **WHEN** harness áp luật
- **THEN** luật bị bỏ qua

#### Scenario: Trích dẫn không có trong snapshot
- **GIVEN** `intentCheck: on`, hai hướng `intendedBehavior: yes` với `src/Vault.sol:900-901` ngoài phạm vi tệp
- **WHEN** harness áp luật
- **THEN** luật bị bỏ qua và verdict không phải `INTENDED_BEHAVIOR`

#### Scenario: Trust unclear chặn valid
- **GIVEN** `trustCheck: on`, `trustUnclearBlocksValid: on`, forward reachable với trust `unclear`, backward reconstructed với trust `no`
- **WHEN** harness quyết consensus
- **THEN** consensus là `disputed` và verdict không thể là valid

#### Scenario: Cờ tắt giữ hành vi cũ
- **GIVEN** `trustUnclearBlocksValid: off` và `intentCheck: off`
- **WHEN** run chạy xác minh hai hướng
- **THEN** prompt, digest prompt, tool submission và verdict giống hệt trước change

### Requirement: Claim về hàm contract không khai báo
Khi cờ `missingFunctionClaims` là `on` và không resolve được target theo cách thường, ingestion SHALL nhận tham chiếu `Contract.function` có contract là `contract` hoặc `abstract contract` trong mã của dự án (không phải lib, test, mock, script) nhưng không khai báo hàm đó, với `targetSource: missing_function`. Interface và contract chỉ có trong mã ngoài dự án SHALL NOT được nhận. Cờ SHALL được ghi vào config của run (snapshot cũ đọc ra `off`).

#### Scenario: Hàm kế thừa từ thư viện
- **GIVEN** `missingFunctionClaims: on`, report nhắm `FeeManager.grantRoles`, `FeeManager` kế thừa `grantRoles` từ lib và không khai báo nó
- **WHEN** ingestion chạy
- **THEN** claim nhắm `FeeManager.grantRoles` với `targetSource: missing_function`

#### Scenario: Cờ tắt
- **GIVEN** `missingFunctionClaims: off` và cùng report
- **WHEN** ingestion chạy
- **THEN** kết quả là `incomplete / target_not_found`
