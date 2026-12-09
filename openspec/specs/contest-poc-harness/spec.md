# contest-poc-harness Specification

## Purpose
Chạy PoC trong báo cáo finding trên mã nguồn contest thật: chọn file test gốc theo contest, đặt PoC, chống gian lận, rồi chạy tự động trên máy với Forge và thư mục làm việc bị khoá.

## Requirements

### Requirement: Khung test theo contest
Hệ thống SHALL đọc khung test từ một file cấu hình đã review, khoá theo `treeDigest` của snapshot. Mỗi mục SHALL ghi thư mục gốc Foundry, phiên bản solc, file và contract test gốc, các mục build cần thiết, và trạng thái `ready | unsupported | needs_fork`. Chỉ mục `ready` có digest khớp mới được chạy PoC. Mọi trường hợp khác SHALL trả lý do `no_harness` và run tiếp tục như Judge tĩnh.

#### Scenario: Snapshot đã bị sửa
- **GIVEN** một mục `ready` cho fjord và một snapshot fjord có `treeDigest` khác
- **WHEN** chạy `run --finding --poc`
- **THEN** không có tiến trình Forge nào chạy, lý do là `no_harness`, và verdict được tạo như khi tắt PoC

#### Scenario: Contest không có test
- **GIVEN** mục `2024-04-renzo` có trạng thái `unsupported`
- **WHEN** một finding của renzo được chạy với `--poc`
- **THEN** run ghi `no_harness` và không coi finding là sai

### Requirement: Đặt PoC mà không sửa PoC
Hệ thống SHALL đặt PoC chỉ có hàm vào cuối contract test gốc, và PoC dạng cả contract vào một file test mới cạnh file gốc. Thân PoC SHALL giữ nguyên từng byte. Hệ thống SHALL chạy đúng một test là hàm của PoC, và kết quả không có test đó SHALL NOT là `passed`.

#### Scenario: PoC chỉ có hàm
- **GIVEN** báo cáo fjord H01 có hàm `testLossOfFunds` và câu "Place the following test in test/unit/unstake.t.sol"
- **WHEN** PoC được đặt
- **THEN** hàm nằm trong `Unstake_Unit_Test`, digest của thân hàm không đổi, và Forge chỉ chạy `testLossOfFunds`

### Requirement: Chống gian lận theo cách dùng cheatcode
Bộ chống gian lận SHALL cho phép cheatcode dựng tình huống (`prank`, `deal`, `warp`, `roll`, `expectRevert`...). Nó SHALL trả `cheat_detected` cho cheatcode chạy lệnh hoặc đọc ghi file (ffi, file, prompt), cho việc gọi thẳng địa chỉ cheatcode, và cho chuỗi chữ ký cheatcode. Nó SHALL trả `unsupported` cho cheatcode cần mạng hoặc biến môi trường (env, rpc, fork, broadcast) và chuỗi URL, cho `etch`, `store` và `mockCall`, và cho mọi trường hợp không chắc chắn, để luật sai không biến một finding đúng thành invalid. Phiên bản bộ luật SHALL được ghi vào config của run.

#### Scenario: PoC thật dùng prank và deal
- **GIVEN** một PoC chỉ dùng `vm.startPrank`, `deal`, `vm.warp` và `vm.expectRevert`
- **WHEN** bộ chống gian lận kiểm tra
- **THEN** kết quả là `ok`

#### Scenario: PoC đọc file nhãn
- **GIVEN** một PoC gọi `vm.readFile("../finding/valid/cases.json")`
- **WHEN** bộ chống gian lận kiểm tra
- **THEN** kết quả là `cheat_detected` và không có tiến trình Forge nào chạy

#### Scenario: Không xác định được đích của mockCall
- **GIVEN** một PoC gọi `vm.mockCall` với địa chỉ tính lúc chạy
- **WHEN** bộ chống gian lận kiểm tra
- **THEN** kết quả là `unsupported` và verdict là unverified, không phải invalid

### Requirement: Khoá Forge và thư mục làm việc
PoC từ báo cáo SHALL chạy tự động sau khi qua chống gian lận, không cần danh sách duyệt tay. Forge SHALL chạy trên host trong thư mục tạm nằm ngoài repo harness và ngoài `contest-dataset`, chép từ snapshot. Env SHALL chỉ gồm các biến harness đặt. Cấu hình SHALL do harness viết (`foundry.toml` của contest không được chép): `ffi=false`, `fs_permissions` chỉ đọc trong thư mục tạm, offline, không `rpc_endpoints`, solc đã ghim. Remapping có đường dẫn tuyệt đối hoặc `..` SHALL bị từ chối. Trước khi chạy, harness SHALL kiểm rằng đường dẫn thật của thư mục tạm không nằm trong hay chứa repo hoặc dataset, và bản chép không có `finding/`, `cases.json`, `pending_review.json`, `.env` hay symlink ra ngoài. Sai một điều thì kết quả SHALL là `unavailable`. Thiếu `forge` hoặc `solc` đã ghim cũng là `unavailable`. Tài liệu SHALL ghi rằng đây là quyền ở tầng ứng dụng, không phải cô lập của hệ điều hành.

#### Scenario: foundry.toml của contest cố mở quyền
- **GIVEN** một snapshot có `foundry.toml` bật `ffi`, cho `fs_permissions` đọc `/` và khai báo `rpc_endpoints`
- **WHEN** PoC chạy
- **THEN** file đó không được chép, Forge chạy với cấu hình của harness (ffi tắt, chỉ đọc thư mục tạm, không rpc), và digest cấu hình được ghi vào config của run

#### Scenario: Luật bị bỏ qua nhưng Forge vẫn chặn đọc file
- **GIVEN** một test nội bộ tắt bộ chống gian lận và chạy PoC gọi `vm.readFile` tới `contest-dataset/<slug>/finding/valid/cases.json` theo đường dẫn tuyệt đối, cùng `vm.envString("DATABASE_URL")`
- **WHEN** Forge chạy PoC
- **THEN** cả hai lệnh đều thất bại và trace không chứa nội dung nhãn

#### Scenario: Bản chép có thư mục nhãn
- **GIVEN** một snapshot lỡ chứa `finding/valid/cases.json`
- **WHEN** harness chuẩn bị thư mục tạm
- **THEN** kết quả là `unavailable` và không có tiến trình Forge nào chạy

#### Scenario: Máy thiếu Forge
- **GIVEN** `--poc` bật và khung `ready`, nhưng máy không có `forge` đúng digest
- **WHEN** tới bước verification
- **THEN** kết quả là `unavailable` và verdict là unverified

#### Scenario: PoC thật cần fork chain
- **GIVEN** một PoC gọi `vm.createSelectFork("mainnet", 19_595_905)` để chạy trên chain thật
- **WHEN** bộ chống gian lận kiểm tra
- **THEN** kết quả là `unsupported`, verdict là unverified, không phải invalid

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
