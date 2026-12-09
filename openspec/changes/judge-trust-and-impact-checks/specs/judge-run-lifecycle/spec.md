# Judge Run Lifecycle Delta

## ADDED Requirements

### Requirement: Kiểm vai trò tin cậy và impact trong xác minh hai hướng
Khi cờ `trustCheck` hoặc `impactCheck` là `on`, hai hướng xác minh SHALL dùng prompt v3: cả hai hướng trả thêm `trustedMisuse` (`yes`|`no`|`unclear`), hướng backward trả thêm `actualImpact` (`as_claimed`|`lower`|`none`) và `actualSeverity` (`HIGH`|`MEDIUM`|`LOW`|`NONE`). `blocked` SHALL vẫn chỉ dành cho check đọc được trong mã. Trường mới thiếu hoặc sai giá trị SHALL được đọc là `unclear`, không làm reply bị từ chối. Với verdict valid và consensus `agreed-valid`, harness SHALL áp theo thứ tự: (1) `trustCheck=on` và cả hai hướng `yes` → `invalid / TRUSTED_ROLE_REQUIRED`, chỉ nhận khi dẫn chứng có check vai trò, không thì unverified; (2) `impactCheck=on` và `actualSeverity` LOW/NONE hoặc `actualImpact=none` → `invalid / IMPACT_OVERSTATED`; (3) `impactCheck=on`, `actualImpact=lower` và `actualSeverity` HIGH/MEDIUM → valid với severity đó. Với `trustCheck=on`, hai hướng cùng reachable/reconstructed mà chỉ một hướng `yes` SHALL ra consensus `disputed`. Hai reason code mới SHALL chỉ do harness đặt và SHALL NOT có trong schema verdict của model. `trustCheck` và `impactCheck` SHALL được ghi vào config của run (snapshot cũ đọc ra `off`), và digest prompt hướng SHALL theo bản được dùng.

#### Scenario: Cả hai hướng cần owner làm sai vai trò
- **GIVEN** `trustCheck: on`, hai hướng reachable/reconstructed và cùng `trustedMisuse: yes`, verdict của model là valid HIGH, dẫn chứng có dòng `onlyOwner`
- **WHEN** harness áp luật TV4
- **THEN** verdict là `invalid / TRUSTED_ROLE_REQUIRED`

#### Scenario: Chỉ một hướng nói cần vai trò tin cậy
- **GIVEN** `trustCheck: on`, forward `trustedMisuse: yes`, backward `no`, cả hai reachable/reconstructed
- **WHEN** harness quyết consensus
- **THEN** consensus là `disputed` và verdict không thể là valid

#### Scenario: Impact thật chỉ ở mức Low
- **GIVEN** `impactCheck: on`, consensus `agreed-valid`, backward `actualImpact: lower`, `actualSeverity: LOW`
- **WHEN** model trả verdict valid HIGH có dẫn chứng
- **THEN** verdict là `invalid / IMPACT_OVERSTATED`

#### Scenario: Impact thấp hơn nhưng vẫn Medium
- **GIVEN** `impactCheck: on`, backward `actualImpact: lower`, `actualSeverity: MEDIUM`
- **WHEN** model trả verdict valid HIGH
- **THEN** verdict giữ valid với severity MEDIUM

#### Scenario: Cờ tắt giữ hành vi cũ
- **GIVEN** `trustCheck: off` và `impactCheck: off`
- **WHEN** run chạy xác minh hai hướng
- **THEN** prompt, digest prompt, tool submission, note kết quả và verdict giống hệt trước change
