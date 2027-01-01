## Why

Báo cáo B3 trước đây chỉ có tổng token và trạng thái chung, chưa tách được nguyên nhân dừng của từng goal, chưa thống kê token lý luận/cache hay chi phí USD có đơn giá xác nhận, và chưa phân biệt rõ câu trả lời đúng với việc goal được trả lời. Các lần chạy thực tế cũng cho thấy model có thể trả văn xuôi thay vì JSON hoặc chạm ngân sách, khiến goal bị tính là hoàn thành hoặc mất chi phí đã dùng.

## What Changes

- Hậu kiểm B3 theo goal: phân loại nguyên nhân dừng thống nhất (`run_budget`, `stage_budget`, `context_window`, `budget_unknown`, `invalid_reply`, `incomplete`, `provider_error`, `cancelled`, ...), kiểm tra nhiều giới hạn chạm đồng thời và không coi phản hồi không hợp lệ là đã trả lời. Ghi nhận token lý luận/cache, chi phí USD khi mọi lượt có đơn giá, kể cả lượt bị hủy/lỗi, và cộng token của lượt sửa JSON.
- Hợp đồng sử dụng provider: giữ `reasoningTokens`/`cachedTokens` khi provider cung cấp, cộng dồn qua các lượt; CLI B3 nhận `MODEL_INPUT_COST_PER_MTOK` và `MODEL_OUTPUT_COST_PER_MTOK` khi đã có đơn giá xác nhận.
- Cải thiện B3: thêm tối đa một lượt sửa JSON có kiểm soát khi phản hồi sai định dạng, cấu hình ngân sách riêng `--max-run-tokens` và số lượt sửa `--repair-attempts`.
- Benchmark giả lập B3 trên bộ dữ liệu tổng hợp cố định 10 tác vụ đọc hiểu code với đầu vào ngắn/vừa/dài: cùng đầu vào cho các model, lưu cấu hình và Git commit, lặp nhiều lần và thống kê trung bình/trung vị/độ lệch chuẩn; đánh giá chất lượng câu trả lời tách khỏi tỷ lệ hoàn thành. Kiểm thử trả lời dài bất thường, ngân sách thiếu, token khi retry, chi phí khi hủy/thất bại và goal chưa trả lời.

## Capabilities

### New Capabilities

- `b3-accounting-benchmark`: hậu kiểm chi phí B3 theo goal, sử dụng chi tiết token/giá của provider, sửa JSON có giới hạn và benchmark giả lập 10 tác vụ.

### Modified Capabilities

Không có.

## Impact

- `packages/protocol`: trường tùy chọn `reasoningTokens`, `cachedTokens` trong `TokenUsage`.
- `packages/llm`: map token chi tiết từ phản hồi provider.
- `packages/core`: cộng dồn token chi tiết trong runner, lượt sửa JSON trong B3, export `parseJsonObject`/`FindingRunTokens`.
- `packages/cli`: `b3-report`, `audit-findings`, `b3-benchmark`, script `audit:report:b3`, `audit:benchmark:b3`, tài liệu `docs/audit/b3-accounting.md`.
- Không đổi schema bắt buộc của artifact cũ; các trường mới đều tùy chọn hoặc chỉ nằm trong cờ/báo cáo mới.
