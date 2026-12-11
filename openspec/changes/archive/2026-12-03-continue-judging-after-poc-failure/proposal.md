# Proposal: PoC fail thì Judge vẫn chấm tiếp

> Trạng thái: **plan chờ Pon duyệt**. Chưa sửa code.

## Why

Hiện tại, khi PoC chạy mà không pass (assertion fail, lỗi build, hết giờ…), run dừng ngay với verdict `unverified / EXECUTION_FAILED` (`run-stages.ts`, dòng `if (executed.outcome !== "passed") return unverified(...)`). Model không được đọc mã nguồn hay cân nhắc gì thêm.

Đợt so sánh model nhỏ (01–03/12, `docs/judge-reports/contest-poc-small-models.md`) cho thấy cái giá của việc này. PoC của wenwin M04 fail, nên cả 3 model đều dừng ở unverified khi bật `--poc`. Trong khi đó, lượt không PoC của glm chấm đúng là valid. Bật PoC làm kết quả tệ đi, trái với mục đích của PoC.

Prompt `judge-system.v2` đã ghi rằng một lần chạy thất bại không chứng minh claim sai. Vậy PoC fail nên là **một bằng chứng** cho model cân nhắc, chứ không phải điểm dừng.

## Phục vụ câu hỏi nghiên cứu nào

RQ1. Bật `--poc` không được làm giảm khả năng chấm so với không bật. Hành vi mới là tuỳ chọn có cờ (R1), nên vẫn đo được cả hai cách (ablation).

## What Changes

1. Cờ mới trong run config: `continueAfterPocFailure` (mặc định `true` cho run mới chạy với `--poc`; snapshot cũ đọc là `false`, đúng hành vi lúc chạy). CLI thêm `--poc-stop-on-failure` để chạy lại cách cũ.
2. Khi cờ bật và PoC không pass, run **không dừng**. Kết quả chạy được đưa vào context dưới dạng `execution_trace`, giống ca PoC pass. Nội dung gồm loại kết quả (`assertion_failed`, `setup_failed`, `timed_out`…), lý do Forge báo (dòng revert/assertion, vài dòng lỗi build) và câu nhắc "PoC không pass không chứng minh claim sai".
3. Đường dẫn thư mục tạm trong lỗi build được thay bằng `<workspace>`, rồi đi qua bộ lọc secret như mọi trace khác.
4. Những ca vẫn dừng như cũ: `cheat_detected` (invalid), PoC bị từ chối trước khi chạy (`denied`, `unsupported`), và run bị huỷ. Lý do: không có gì đã chạy để làm bằng chứng.

## Không làm

- Không đổi bước tách claim (đó là vấn đề 2, change riêng).
- Không xử lý lỗi mạng tới provider.
- Không đổi cách PoC pass được dùng.
- Không chạy live trong change này. Nếu muốn đo lại trên wenwin thì báo số run và token để Pon duyệt riêng.

## Capabilities

### Modified

- `judge-run-lifecycle`: PoC chạy mà không pass thì tiếp tục chấm với bằng chứng thất bại, khi cờ bật.

## Ảnh hưởng

- Sửa: `packages/core/src/runner/run-stages.ts`, `packages/protocol/src/run-config.ts` (cờ), `packages/cli/src/index.ts` (cờ CLI), `packages/core/src/verification/contest-poc.ts` (trace thất bại có lý do, che đường dẫn tạm).
- Test: thêm ca bật/tắt cờ trong `judge-runner.test.ts`. Các test hiện mong `EXECUTION_FAILED` vẫn giữ, vì chúng chạy với cờ tắt.
