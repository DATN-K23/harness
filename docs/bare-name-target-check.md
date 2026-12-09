# Kiểm luật target từ tên hàm trần (05/12/2026, change `resolve-bare-function-targets`)

Không gọi model, 0 token. Phạm vi: 253 báo cáo valid, mỗi contest dùng snapshot mã của chính nó. So sánh `SnapshotIngestion` khi tắt và khi bật luật tên hàm trần (`bareNames`).

| Ingestion (tắt → bật luật) | Số báo cáo |
|---|---:|
| Đã có target từ tham chiếu trong báo cáo, không đổi | 152 |
| Thiếu target → **có target từ tên hàm trần** | **34** |
| Thiếu target → vẫn thiếu (tên trùng ở nhiều contract, không có trong mã, hoặc không nhắc tên hàm) | 34 |
| Thiếu cả target lẫn trường khác → có target, chỉ còn thiếu trường khác | 2 |
| Thiếu trường khác (root cause, impact), không liên quan target | 29 |
| Báo cáo không hợp lệ | 2 |

## So với nhãn (chỉ ở phía chấm, harness không đọc)

Trong 34 target từ tên hàm trần, có 27 target có nhãn `target_entrypoint` để so:
- **12 trùng nhãn**, ví dụ wenwin M03 → `Lottery.claimWinningTickets` và pooltogether H01 → `PrizeVault.claimYieldFeeShares`.
- 15 khác nhãn. Phần lớn là hàm báo cáo bàn tới, không phải hàm kẻ tấn công gọi vào. Ví dụ decent M01: luật chọn `StargateBridgeAdapter.sgReceive`, nhãn là `UTB.bridgeAndExecute`.

Luật cũ (tham chiếu có sẵn trong báo cáo) cũng chỉ trùng nhãn khoảng 40%. Câu hỏi target nên là "hàm báo cáo bàn tới" hay "entrypoint" đã được tách thành việc riêng.

## Cờ (R1)

`bareNameTargets` trong config run (snapshot cũ đọc ra `off`):
- `off`: không dùng luật này.
- `fallback`: luật chỉ quyết sau lượt tách cuối của model. Khi bước tách claim tắt thì luật quyết ngay.
- `first`: luật quyết trước, không gọi model nếu ra target.

CLI `run --finding` mặc định là `fallback` (`--bare-name-targets`). Gọi thẳng `JudgeRunner` mà không đặt cờ, ví dụ từ server, thì là `off`. Nguồn target (`explicit`, `reference`, `bare_name`, `model`) được ghi vào `stage.finished` của bước ingestion và bước claim_extraction.

## Chạy offline wenwin M03 (`--mock`, bước tách claim tắt)

| Cờ | Ingestion |
|---|---|
| `first` | ok, target `Lottery.claimWinningTickets` (nguồn `bare_name`) |
| `fallback` | ok (bước tách claim tắt, nên luật quyết ngay) |
| `off` | thiếu target (`CLAIM_INCOMPLETE`) |

## Kiểm thử

typecheck 6/6. Test: core 1.110 pass, 1 fail (`disk-snapshot-e2e`, có sẵn từ trước); protocol 172, cli 84, server 73, llm 50, schema 2. Demo 6 kịch bản và stress 100 run: 0 lỗi.
