# Judge Run Lifecycle Delta

## ADDED Requirements

### Requirement: PoC báo cáo được đi qua chống gian lận khi có khung test
Khi `enablePocExecution` bật và snapshot có khung test `ready` khớp digest, PoC lấy từ báo cáo SHALL được coi là đủ điều kiện chạy và đi qua sanitizer rồi verification. Khi không có khung, PoC SHALL vẫn chỉ là bằng chứng văn bản như hiện nay. Kết quả PoC SHALL chỉ là bằng chứng cho Judge. `passed` SHALL NOT tự tạo verdict valid, và lỗi chạy hay `unavailable` SHALL NOT tạo verdict invalid.

#### Scenario: PoC chạy pass
- **GIVEN** `--poc` bật, khung wenwin `ready`, PoC M03 qua chống gian lận
- **WHEN** Forge báo test của PoC `passed`
- **THEN** trajectory ghi `runtimeEvidence` gắn digest, và verdict vẫn do bước Judge quyết định

#### Scenario: Không có khung test
- **GIVEN** `--poc` bật nhưng không có khung khớp snapshot
- **WHEN** run chạy
- **THEN** sanitizer và verifier không được gọi và run ghi lý do `no_harness`
