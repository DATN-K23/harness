# Contest PoC Harness Delta

## ADDED Requirements

### Requirement: Tự dò khung test cho PoC
Khi không có dòng cấu hình khớp `treeDigest`, hệ thống SHALL tự dò khung test từ snapshot mà không gọi model. Bộ dò lấy solc và thư mục test từ `foundry.toml` (hoặc từ pragma khi toml không ghi), chọn contract test có sẵn khớp với định danh mà PoC dùng nhất (tính cả contract cha), ưu tiên file mà báo cáo nêu tên khi hoà điểm, và ghi PoC dạng cả contract thành file mới trong thư mục test. Dòng cấu hình khớp SHALL luôn được ưu tiên hơn kết quả dò. Khi dò không ra, run SHALL ghi lý do (`no_foundry`, `no_test_contract`, `no_match`, `no_toolchain`, `ambiguous_poc`) và tiếp tục như Judge tĩnh.

#### Scenario: PoC chỉ là hàm dùng hàm setup của một contract
- **GIVEN** snapshot wenwin không có dòng cấu hình và PoC M03 gọi `initTickets`, `finalizeDraw`, `claimTicket`
- **WHEN** bộ dò chạy
- **THEN** kết quả là `test/Lottery.t.sol`, contract `LotteryTest`, solc lấy từ `foundry.toml`, và `source` là `detected`

#### Scenario: Không contract nào khớp
- **GIVEN** PoC chỉ là hàm và không định danh nào của nó trùng tên khai báo trong contract test nào
- **WHEN** bộ dò chạy
- **THEN** kết quả là `no_match`, Forge không chạy, và verdict không phải invalid

### Requirement: Ghi kết quả dò vào config của run
Run có `--poc` SHALL ghi `localExecution.harness` gồm `source` (`config` hoặc `detected`), phiên bản bộ dò, thư mục gốc Foundry, solc, file và contract. Các giá trị này SHALL nằm trong `policyDigest`, để hai khung khác nhau không dùng chung một profile thực nghiệm.

#### Scenario: Cùng finding, khác nguồn khung
- **GIVEN** cùng một finding chạy một lần với dòng cấu hình và một lần tự dò ra contract khác
- **WHEN** so config của hai run
- **THEN** `harness.source` và `policyDigest` của hai run khác nhau
