# audit-goal-generation Specification

## Purpose
Quy định đầu vào và đầu ra của B1, cách ghi nhận cấu hình và cách tách dữ liệu dùng để chấm điểm khỏi dữ liệu của lần chạy.

## Requirements

### Requirement: Đầu vào chỉ là code
Khâu B1 SHALL chỉ nhận `cards.json` và tuỳ chọn `graphs.json`. Nó SHALL dừng với lỗi R2 khi có card đến từ thư mục finding/report hoặc file `cases.json`, `CASES_LOG.md`, `meta.json`, và request gửi model SHALL không chứa trường nhãn của dataset.

#### Scenario: Card lấy từ thư mục findings
- **GIVEN** `cards.json` có card với `file` là `test/findings/PoC.sol`
- **WHEN** chạy `runGoalStage`
- **THEN** khâu dừng với lỗi chứa `R2` và không gọi model

### Requirement: Chọn hàm điểm vào và phủ contract
B1 SHALL chọn tối đa `maxEntries` hàm public/external không phải view/pure có ghi state (kể cả ghi qua hàm được gọi). Khi `targeting` có `coverage`, mỗi contract có hàm đủ điều kiện SHALL được giữ ít nhất 1 chỗ trước khi chia theo điểm.

#### Scenario: Contract nhỏ khi trần chật
- **GIVEN** `maxEntries=2` và contract `Rewards` chỉ có 1 hàm ghi state, điểm thấp
- **WHEN** chọn hàm với `targeting=function,coverage`
- **THEN** `Rewards.notify` được chọn, và khi bỏ `coverage` thì không được chọn

### Requirement: Luồng xuyên hàm
Khi `targeting` có `flow`, B1 SHALL dựng tối đa `maxFlows` luồng (chuỗi gọi xuyên contract, cặp ghi-đọc chung biến state), giới hạn bằng `flowTokenCap` chứ không bằng số bước nhảy, và SHALL nối lời gọi interface về hàm cài đặt duy nhất.

#### Scenario: Lời gọi qua interface
- **GIVEN** fixture wenwin, `Staking.getReward` gọi `ILottery.claimRewards`
- **WHEN** dựng luồng
- **THEN** có luồng bắt đầu ở `Staking.getReward` đi qua `Lottery.claimRewards`

### Requirement: Bước và goal được kiểm trước khi dùng
Mỗi reply của model SHALL được kiểm (dòng nằm trong hàm, `kind` hợp lệ, đúng thứ tự, không có từ đánh giá khi `neutralLint` bật; mã card và bước có thật). Reply sai SHALL được hỏi lại tối đa `maxRepairAttempts` lần; sau đó mục tiêu bị bỏ và ghi vào trace, không làm hỏng các mục tiêu khác.

#### Scenario: Bước có từ đánh giá
- **GIVEN** `neutralLint=true`
- **WHEN** model trả `action` là "This is vulnerable to reentrancy" ở cả hai lượt
- **THEN** mục tiêu đó có `status: skipped`, lý do `invalid_reply`, và `producer.flags.targetsSkipped` tăng

### Requirement: Đầu ra hợp lệ và tái lập
`goals.json` SHALL qua `GoalsFileSchema` và `checkAuditArtifactLinks` không lỗi, có tối đa `maxGoalsTotal` goal, goal theo luồng không quá `floor(flowGoalShare × maxGoalsTotal)`, `priors` rỗng. Với cùng đầu vào và reply, kết quả SHALL giống nhau bất kể `concurrency`.

#### Scenario: Chạy song song
- **GIVEN** cùng cards, graphs và gateway giả
- **WHEN** chạy với `concurrency=1` và `concurrency=4`
- **THEN** danh sách goal giống hệt nhau

### Requirement: Cờ cấu hình được ghi lại (R1)
Mọi tuỳ chọn của `GoalConfig` và digest hai prompt SHALL được ghi vào `goals.json` `producer.flags`, cùng `inputTextFallback`, `graphsProvided`, `modelCalls`, `totalTokens`, `truncated`. Giá trị sai SHALL báo lỗi thay vì tự sửa.

#### Scenario: Đổi trần qua CLI
- **GIVEN** `audit-goal --run <dir> --set maxGoalsTotal=4`
- **WHEN** chạy xong
- **THEN** `goals.json` có `producer.flags.maxGoalsTotal = 4` và tối đa 4 goal

### Requirement: Scorer tách khỏi B1
`audit-goal-score` SHALL là nơi duy nhất đọc `cases.json`, chấm theo trùng symbol (`selectionCeiling`, `entryHit`, `focusHit`, `focusRequiredRecall`, `contractCoverage`, `flowHit`, `onTargetRate`) và ghi `<run>/eval/goal-eval.json`.

#### Scenario: Case ngoài phạm vi card
- **GIVEN** case có `target_entrypoint` không có trong cards
- **WHEN** chấm
- **THEN** case nằm trong `outOfScopeCases` và không tính vào mẫu số
