# Proposal: tự dò khung test cho PoC

> Trạng thái: Pon đã duyệt hướng làm (30/11/2026). Change này nối tiếp `add-contest-poc-execution` (phần A đã xong) và thay task B.2 của change đó.

## Why

Hiện tại muốn chạy PoC thì mỗi contest phải có một dòng viết tay trong `config/contest-poc-harness.json`: file test gốc, contract, bản solc. Mới chỉ có wenwin. Viết tay 19 contest vừa chậm, vừa sai ở những chỗ PoC phải dán vào contract khác file mặc định. Ví dụ ở wenwin, M07 cần `StakingTest` chứ không phải `LotteryTest`.

Mọi thông tin đó đã có sẵn trong snapshot:
- `foundry.toml` cho bản solc, thư mục src/test/lib và các mục build.
- Các contract test có sẵn cho biết PoC dùng hàm setup và biến trạng thái nào.

Vì vậy harness có thể tự dò, không cần model và không tốn token.

## Phục vụ câu hỏi nghiên cứu nào

RQ1: tăng số finding có PoC chạy được để so có và không có `--poc` (khoảng 104/253 báo cáo có PoC). Cách dò là thuật toán cố định, có phiên bản, và kết quả dò được ghi vào config của run (R1).

## What Changes

1. **Bộ dò** `detectPocHarness`. Đầu vào là snapshot, PoC và báo cáo (để đọc gợi ý file). Đầu ra là thư mục gốc Foundry, solc, các mục build, file và contract để dán PoC. Không dò ra thì trả lý do, và PoC không chạy (run vẫn tiếp tục như Judge tĩnh).
2. **Thứ tự ưu tiên**: nếu `config/contest-poc-harness.json` có dòng khớp `treeDigest` thì dùng dòng đó (ghi đè). Không có thì tự dò.
3. **Ghi R1**: `localExecution.harness` gồm `source` (`config` hoặc `detected`), phiên bản bộ dò, thư mục gốc, solc, file và contract.
4. **Ghim thêm solc linux-x64** cho các phiên bản mà 19 contest cần, mã băm lấy từ `binaries.soliditylang.org`.
5. **Đo**: chạy bộ dò và Forge trên mọi PoC của các contest có test Foundry, không gọi model. Báo tỉ lệ dò ra, tỉ lệ chạy được, và tỉ lệ khớp với file mà báo cáo tự ghi.

## Không làm

- Không dùng model để dò. Không sửa PoC.
- Không xử lý contest cần fork (PoC gọi fork vẫn bị chống gian lận chặn) và contest không có test Foundry (`renzo`, `stakelink`, `swan-dria`).
- Không chạy live. Đợt so sánh model nhỏ được duyệt riêng.
- Không ghim toolchain cho macOS và arm64 (task B.1 của change trước).

## Capabilities

### Modified

- `contest-poc-harness`: thêm yêu cầu tự dò khung test và ghi kết quả dò.

## Ảnh hưởng

- Thêm mới `packages/core/src/verification/contest-detect.ts` cùng test.
- Sửa nhỏ `contest-poc.ts` (bảng ghim solc, PoC dạng cả contract không cần đọc file gốc) và `protocol/run-config.ts` (thêm trường `harness`).
- `packages/cli/src/index.ts`: lấy dòng cấu hình nếu có, không có thì tự dò.
- `docs/judge-reports/contest-poc-detect-check.md`: kết quả đo.
