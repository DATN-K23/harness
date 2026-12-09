# Proposal: chạy PoC trong báo cáo trên contest thật

> Trạng thái: **bản nháp chờ đội duyệt**. Chưa sửa code. Các chỗ cần đội chốt nằm ở mục "Câu hỏi mở" trong `design.md`.

## Why

PR #15 đã chứng minh đường chạy Foundry hoạt động, nhưng chỉ trên một fixture tổng hợp (`reviewed-value`). Với contest thật thì Judge vẫn chưa bao giờ chạy PoC:

- `run --finding` cố định `enablePocExecution: false` và dùng `unavailableVerification` (`packages/cli/src/index.ts`).
- PoC đọc từ báo cáo luôn bị đánh dấu "chỉ là văn bản" (`fixtureEligible: false`), nên không tới được bước chống gian lận.
- Bộ kiểm tra fixture cấm mọi token `vm` và `assembly`, trong khi PoC thật gần như đều dùng `vm.prank`, `vm.warp`, `deal`.
- Bộ lọc `ConservativePocPolicy` của server chặn cả `deal(`, nên cũng không dùng được.
- Không biết dán PoC vào file test nào của mỗi contest.
- Bộ chép snapshot cho Forge chỉ nhận `src|lib/*.sol` cùng một `foundry.toml` cố định, nên chưa build được contest thật (thiếu `test/`, remappings).
- Foundry chỉ ghim mã băm cho Linux ARM64.

Số liệu từ `contest-dataset` (đếm khối code trong báo cáo valid): 104/253 báo cáo có PoC dạng test Foundry, trong đó **72 chỉ là một hàm `test...`** cần dán vào file test có sẵn, 32 là cả contract.

## Phục vụ câu hỏi nghiên cứu nào

RQ1 (độ chính xác của Judge, và vì Judge là bước kiểm chứng của Audit nên gián tiếp cả Audit). Chạy được PoC cho thêm bằng chứng chạy thật bên cạnh lập luận từ mã nguồn. Bật/tắt PoC là một cột ablation riêng.

## What Changes

1. **Khung test cho từng contest.** Mỗi contest có một dòng cấu hình: file test gốc, tên contract test, phiên bản solc, thư mục gốc Foundry, có cần fork hay không. 19/22 contest có test Foundry sẵn. `renzo`, `stakelink`, `swan-dria` ghi `unsupported` ở bản đầu. Contest cần fork (`revert-lend`, `fjord` và phần router của `spectra`) xem câu hỏi mở Q3.
2. **Chống gian lận theo cách dùng, không theo từ khoá.** Cho phép cheatcode dựng tình huống (`prank`, `deal`, `warp`, `roll`, `expectRevert`, `label`...). Chặn cheatcode thoát ra ngoài (`ffi`, đọc/ghi file, biến môi trường, RPC, fork) và kiểu gian lận rõ ràng (ghi đè mã hoặc storage của contract đích, gọi thẳng địa chỉ cheatcode). Trường hợp nghi ngờ trả về `unsupported`, nghĩa là chưa kiểm chứng được, không bị xử là finding sai.
3. **Nối vào `run --finding`** với cờ mới `--poc`, mặc định tắt. Cờ và danh tính của khung test, image, bộ luật được ghi vào config của run (R1).
4. **Không dùng Docker, chạy tự động trên máy theo kiểu OpenCode (ý của Bảo An).** Không có danh sách duyệt tay. Harness chặn lệnh cấm (`ffi` tắt, chống gian lận) và chặn file ngoài thư mục làm việc (`fs_permissions` chỉ đọc bản chép snapshot nằm ngoài repo và dataset). Env bị xoá, RPC tắt. Rủi ro R2 còn lại ghi ở `design.md` §1.
5. **Ghim Foundry cho nhiều nền tảng**: linux x86_64 (máy Pon, cần cho chạy thử), linux arm64 (đã có), macOS arm64, macOS x86_64, cùng các bản solc mà 19 contest cần.
6. **Chạy thử tối thiểu** trên `2023-03-wenwin` M03 (`design.md` mục "Chạy thử tối thiểu").

## Không làm (non-goals)

- Không sửa PoC của người nộp. Chỉ đặt hàm vào đúng chỗ, không viết lại.
- Không làm state probe cho contest thật (`maxProbeRuns` vẫn là 0).
- Không bật PoC cho `cli:judge` hay server. Server vẫn trả `unavailable`. Đây là việc sau.
- Không tự viết test cho `renzo`, `stakelink`, `swan-dria` trong change này.
- Không chạy live LLM khi chưa duyệt. Nghiệm thu dùng provider kịch bản cộng với Forge thật trên máy.
- Không thay đổi cách chấm điểm. Kết quả PoC chỉ là bằng chứng, không tự quyết verdict.

Đây là MVP, không phải cắt bỏ khỏi dự án. Fork, ba contest thiếu test và state probe vẫn là nghĩa vụ của dự án đầy đủ.

## Capabilities

### New

- `contest-poc-harness`: cấu hình khung test theo contest, cách đặt PoC, chống gian lận, khoá Forge và kiểm thư mục làm việc khi chạy trên máy.

### Modified

- `local-execution`: cho phép PoC báo cáo chạy trên host sau chống gian lận, với Forge bị khoá. Ghim toolchain theo từng nền tảng.
- `cli-run-entrypoint`: thêm `--poc` cho `run --finding`.
- `judge-run-lifecycle`: PoC từ báo cáo được đi qua chống gian lận khi `--poc` bật và contest có khung test.

## Ảnh hưởng

- `packages/core/src/verification/`: thêm host verifier cho contest, bộ đặt PoC, bộ ghi đè cấu hình Forge và bộ luật chống gian lận mới. Tái dùng `classifyFoundryResult`, `createLocalExecution` và `tokensOf`.
- `packages/core/src/ingestion/report-poc-artifact.ts`: nhận cả PoC chỉ có hàm.
- `packages/protocol/src/run-config.ts`: thêm digest khung test, bản ghi đè Forge và bộ luật vào `localExecution`.
- `packages/cli/src/index.ts`: cờ `--poc`, nối verifier và sanitizer thật.
- Máy chạy `--poc` cần `forge` và `solc` đúng bản đã ghim. Thiếu thì kết quả PoC là `unavailable` và run vẫn chạy như Judge tĩnh. Không cần Docker.
